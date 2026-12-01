import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { HttpError } from "../http/auth.js";
import { findExistingCustomer } from "./create-customer.js";
import { recordAdminAudit, type AdminActor } from "./audit.js";

export async function issueCustomerEmailVerification(
  db: Firestore,
  auth: Auth,
  input: { email: string; reason: string; actor: AdminActor; now: Date },
) {
  const email = input.email.trim().toLowerCase();
  let user = await findExistingCustomer(auth, email);
  if (!user) throw new HttpError(404, "No sign-in account matches this email. You can still look up the order under Website purchases.");
  // Re-read legacy records before attaching the exact provider address.
  if (!user.email) user = await auth.getUser(user.uid);
  if (user.disabled) throw new HttpError(409, "This account is disabled. Review it before creating a verification link.");
  if (user.email && user.email.trim().toLowerCase() !== email) throw new HttpError(409, "Use the customer’s current primary account email.");
  if (user.email && user.emailVerified) throw new HttpError(409, "This account’s email is already verified.");
  if (!user.email) {
    const matchesProvider = user.providerData.some(provider =>
      ["google.com", "apple.com"].includes(provider.providerId) && provider.uid && provider.email?.trim().toLowerCase() === email);
    if (!matchesProvider) throw new HttpError(409, "This email no longer matches the customer’s Google or Apple sign-in.");
    try {
      await auth.updateUser(user.uid, { email, emailVerified: false });
    } catch (error) {
      if ((error as {code?: string}).code === "auth/email-already-exists") {
        throw new HttpError(409, "Another sign-in account now uses this address. Refresh the customer directory to review it.");
      }
      throw error;
    }
    await recordAdminAudit({
      db, actor: input.actor, action: "identity.email.repair", targetType: "user", targetId: user.uid,
      summary: "Attached the existing provider email for mailbox verification", metadata: { email, reason: input.reason }, now: input.now,
    });
  }

  const link = await auth.generateEmailVerificationLink(email, { url: "https://wonderlang.app/account/" });
  await recordAdminAudit({
    db, actor: input.actor, action: "account.email-verification.issue", targetType: "user", targetId: user.uid,
    summary: "Created a customer email verification link", metadata: { reason: input.reason }, now: input.now,
  });
  return { email, link };
}
