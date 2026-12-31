import { afterEach, describe, expect, it, vi } from "vitest";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { accountDirectory, directoryQuery, matchesDirectory } from "../src/admin/account-directory.js";
import { EntitlementStore } from "../src/infrastructure/entitlement-store.js";
import { projectEntitlements } from "../src/domain/entitlement-projector.js";
import type { LedgerGrant } from "../src/domain/model.js";

const now = new Date("2026-09-21T12:00:00Z");
const premium: LedgerGrant = { id: "g", uid: "u", provider: "admin", providerTransactionId: "private-transaction", product: "premium_lifetime_pass", state: "active", startsAt: "2026-01-01T00:00:00Z" };
afterEach(() => vi.restoreAllMocks());
describe("account directory", () => {
  it("finds scheduled deletions and returns deadlines without recovery secrets", async () => {
    const user = {uid:"u", email:"user@example.com", disabled:true, emailVerified:true, metadata:{}};
    const auth = {getUsers:vi.fn().mockResolvedValue({users:[user]}), listUsers:async()=>({users:[user]})};
    vi.spyOn(EntitlementStore.prototype,"grantsForUid").mockResolvedValue([premium]);
    const deleteAfter = "2026-10-10T00:00:00Z";
    const doc = {id:"u",data:()=>({state:"scheduled", deleteAfter,receiptHash:"SECRET"})};
    const query:any = {where:vi.fn(()=>query),orderBy:()=>query,select:()=>query,limit:()=>query,get:async()=>({docs:[doc]}),doc:()=>doc};
    const orders:any = {where:()=>orders,select:()=>orders,get:async()=>({docs:[]})};
    const db = {collection:(name:string)=>name==="accountDeletionRequests"?query:orders,getAll:async()=>[doc]};
    for (const source of ["deletions","registered"]) {
      const result = await accountDirectory(db as unknown as Firestore,auth as unknown as Auth,directoryQuery.parse({source,q:"user@",status:"disabled"}),now);
      expect(result.rows).toMatchObject([{uid:"u",deletionScheduled:true,deleteAfter}]);
      expect(JSON.stringify(result)).not.toContain("SECRET");
    }
    expect(query.where).toHaveBeenCalledWith("state","==","scheduled");
    expect(auth.getUsers).toHaveBeenCalledWith([{uid:"u"}]);
  });
  it("shows and searches the provider email when Firebase has no primary email", async () => {
    vi.spyOn(EntitlementStore.prototype, "grantsForUid").mockResolvedValue([]);
    const auth={listUsers:async()=>({users:[{uid:"google-account",emailVerified:false,disabled:false,metadata:{},providerData:[{providerId:"google.com",uid:"google-subject",email:"Buyer@gmail.com"}]}]})} as unknown as Auth;
    const query = { where: () => query, select: () => query, get: async () => ({ docs: [{id:"order", data:()=>({buyerEmail:"buyer@gmail.com",request:{offer:"mobile_permanent"}})}] }) };
    const result=await accountDirectory({collection:()=>query} as unknown as Firestore,auth,directoryQuery.parse({q:"buyer@gmail"}),now);
    expect(result.rows[0]).toMatchObject({uid:"google-account",email:"buyer@gmail.com",emailVerified:false,unclaimedPurchaseCount:1});
  });
  it("includes unclaimed website buyers without exposing checkout secrets or pretending they have an account", async () => {
    const data={buyerEmail:"paid@example.com",sourceEventCreated:Math.floor(now.getTime()/1000),request:{offer:"premium"},claimHash:"SECRET",conversionTokenHash:"SECRET",createdAt:now.toISOString()};
    const query:any={orderBy:()=>query,limit:()=>query,get:async()=>({docs:[{id:"cs_live_paid",data:()=>data}]})};
    const db={collection:vi.fn(()=>query)} as unknown as Firestore;
    const result=await accountDirectory(db,{} as Auth,directoryQuery.parse({source:"purchases",q:"paid@",access:"premium_lifetime"}),now);
    expect(result.rows[0]).toMatchObject({uid:null,email:"paid@example.com",purchase:{sessionId:"cs_live_paid",claimed:false,offer:"premium"}});
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });
  it("shows an unclaimed desktop purchase as Polyglot and includes it in PC/Mac filtering", async () => {
    const data = {buyerEmail:"paid@example.com", sourceEventCreated:Math.floor(now.getTime()/1000), request:{offer:"polyglot",delivery:"steam"}};
    const query:any = {orderBy:()=>query, limit:()=>query, get:async()=>({docs:[{id:"cs_live_desktop",data:()=>data}]})};
    const result = await accountDirectory({collection:()=>query} as unknown as Firestore, {} as Auth, directoryQuery.parse({source:"purchases",platform:"desktop"}), now);
    expect(result.rows[0]).toMatchObject({uid:null, purchase:{productLabel:"Polyglot \u2014 PC/Mac",delivery:"steam",claimed:false}, entitlements:{pcMacAccess:true}});
  });
  it("matches partial email, display name and UID case-insensitively with combined filters", () => {
    const row = { uid: "account-123", email: "someone@example.com", name: "Alice Smith", disabled: false, entitlements: projectEntitlements("u", [premium], now, 0) };
    for (const q of ["EXAMPLE", "lice sm", "unt-12"]) expect(matchesDirectory(row, directoryQuery.parse({ q, access: "premium_lifetime", cloud: "yes", platform: "ios", status: "enabled" }))).toBe(true);
    expect(matchesDirectory(row, directoryQuery.parse({ cloud: "no" }))).toBe(false);
    expect(matchesDirectory(row, directoryQuery.parse({ status: "disabled" }))).toBe(false);
  });
  it("paginates Auth users including users without a Firestore account, with no private auth fields", async () => {
    const listUsers = vi.fn().mockResolvedValue({ users: [{ uid: "u", email: "someone@example.com", displayName: "Someone", disabled: false, emailVerified: true, passwordHash: "SECRET", customClaims: { admin: true }, metadata: { creationTime: "date" } }], pageToken: "next" });
    vi.spyOn(EntitlementStore.prototype, "grantsForUid").mockResolvedValue([premium]);
    const query = { where: () => query, select: () => query, get: async () => ({ docs: [] }) };
    const result = await accountDirectory({ collection: () => query } as unknown as Firestore, { listUsers } as unknown as Auth, directoryQuery.parse({ cursor: "previous" }), now);
    expect(listUsers).toHaveBeenCalledWith(100, "previous");
    expect(result.rows).toHaveLength(1);
    expect(result.nextCursor).toBe("next");
    expect(JSON.stringify(result)).not.toMatch(/SECRET|passwordHash|customClaims|private-transaction|sourceGrantIds/);
  });
  it("distinguishes unclaimed website purchases from registered account entitlements", async () => {
    vi.spyOn(EntitlementStore.prototype, "grantsForUid").mockResolvedValue([]);
    const buyerEmail = "buyer@example.com";
    const auth = { listUsers: async () => ({ users: [{ uid: "buyer", email: buyerEmail, emailVerified: false, disabled: false, metadata: {} }] }) } as unknown as Auth;
    const order = { buyerEmail, request: { offer: "premium" }, sourceEventCreated: now.getTime() / 1000, claimHash: "SECRET" };
    const query = {
      where: vi.fn(() => query), select: () => query,
      get: async () => ({ docs: [{ id: "unclaimed", data: () => order }, { id: "claimed", data: () => ({ ...order, claimedByUid: "another" }) }] }),
    };
    const result = await accountDirectory({ collection: () => query } as unknown as Firestore, auth, directoryQuery.parse({ q: buyerEmail }), now);
    expect(query.where).toHaveBeenCalledExactlyOnceWith("buyerEmail", "in", [buyerEmail]);
    expect(result.rows[0]).toMatchObject({ uid: "buyer", emailVerified: false, unclaimedPurchaseCount: 1, entitlements: { accessKind: "none" } });
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });
  it("expires access at read time and retains pagination when a filtered page is empty", async () => {
    vi.spyOn(EntitlementStore.prototype, "grantsForUid").mockResolvedValue([{ ...premium, endsAt: "2026-09-20T00:00:00Z" }]);
    const auth = { listUsers: async () => ({ users: [{ uid: "u", disabled: false, metadata: {} }], pageToken: "next" }) } as unknown as Auth;
    const result = await accountDirectory({} as Firestore, auth, directoryQuery.parse({ access: "premium_lifetime" }), now);
    expect(result.rows).toEqual([]);
    expect(result.nextCursor).toBe("next");
  });
  it("lists pending grants without creating users or returning import notes", async () => {
    const data = { state: "pending", email: "waiting@example.com", rows: [{ kind: "premium_lifetime_pass", startsAt: premium.startsAt, note: "PRIVATE NOTE" }] };
    const query: any = { orderBy: vi.fn(() => query), limit: vi.fn(() => query), startAfter: vi.fn(() => query), get: async () => ({ docs: [{ id: "a", data: () => data }, { id: "b", data: () => ({ ...data, claimedByUid: "claimed" }) }] }) };
    const result = await accountDirectory({ collection: () => query } as unknown as Firestore, {} as Auth, directoryQuery.parse({ source: "pending", cloud: "yes", platform: "ios" }), now);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.uid).toBeNull();
    expect(result.rows[0]!.entitlements.accessKind).toBe("premium_lifetime");
    expect(JSON.stringify(result)).not.toContain("PRIVATE NOTE");
  });
  it("rejects invalid filters and unbounded search strings", () => {
    expect(directoryQuery.safeParse({ source: "anything" }).success).toBe(false);
    expect(directoryQuery.safeParse({ q: "x".repeat(321) }).success).toBe(false);
  });
});
