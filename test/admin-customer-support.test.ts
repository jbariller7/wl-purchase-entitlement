import { afterEach, describe, expect, it, vi } from "vitest";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { AdminOperationsService } from "../src/admin/operations-service.js";
import { issueCustomerEmailVerification } from "../src/admin/customer-email-verification.js";
import { EntitlementStore } from "../src/infrastructure/entitlement-store.js";
import { websiteStripeClient } from "../src/providers/stripe/website-config.js";
import { projectEntitlements } from "../src/domain/entitlement-projector.js";

vi.mock("../src/providers/stripe/website-config.js", async importOriginal => ({
  ...await importOriginal<typeof import("../src/providers/stripe/website-config.js")>(),
  websiteStripeClient: vi.fn(),
}));

const email = "buyer@example.com";
const user = { uid: "buyer", email, emailVerified: false, disabled: false };
const now = new Date("2026-11-30T10:00:00Z");
const actor = { uid: "admin", email: "support@example.com" };
const input = { email: " Buyer@Example.com ", reason: "Verification email did not arrive", actor, now };

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("customer support", () => {
  it("allows an admin to grant Multiplatform access without choosing one mobile platform", async () => {
    const grant = vi.spyOn(EntitlementStore.prototype, "upsertGrant").mockResolvedValue(undefined as never);
    const audit = vi.fn();
    const db = {collection: () => ({doc: () => ({id:"audit",create:audit})})};
    const auth = {getUser:vi.fn().mockResolvedValue(user)};
    const service = new AdminOperationsService(db as unknown as Firestore,auth as unknown as Auth);
    vi.spyOn(service, "customerDetail").mockResolvedValue({user});
    await service.createGrant({actor, uid:user.uid, product:"multiplatform_adventurer", reason:"Test a supported manual entitlement", now});
    expect(grant).toHaveBeenCalledOnce();
    const entry = grant.mock.calls[0]![0];
    expect(entry).toMatchObject({uid:user.uid,provider:"admin",product:"multiplatform_adventurer",state:"active"});
    expect(projectEntitlements(user.uid,[entry],now)).toMatchObject({
      multiplatformAdventurer:true,fullGame:true,allLanguages:true,pcMacAccess:true,cloudSave:true,
      permanentMobilePlatforms:["android","ios"],premiumLifetime:false,futureContent:false,
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({action:"grant.create",targetId:user.uid}));
  });
  it("issues a Firebase email verification link and audits it without storing the token", async () => {
    const link = "https://example.invalid/?mode=verifyEmail&oobCode=private";
    const auth = { getUserByEmail: vi.fn().mockResolvedValue(user), generateEmailVerificationLink: vi.fn().mockResolvedValue(link) };
    const create = vi.fn().mockResolvedValue(undefined);
    const db = { collection: () => ({ doc: () => ({ id: "audit", create }) }) };
    expect(await issueCustomerEmailVerification(db as unknown as Firestore, auth as unknown as Auth, input)).toEqual({ link, email });
    expect(auth.getUserByEmail).toHaveBeenCalledExactlyOnceWith(email);
    expect(auth.generateEmailVerificationLink).toHaveBeenCalledExactlyOnceWith(email, { url: "https://wonderlang.app/account/" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ action: "account.email-verification.issue", targetId: user.uid, metadata: { reason: input.reason } }));
    expect(JSON.stringify(create.mock.calls)).not.toContain("oobCode");
  });

  it("declines verification for a missing, disabled, or already verified account", async () => {
    const auth = { getUserByEmail: vi.fn(), listUsers: vi.fn().mockResolvedValue({users:[]}), generateEmailVerificationLink: vi.fn() };
    const get = vi.fn().mockResolvedValueOnce({empty:true}).mockResolvedValueOnce({empty:false});
    const db = {collection: () => ({where: () => ({limit: () => ({select: () => ({get})})})})};
    const issue = () => issueCustomerEmailVerification(db as unknown as Firestore, auth as unknown as Auth, input);
    auth.getUserByEmail.mockRejectedValueOnce({ code: "auth/user-not-found" });
    await expect(issue()).rejects.toMatchObject({ status: 404 });
    auth.getUserByEmail.mockRejectedValueOnce({ code: "auth/user-not-found" });
    await expect(issue()).rejects.toThrow("Website purchase found");
    auth.getUserByEmail.mockResolvedValueOnce({ ...user, disabled: true }).mockResolvedValueOnce({ ...user, emailVerified: true });
    await expect(issue()).rejects.toThrow("disabled");
    await expect(issue()).rejects.toThrow("already verified");
    expect(auth.generateEmailVerificationLink).not.toHaveBeenCalled();
  });

  it("issues verification for an existing provider-only account without verifying it or creating another user", async () => {
    const provider = { uid: "google-id", providerId: "google.com", email };
    const legacy = { ...user, email: undefined, providerData: [provider] };
    const auth = {
      getUserByEmail: vi.fn().mockRejectedValue({ code: "auth/user-not-found" }),
      listUsers: vi.fn().mockResolvedValue({ users: [legacy] }), getUser: vi.fn().mockResolvedValue(legacy),
      updateUser: vi.fn(), generateEmailVerificationLink: vi.fn().mockResolvedValue("private-link")
    };
    const create = vi.fn(), db = { collection: () => ({ doc: () => ({ id: "audit", create }) }) };
    const issue = () => issueCustomerEmailVerification(db as unknown as Firestore, auth as unknown as Auth, input);
    expect(await issue()).toEqual({ email, link: "private-link" });
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith(user.uid, { email, emailVerified: false });
    expect(JSON.stringify(create.mock.calls)).not.toContain("private-link");
    auth.generateEmailVerificationLink.mockClear();
    auth.updateUser.mockRejectedValueOnce({code: "auth/email-already-exists"});
    await expect(issue()).rejects.toMatchObject({status: 409});
    auth.getUser.mockResolvedValueOnce({...legacy, email: "other@example.com"});
    await expect(issue()).rejects.toMatchObject({status: 409});
    expect(auth.generateEmailVerificationLink).not.toHaveBeenCalled();
  });

  it("finds the matching registered account by an unclaimed live website payment ID", async () => {
    vi.stubEnv("STRIPE_LIVE_SECRET_KEY", "sk_live_fixture");
    const payment = "pi_fixture";
    const sessionId = "cs_live_fixture";
    const list = vi.fn().mockResolvedValue({ data: [{ id: sessionId, metadata: { wl_checkout_flow: "website-session-v1" } }] });
    vi.mocked(websiteStripeClient).mockReturnValue({ checkout: { sessions: { list } } } as unknown as ReturnType<typeof websiteStripeClient>);
    vi.spyOn(EntitlementStore.prototype, "uidForProviderTransaction").mockResolvedValue(undefined);
    const doc = vi.fn().mockReturnValue({ get: async () => ({ data: () => ({ buyerEmail: email }) }) });
    const auth = { getUser: vi.fn().mockRejectedValue({ code: "auth/user-not-found" }), getUserByEmail: vi.fn().mockResolvedValue(user) };
    const service = new AdminOperationsService({ collection: () => ({ doc }) } as unknown as Firestore, auth as unknown as Auth);
    vi.spyOn(service, "customerDetail").mockResolvedValue({ user });
    await expect(service.findCustomer(payment)).resolves.toEqual({ user });
    expect(list).toHaveBeenCalledExactlyOnceWith({ payment_intent: payment, limit: 1 });
    expect(doc).toHaveBeenCalledExactlyOnceWith(sessionId);
    expect(auth.getUserByEmail).toHaveBeenCalledExactlyOnceWith(email);
  });
});
