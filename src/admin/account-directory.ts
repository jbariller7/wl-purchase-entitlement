import { PURCHASE_LABELS, unclaimedWebsitePurchases } from "./purchase-details.js";
import type { Auth } from "firebase-admin/auth";
import { accountEmails } from "../identity/account-email.js";
import { FieldPath, type Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { EntitlementStore } from "../infrastructure/entitlement-store.js";
import { projectEntitlements } from "../domain/entitlement-projector.js";
import { PRODUCT_CAPABILITIES } from "../domain/catalog.js";
import type { EffectiveEntitlements, LedgerGrant, Product } from "../domain/model.js";
import { websiteOfferProducts } from "../domain/website-offers.js";

export const directoryQuery = z.object({
  source: z.enum(["registered", "pending", "purchases", "buyerEmail", "deletions"]).default("registered"),
  access: z.enum(["all", "premium_lifetime", "adventurer", "permanent", "subscription", "legacy", "desktop", "none"]).default("all"),
  cloud: z.enum(["all", "yes", "no"]).default("all"),
  platform: z.enum(["all", "android", "ios", "desktop"]).default("all"),
  status: z.enum(["all", "enabled", "disabled"]).default("all"),
  q: z.string().trim().max(320).default(""),
  cursor: z.string().min(1).max(4096).optional()
}).strict();
type Filters = z.infer<typeof directoryQuery>;
export function matchesDirectory(row: { email: string | null; emails?: string[]; uid: string | null; name?: string | null; disabled: boolean; entitlements: EffectiveEntitlements }, f: Filters) {
  const e = row.entitlements;
  return (!f.q || `${row.email || ""} ${(row.emails || []).join(" ")} ${row.uid || ""} ${row.name || ""}`.toLowerCase().includes(f.q.toLowerCase())) &&
    (f.access === "all" || (f.access === "adventurer" ? e.multiplatformAdventurer === true : e.accessKind === f.access)) &&
    (f.cloud === "all" || e.cloudSave === (f.cloud === "yes")) &&
    (f.platform === "all" || (f.platform === "desktop" ? e.pcMacAccess : e.mobilePlatforms.includes(f.platform))) &&
    (f.status === "all" || row.disabled === (f.status === "disabled"));
}
function summary(e: EffectiveEntitlements) {
  return { accessKind: e.accessKind, cloudSave: e.cloudSave, mobilePlatforms: e.mobilePlatforms, pcMacAccess: e.pcMacAccess, subscriptionState: e.subscriptionState,
    ...(e.multiplatformAdventurer ? {multiplatformAdventurer:true} : {}) };
}
export async function accountDirectory(db: Firestore, auth: Auth, f: Filters, now = new Date()) {
  const store = new EntitlementStore(db);
  const rows = [];
  let scanned = 0;
  let nextCursor: string | null = null;
  if (f.source === "registered" || f.source === "deletions") {
    const scheduled = new Map<string, string>();
    let users;
    if (f.source === "deletions") {
      // Only expose deadlines. Receipts and cancellation reasons stay private.
      let query = db.collection("accountDeletionRequests").where("state", "==", "scheduled")
        .orderBy(FieldPath.documentId()).select("deleteAfter").limit(101);
      if (f.cursor) query = query.startAfter(f.cursor);
      const page = await query.get();
      const docs = page.docs.slice(0, 100);
      scanned = docs.length;
      nextCursor = page.docs.length > 100 ? docs.at(-1)!.id : null;
      if (!docs.length) return { rows: [], scanned, nextCursor, source: f.source };
      for (const doc of docs) scheduled.set(doc.id, doc.data().deleteAfter);
      users = (await auth.getUsers(docs.map(doc => ({ uid: doc.id })))).users;
    } else {
      const page = await auth.listUsers(100, f.cursor);
      users = page.users;
      scanned = users.length;
      nextCursor = page.pageToken || null;
      const disabled = users.filter(user => user.disabled && !user.customClaims?.wonderlangMergedInto);
      if (disabled.length) {
        const requests = await db.getAll(...disabled.map(user => db.collection("accountDeletionRequests").doc(user.uid)),
          { fieldMask: ["state", "deleteAfter"] });
        for (const doc of requests) {
          if (doc.data()?.state === "scheduled") scheduled.set(doc.id, doc.data()!.deleteAfter);
        }
      }
    }
    const matched = [];
    // Bound parallel reads. Compute from current grants without writing snapshots.
    for (let i = 0; i < users.length; i += 10) {
      const batch = await Promise.all(users.slice(i, i + 10).map(async user => {
        if (user.disabled && user.customClaims?.wonderlangMergedInto) return null;
        const emails = accountEmails(user);
        // Skip expensive grant reads for identities that cannot match the text.
        if (f.q && !`${emails.join(" ")} ${user.uid} ${user.displayName || ""}`.toLowerCase().includes(f.q.toLowerCase())) return null;
        const entitlements = projectEntitlements(user.uid, await store.grantsForUid(user.uid), now, 0);
        const row = { uid: user.uid, email: emails[0] || null, emails, name: user.displayName || null, disabled: user.disabled, entitlements };
        return matchesDirectory(row, f) ? { ...row, entitlements: summary(entitlements), emailVerified: user.emailVerified, createdAt: user.metadata.creationTime, lastSignInAt: user.metadata.lastSignInTime || null } : null;
      }));
      matched.push(...batch.filter(row => row !== null));
    }
    const unclaimed = await unclaimedWebsitePurchases(db, matched.flatMap(row => row.email ? [row.email] : []));
    rows.push(...matched.map(row => ({
      ...row, ...(scheduled.has(row.uid) ? { deletionScheduled: true, deleteAfter: scheduled.get(row.uid) ?? null } : {}),
      unclaimedPurchaseCount: row.email ? unclaimed.get(row.email)?.length ?? 0 : 0,
    })));
  } else if (f.source === "purchases" || f.source === "buyerEmail") {
    let query = db.collection("websiteOrders").orderBy(FieldPath.documentId()).limit(101);
    if (f.cursor) query = query.startAfter(f.cursor);
    const page = await query.get();
    const docs = page.docs.slice(0, 100);
    scanned = docs.length;
    nextCursor = page.docs.length > 100 ? docs.at(-1)!.id : null;
    const products: Record<string, Product> = websiteOfferProducts;
    for (let i = 0; i < docs.length; i += 10) {
      const batch = await Promise.all(docs.slice(i, i + 10).map(async doc => {
      const data = doc.data();
      // Only fetch account data for orders matching the buyer email in combined searches.
      if(f.source==="buyerEmail" && (!f.q || typeof data.buyerEmail!=="string" || ![data.buyerEmail,data.entitlementEmail].some(v=>typeof v==="string"&&v.toLowerCase().includes(f.q.toLowerCase())))) return null;
      const product = products[data.request?.offer];
      if (!product) return null;
      const uid = typeof data.claimedByUid === "string" ? data.claimedByUid : null;
      const account = uid ? await auth.getUser(uid).catch((error: {code?: string}) => { if (error.code === "auth/user-not-found") return null; throw error; }) : null;
      const grants: LedgerGrant[] = uid ? await store.grantsForUid(uid) : [{ id: "pending-purchase", uid: "pending", provider: "stripe", providerTransactionId: doc.id, product, state: "active", startsAt: new Date(data.sourceEventCreated * 1000).toISOString(), metadata: { mobilePlatform: data.request.mobilePlatform || null } }];
      const entitlements = projectEntitlements(uid || "pending", grants, now, 0);
      // Purchase filters describe this order, not unrelated account grants.
      entitlements.pcMacAccess = Boolean(PRODUCT_CAPABILITIES[product].pcMacAccess);
      const row = { uid, ...(data.transferredAt ? {emails:[data.entitlementEmail],transferDate:data.transferredAt} : {}), email: typeof data.buyerEmail === "string" ? data.buyerEmail : null, name: account?.displayName || null, disabled: account?.disabled || false, entitlements };
      return matchesDirectory(row, f) ? { ...row, entitlements: summary(entitlements), emailVerified: account?.emailVerified || false, createdAt: data.createdAt || null, lastSignInAt: account?.metadata.lastSignInTime || null, purchase: { sessionId: doc.id, orderedAt: new Date(data.sourceEventCreated * 1000).toISOString(), offer: data.request.offer, productLabel: PURCHASE_LABELS[data.request.offer]+(data.transferredAt?' · Gift → '+data.entitlementEmail:''), delivery: data.request.delivery || null, claimed: Boolean(uid) } } : null;
      }));
      rows.push(...batch.filter(row => row !== null));
    }
  } else {
    // Document-ID pagination needs no composite index and also handles old claimed records.
    let query = db.collection("pendingImports").orderBy(FieldPath.documentId()).limit(101);
    if (f.cursor) query = query.startAfter(f.cursor);
    const page = await query.get();
    const docs = page.docs.slice(0, 100);
    scanned = docs.length;
    nextCursor = page.docs.length > 100 ? docs.at(-1)!.id : null;
    for (const doc of docs) {
      const data = doc.data();
      if (data.state !== "pending" || data.claimedByUid) continue;
      const grants: LedgerGrant[] = (Array.isArray(data.rows) ? data.rows : []).flatMap((item, index) => {
        const product = item.kind === "mobile_lifetime" ? "mobile_full_lifetime" : item.kind;
        if (!Object.hasOwn(PRODUCT_CAPABILITIES, product)) return [];
        return [{ id: String(index), uid: "pending", provider: "admin", providerTransactionId: String(index), product: product as Product, state: "active", startsAt: item.startsAt, ...(item.endsAt ? { endsAt: item.endsAt } : {}), metadata: { mobilePlatform: item.mobilePlatform || null } }];
      });
      const entitlements = projectEntitlements("pending", grants, now, 0);
      const row = { uid: null, email: typeof data.email === "string" ? data.email : null, disabled: false, entitlements };
      if (matchesDirectory(row, f)) rows.push({ ...row, hasPendingLifetimePass: grants.some(g => g.product === "premium_lifetime_pass"), entitlements: summary(entitlements), emailVerified: false, createdAt: data.createdAt || null, lastSignInAt: null });
    }
  }
  return { rows, scanned, nextCursor, source: f.source };
}
