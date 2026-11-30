import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { HttpError } from "../http/auth.js";
import { recordAdminAudit, type AdminActor } from "./audit.js";

export async function issueCustomerEmailVerification(
  db: Firestore,
  auth: Auth,
  input: { email: string; reason: string; actor: AdminActor; now: Date },
) {
  const email = input.email.trim().toLowerCase();
  const user = await auth.getUserByEmail(email).catch((error: { code?: string }) => {
    if (error.code === "auth/user-not-found") throw new HttpError(404, "No account uses that email as its primary address.");
    throw error;
  });
  if (user.disabled) throw new HttpError(409, "This account is disabled. Review it before creating a verification link.");
  if (user.emailVerified) throw new HttpError(409, "This account’s email is already verified.");
  if (user.email?.trim().toLowerCase() !== email) throw new HttpError(409, "Use the customer’s current primary account email.");

  const link = await auth.generateEmailVerificationLink(email, { url: "https://wonderlang.app/account/" });
  await recordAdminAudit({
    db, actor: input.actor, action: "account.email-verification.issue", targetType: "user", targetId: user.uid,
    summary: "Created a customer email verification link", metadata: { reason: input.reason }, now: input.now,
  });
  return { email, link };
}
