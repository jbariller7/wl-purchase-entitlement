import { ownedWebsitePurchases } from "../providers/stripe/website-commerce.js";
import { LegacyKeyInventoryDiagnosticService } from "../legacy/key-inventory-diagnostic.js";
import { randomUUID } from "node:crypto";
import { FieldValue, type Firestore, type Query } from "firebase-admin/firestore";
import type { Auth, UserRecord } from "firebase-admin/auth";
import type { DecodedIdToken } from "firebase-admin/auth";
import { accountEmails, restoreAccountEmail } from "../identity/account-email.js";
import { findExistingCustomer } from "./create-customer.js";
import { claimWebsiteOrder } from "../providers/stripe/website-commerce.js";
import type { LedgerGrant, Product, Provider } from "../domain/model.js";
import { summarizeSubscription } from "../domain/account-summary.js";
import { HttpError } from "../http/auth.js";
import { invalidateDeviceSignInsForUid } from "../device-sign-in/service.js";
import { EntitlementStore } from "../infrastructure/entitlement-store.js";
import { SHEET_TAB_BY_PRODUCT } from "../legacy/catalog.js";
import { stripeClient } from "../providers/stripe/client.js";
import {projectEntitlements} from '../domain/entitlement-projector.js';
import {stableDocumentId} from '../infrastructure/ids.js';
import {ownedWebsitePayment, websitePaymentsForUid } from '../providers/stripe/website-admin-payments.js';
import { websiteStripeClient } from "../providers/stripe/website-config.js";
import { recordAdminAudit, type AdminActor } from "./audit.js";
import { AccountDeletionService } from "../account-deletion/service.js";
import { chapterMigrationTransactionId, isLegacyChapterProduct } from "../domain/legacy-chapter-migration.js";
import { assertKnownInventoryTabs, inventoryStockPolicyFromEnvironment, inventoryThresholdFor } from "../config/inventory-policy.js";
import { SecondPlatformRequestService } from "../premium/second-platform-request-service.js";
import { safeErrorMessage } from "../infrastructure/safe-error.js";
import { missingAccountForBuyer, unclaimedWebsitePurchases } from "./purchase-details.js";

const ADMIN_GRANT_PRODUCTS: Product[] = [
  "mobile_polyglot_permanent",
  "premium_lifetime_pass",
  "multiplatform_adventurer"
];
const CLEANUP_JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CLOUD_PROFILE_ID = /^(?:default|[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;
const SHA256_HEX = /^[a-f0-9]{64}$/;

function safeOperationalTimestamp(value: unknown): string | null {
  const parsed = Date.parse(String(value ?? ""));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function publicUser(user: UserRecord) {
  return {
    uid: user.uid,
    email: accountEmails(user)[0] ?? null,
    primaryEmail: user.email ?? null,
    providerEmails: accountEmails(user),
    emailVerified: user.emailVerified,
    disabled: user.disabled,
    providers: user.providerData.map((provider) => provider.providerId),
    createdAt: user.metadata.creationTime,
    lastSignInAt: user.metadata.lastSignInTime ?? null
  };
}

function dataRows(snapshot: FirebaseFirestore.QuerySnapshot): Array<Record<string, unknown>> {
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

interface PublicCloudSaveRevision {
  revision: string;
  updatedAt: string | null;
  current: boolean;
}

export function publicCloudProfileSummary(documentId: string, value: Record<string, unknown>): Record<string, unknown> {
  const profileId = CLOUD_PROFILE_ID.test(documentId) ? documentId : "invalid";
  const currentRevision = typeof value.currentRevision === "string" && CLEANUP_JOB_ID.test(value.currentRevision)
    ? value.currentRevision
    : null;
  const revisions: PublicCloudSaveRevision[] = currentRevision ? [{
    revision: currentRevision,
    updatedAt: safeOperationalTimestamp(value.updatedAt),
    current: true
  }] : [];
  if (Array.isArray(value.previousRevisions)) {
    for (const item of value.previousRevisions) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as Record<string, unknown>;
      if (typeof candidate.revision !== "string" || !CLEANUP_JOB_ID.test(candidate.revision)) continue;
      if (revisions.some((revision) => revision.revision === candidate.revision)) continue;
      revisions.push({ revision: candidate.revision, updatedAt: safeOperationalTimestamp(candidate.updatedAt), current: false });
    }
  }
  return {
    profileId,
    name: typeof value.name === "string" && value.name.trim() ? value.name.trim().slice(0, 40) : "Unnamed profile",
    currentRevision,
    byteLength: typeof value.byteLength === "number" && Number.isSafeInteger(value.byteLength) && value.byteLength >= 0 ? value.byteLength : null,
    sha256: typeof value.sha256 === "string" && SHA256_HEX.test(value.sha256) ? value.sha256 : null,
    createdAt: safeOperationalTimestamp(value.createdAt),
    updatedAt: safeOperationalTimestamp(value.updatedAt),
    retainedRevisionCount: revisions.length,
    revisions
  };
}

function nonNegativeInteger(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.trunc(number)) : 0;
}

function operationalLabel(value: unknown, fallback: string): string {
  return typeof value === "string" && /^[a-z0-9_.:-]{1,80}$/i.test(value) ? value : fallback;
}

function operationalError(value: unknown): string | null {
  return typeof value === "string" && value ? safeErrorMessage(value) : null;
}

export function publicOutboxSummary(documentId: string, value: Record<string, unknown>): Record<string, unknown> {
  return {
    id: documentId,
    kind: operationalLabel(value.kind, "unknown"),
    state: operationalLabel(value.state, "unknown"),
    attemptCount: nonNegativeInteger(value.attemptCount),
    createdAt: safeOperationalTimestamp(value.createdAt),
    notBefore: safeOperationalTimestamp(value.notBefore),
    completedAt: safeOperationalTimestamp(value.completedAt),
    lastError: operationalError(value.lastError)
  };
}

export function publicProviderEventSummary(documentId: string, value: Record<string, unknown>): Record<string, unknown> {
  return {
    id: documentId,
    provider: operationalLabel(value.provider, "unknown"),
    eventType: operationalLabel(value.eventType, "unknown"),
    status: operationalLabel(value.status, "unknown"),
    attemptCount: nonNegativeInteger(value.attemptCount),
    receivedAt: safeOperationalTimestamp(value.receivedAt),
    processedAt: safeOperationalTimestamp(value.processedAt),
    lastError: operationalError(value.lastError)
  };
}

export function publicReconciliationRunSummary(documentId: string, value: Record<string, unknown>): Record<string, unknown> {
  return {
    id: documentId,
    state: operationalLabel(value.state, "unknown"),
    startedAt: safeOperationalTimestamp(value.startedAt),
    finishedAt: safeOperationalTimestamp(value.finishedAt),
    bootstrapped: nonNegativeInteger(value.bootstrapped),
    attempted: nonNegativeInteger(value.attempted),
    succeeded: nonNegativeInteger(value.succeeded),
    failed: nonNegativeInteger(value.failed),
    providerAccess: "read_only",
    lastError: operationalError(value.lastError)
  };
}

export function publicFulfillmentSummary(documentId: string, value: Record<string, unknown>): Record<string, unknown> {
  return {
    id: documentId,
    orderId: typeof value.orderId === "string" && value.orderId.length <= 180 ? value.orderId : documentId,
    createdAt: safeOperationalTimestamp(value.createdAt),
    mirroredToSheetAt: safeOperationalTimestamp(value.mirroredToSheetAt),
    syncedToMailerLiteAt: safeOperationalTimestamp(value.syncedToMailerLiteAt),
    keyCount: Array.isArray(value.keys) ? value.keys.length : 0
  };
}

export function publicGrantSummary(grant: LedgerGrant): Record<string, unknown> {
  return {
    id: grant.id,
    provider: grant.provider,
    product: grant.product,
    state: grant.state,
    startsAt: safeOperationalTimestamp(grant.startsAt),
    currentPeriodEndsAt: safeOperationalTimestamp(grant.currentPeriodEndsAt),
    graceEndsAt: safeOperationalTimestamp(grant.graceEndsAt),
    endsAt: safeOperationalTimestamp(grant.endsAt),
    refundedAt: safeOperationalTimestamp(grant.refundedAt),
    metadata: grant.metadata?.migration === true ? { migration: true } : {}
  };
}

export function publicDeletionRequest(value: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!value) return null;
  return {
    state: operationalLabel(value.state, "unknown"),
    requestedAt: safeOperationalTimestamp(value.requestedAt),
    deleteAfter: safeOperationalTimestamp(value.deleteAfter),
    recoveryDays: nonNegativeInteger(value.recoveryDays),
    canceledAt: safeOperationalTimestamp(value.canceledAt)
  };
}

export class AdminOperationsService {
  private readonly store: EntitlementStore;
  private readonly secondPlatformRequests: SecondPlatformRequestService;

  constructor(private readonly db: Firestore, private readonly auth: Auth) {
    this.store = new EntitlementStore(db);
    this.secondPlatformRequests = new SecondPlatformRequestService(db);
  }

  private async count(query: Query): Promise<number> {
    return (await query.count().get()).data().count;
  }

  async inventorySummary(): Promise<Array<{ sheetTab: string; available: number; assigned: number; lowStockThreshold: number; lowStock: boolean }>> {
    const tabs = [...new Set(Object.values(SHEET_TAB_BY_PRODUCT))].sort();
    const policy = inventoryStockPolicyFromEnvironment();
    assertKnownInventoryTabs(policy, tabs);
    return Promise.all(tabs.map(async (sheetTab) => {
      const base = this.db.collection("legacyKeys").where("sheetTab", "==", sheetTab);
      const [available, assigned] = await Promise.all([
        this.count(base.where("state", "==", "available")),
        this.count(base.where("state", "==", "assigned"))
      ]);
      const lowStockThreshold = inventoryThresholdFor(sheetTab, policy);
      return { sheetTab, available, assigned, lowStockThreshold, lowStock: available <= lowStockThreshold };
    }));
  }

  private inventoryInitialized(summary: Array<{ available: number; assigned: number }>): boolean {
    return summary.some((row) => row.available + row.assigned > 0);
  }

  async overview(): Promise<Record<string, unknown>> {
    const entitlements = this.db.collection("entitlements");
    const [activeSubscriptions, permanentCustomers, premiumCustomers, graceSubscriptions, failedOutbox, failedEvents, failedReconciliations, failedCloudSaveCleanup, openSecondPlatformRequests, inventoryResult, recent, cloudStorage, cloudStorageMonitor, cloudSaveCleanupMonitor] = await Promise.all([
      this.count(entitlements.where("subscriptionState", "==", "active")),
      this.count(entitlements.where("accessKind", "==", "permanent")),
      this.count(entitlements.where("accessKind", "==", "premium_lifetime")),
      this.count(entitlements.where("subscriptionState", "==", "grace")),
      this.count(this.db.collection("outbox").where("state", "==", "failed")),
      this.count(this.db.collection("providerEvents").where("status", "==", "failed")),
      this.count(this.db.collection("providerSubscriptions").where("lastReconciliationState", "==", "failed")),
      this.count(this.db.collection("cloudSaveCleanupJobs").where("state", "==", "failed")),
      Promise.all([
        this.count(this.db.collection("secondPlatformRequests").where("state", "==", "pending")),
        this.count(this.db.collection("secondPlatformRequests").where("state", "==", "approving"))
      ]).then(([pending, approving]) => pending + approving),
      new LegacyKeyInventoryDiagnosticService().inventory(new Date()),
      this.db.collection("grants").orderBy("startsAt", "desc").limit(12).get(),
      this.db.collection("operationalMetrics").doc("cloudStorage").get(),
      this.db.collection("operationalMetrics").doc("cloudStorageMonitor").get(),
      this.db.collection("operationalMetrics").doc("cloudSaveCleanup").get()
    ]);
    const recentRows = dataRows(recent);
    const users = new Map<string, UserRecord | undefined>();
    await Promise.all([...new Set(recentRows.map((row) => String(row.uid ?? "")).filter(Boolean))].map(async (uid) => {
      users.set(uid, await this.auth.getUser(uid).catch(() => undefined));
    }));
    const inventory = inventoryResult.summary;
    const lowStock = inventory.filter((row) => row.lowStock);

    const cloud = cloudStorage.exists ? cloudStorage.data() : undefined;
    const cloudMonitor = cloudStorageMonitor.exists ? cloudStorageMonitor.data() : undefined;
    const cleanupMonitor = cloudSaveCleanupMonitor.exists ? cloudSaveCleanupMonitor.data() : undefined;
    const failedOperations = failedOutbox + failedEvents + failedReconciliations + failedCloudSaveCleanup + (cloudMonitor?.state === "failed" ? 1 : 0) + (cleanupMonitor?.state === "failed" ? 1 : 0);
    const alerts = [
      ...(failedOperations ? [{ view: "operations", tone: "danger", title: `${failedOperations} operation${failedOperations === 1 ? "" : "s"} need attention`, detail: "Review failed webhooks, jobs, provider reconciliation, and cloud-save cleanup", action: "Open operations" }] : []),
      ...(failedCloudSaveCleanup ? [{ view: "operations", tone: "danger", title: `${failedCloudSaveCleanup} cloud-save cleanup job${failedCloudSaveCleanup === 1 ? "" : "s"} failed`, detail: "Obsolete revisions remain retained until cleanup is retried", action: "Open operations" }] : []),
      ...(cloud?.staleUploadAlert ? [{ view: "operations", tone: "warning", title: `${Number(cloud.staleStagingObjects ?? 0)} stale cloud upload${Number(cloud.staleStagingObjects ?? 0) === 1 ? "" : "s"}`, detail: "Expired staging objects should be removed", action: "Open operations" }] : []),
      ...(cloud?.growthAlert ? [{ view: "operations", tone: "warning", title: "Cloud storage growth exceeded its daily threshold", detail: `${Number(cloud.dailyChangeBytes ?? 0).toLocaleString()} bytes since the previous snapshot`, action: "Open operations" }] : []),
      ...(cloudMonitor?.state === "failed" ? [{ view: "operations", tone: "danger", title: "Cloud storage inventory failed", detail: "Review Firebase IAM/billing and the scheduled function status", action: "Open operations" }] : []),
      ...(cleanupMonitor?.state === "failed" ? [{ view: "operations", tone: "danger", title: "Cloud-save cleanup worker failed", detail: "Review Firebase IAM/billing and the scheduled function status", action: "Open operations" }] : []),
      ...(openSecondPlatformRequests ? [{ view: "customers", tone: "neutral", title: `${openSecondPlatformRequests} Premium second-platform request${openSecondPlatformRequests === 1 ? "" : "s"} awaiting review`, detail: "Approve or decline each request with an audit reason", action: "Review requests" }] : []),
      ...(inventoryResult.state !== "ready"
        ? [{ view: "inventory", tone: "warning", title: "Google Sheets inventory is unavailable", detail: "Open Key inventory to retry the read-only registry check", action: "Review inventory" }]
        : lowStock.slice(0, 3).map((row) => ({ view: "inventory", tone: "warning", title: `${row.sheetTab} inventory is low`, detail: `${row.available} keys available · threshold ${row.lowStockThreshold}`, action: "Review inventory" }))),
      ...(graceSubscriptions ? [{ view: "customers", tone: "neutral", title: `${graceSubscriptions} subscription${graceSubscriptions === 1 ? " is" : "s are"} in payment grace`, detail: "Stripe access remains available for up to seven days", action: "View customers" }] : [])
    ];
    return {
      metrics: {
        activeSubscriptions,
        permanentCustomers,
        premiumCustomers,
        lifetimeCustomers: permanentCustomers + premiumCustomers,
        graceSubscriptions,
        pendingSecondPlatformRequests: openSecondPlatformRequests,
        failedOperations,
        failedReconciliations,
        failedCloudSaveCleanup,
        cloudStorageBytes: cloud?.totalBytes ?? null,
        cloudStorageDailyChangeBytes: cloud?.dailyChangeBytes ?? null,
        cloudStorageObjects: cloud?.totalObjects ?? null,
        cloudStorageCapturedAt: cloud?.capturedAt ?? null
      },
      alerts,
      activity: recentRows.map((row) => {
        const user = users.get(String(row.uid ?? ""));
        return {
          time: row.startsAt,
          customer: (user ? accountEmails(user)[0] : null) ?? String(row.uid ?? "Unknown account"),
          event: String(row.product ?? "entitlement"),
          amount: null,
          state: row.state
        };
      }),
      generatedAt: new Date().toISOString()
    };
  }

  async findCustomer(query: string): Promise<Record<string, unknown>> {
    const value = query.trim();
    if (!value) throw new HttpError(400, "Enter an exact email, Firebase UID, Stripe ID, or provider transaction ID.");

    if (value.includes("@")) {
      const customer = await findExistingCustomer(this.auth, value);
      if (customer) return this.customerDetail(customer.uid);
      throw await missingAccountForBuyer(this.db, value.toLowerCase());
    }

    try { return this.customerDetail((await this.auth.getUser(value)).uid); }
    catch (error) {
      if ((error as { code?: string }).code !== "auth/user-not-found" && (error as { code?: string }).code !== "auth/invalid-uid") throw error;
    }

    const linkedUid = await this.resolveCustomerUid(value);
    if (!linkedUid) throw new HttpError(404, "No WonderLang account is linked to that exact identifier.");
    return this.customerDetail(linkedUid);
  }

  private async resolveCustomerUid(value: string): Promise<string | undefined> {
    if (value.startsWith("cus_")) return this.store.uidForStripeCustomer(value);
    if (value.startsWith("cs_")) {
      const local = await this.store.uidForCheckoutSession(value);
      if (local) return local;
      if (/^cs_live_[A-Za-z0-9_]+$/.test(value)) {
        const customer = await this.customerForWebsiteOrder(value);
        if (customer) return customer;
      }
      const session = await stripeClient().checkout.sessions.retrieve(value);
      const metadataUid = session.metadata?.wl_uid || session.client_reference_id || undefined;
      if (metadataUid) return metadataUid;
      const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
      return customerId ? this.store.uidForStripeCustomer(customerId) : undefined;
    }
    if (value.startsWith("pi_")) {
      const local = await this.store.uidForProviderTransaction("stripe", value);
      if (local) return local;
      if (process.env.STRIPE_LIVE_SECRET_KEY && /^pi_[A-Za-z0-9]+$/.test(value)) {
        const sessions = await websiteStripeClient().checkout.sessions.list({ payment_intent: value, limit: 1 });
        const session = sessions.data[0];
        if (session?.metadata?.wl_checkout_flow === "website-session-v1") {
          const customer = await this.customerForWebsiteOrder(session.id);
          if (customer) return customer;
        }
      }
      const payment = await stripeClient().paymentIntents.retrieve(value);
      const customerId = typeof payment.customer === "string" ? payment.customer : payment.customer?.id;
      return customerId ? this.store.uidForStripeCustomer(customerId) : undefined;
    }
    if (value.startsWith("ch_")) {
      const charge = await stripeClient().charges.retrieve(value);
      const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      if (paymentIntentId) {
        const linked = await this.store.uidForProviderTransaction("stripe", paymentIntentId);
        if (linked) return linked;
      }
      const customerId = typeof charge.customer === "string" ? charge.customer : charge.customer?.id;
      return customerId ? this.store.uidForStripeCustomer(customerId) : undefined;
    }
    if (value.startsWith("sub_")) {
      const local = await this.store.uidForProviderSubscription("stripe", value);
      if (local) return local;
      const subscription = await stripeClient().subscriptions.retrieve(value);
      const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
      return this.store.uidForStripeCustomer(customerId);
    }
    const providers: Provider[] = ["stripe", "google_play", "apple", "steam", "itch", "admin"];
    for (const provider of providers) {
      const uid = await this.store.uidForProviderTransaction(provider, value);
      if (uid) return uid;
      const subscriptionUid = await this.store.uidForProviderSubscription(provider, value);
      if (subscriptionUid) return subscriptionUid;
    }
    return undefined;
  }

  private async customerForWebsiteOrder(sessionId: string): Promise<string | undefined> {
    const order = (await this.db.collection("websiteOrders").doc(sessionId).get()).data();
    if (!order) return undefined;
    if (typeof order.claimedByUid === "string" && order.claimedByUid) return order.claimedByUid;
    if (typeof order.buyerEmail !== "string" || !order.buyerEmail) return undefined;
    const customer = await findExistingCustomer(this.auth, order.buyerEmail);
    if (customer) return customer.uid;
    throw new HttpError(404, "This website purchase is recorded. Use Recover password with the checkout email to help the buyer set up their account.");
  }

  async customerDetail(uid: string): Promise<Record<string, unknown>> {
    const [user, entitlements, grants, discount, userDoc, cloudProfiles, deletionRequest, secondMobilePlatformRequest] = await Promise.all([
      this.auth.getUser(uid),
      this.store.effectiveEntitlements(uid, new Date()),
      this.store.grantsForUid(uid),
      this.store.legacyDiscountClaim(uid),
      this.db.collection("users").doc(uid).get(),
      this.db.collection("cloudSaves").doc(uid).collection("profiles").get(),
      this.db.collection("accountDeletionRequests").doc(uid).get(),
      this.secondPlatformRequests.get(uid)
    ]);
    if (user.disabled && typeof user.customClaims?.wonderlangMergedInto === "string" && user.customClaims.wonderlangMergedInto !== uid) {
      return this.customerDetail(user.customClaims.wonderlangMergedInto);
    }
    const stripeCustomerId = userDoc.data()?.stripeCustomerId as string | undefined;
    const paymentIntents = stripeCustomerId
      ? await stripeClient().paymentIntents.list({ customer: stripeCustomerId, limit: 20, expand: ["data.latest_charge"] })
      : undefined;
    const purchaseEmail = accountEmails(user)[0];
    const [websitePayments, unclaimed, purchases] = await Promise.all([
      websitePaymentsForUid(this.db, uid),
      unclaimedWebsitePurchases(this.db, purchaseEmail ? [purchaseEmail] : []),
      ownedWebsitePurchases(this.db, uid, grants),
    ]);
    const sourceGrantIds = new Set(entitlements.sourceGrantIds);
    return {
      user: publicUser(user),
      entitlements,
      effectiveProducts: [...new Set(grants.filter((grant) => sourceGrantIds.has(grant.id)).map((grant) => grant.product))].sort(),
      subscription: summarizeSubscription(grants),
      grants: grants
        .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt))
        .map(publicGrantSummary),
      providerIdentities: grants.map((grant) => ({
        provider: grant.provider,
        product: grant.product,
        customerId: grant.providerCustomerId ?? null,
        transactionId: grant.providerTransactionId,
        subscriptionId: grant.providerSubscriptionId ?? null,
        state: grant.state
      })),
      legacyDiscount: discount ?? null,
      stripeCustomerId: stripeCustomerId ?? null,
      purchases,
      unclaimedWebsitePurchases: purchaseEmail ? unclaimed.get(purchaseEmail) ?? [] : [],
      payments: [...(paymentIntents?.data??[]),...websitePayments].map((payment) => {
        const charge = typeof payment.latest_charge === "object" && payment.latest_charge && !("deleted" in payment.latest_charge)
          ? payment.latest_charge
          : undefined;
        return {
          id: payment.id,
          websitePayment: websitePayments.some(p=>p.id===payment.id),
          livemode: payment.livemode,
          amount: payment.amount,
          amountReceived: payment.amount_received,
          amountRefunded: charge?.amount_refunded ?? 0,
          refundableAmount: charge ? Math.max(0, charge.amount - charge.amount_refunded) : 0,
          currency: payment.currency.toUpperCase(),
          status: payment.status,
          createdAt: new Date(payment.created * 1000).toISOString(),
          description: payment.description,
          refunds: charge?.refunds?.data.map((refund) => ({ id: refund.id, amount: refund.amount, status: refund.status, createdAt: new Date(refund.created * 1000).toISOString() })) ?? [],
        };
      }),
      // Customer support needs a retained-version timeline, not Firebase
      // Storage coordinates. Never expose manifest UIDs or object paths.
      cloudSaveProfiles: cloudProfiles.docs.map((doc) => publicCloudProfileSummary(doc.id, doc.data())),
      deletionRequest: publicDeletionRequest(deletionRequest.exists ? deletionRequest.data() : undefined),
      secondMobilePlatformRequest
    };
  }

  async openSecondPlatformRequests(): Promise<Record<string, unknown>> {
    return { requests: await this.secondPlatformRequests.listOpen(100) };
  }

  async approveSecondPlatformRequest(input: { actor: AdminActor; uid: string; reason: string; now: Date }): Promise<Record<string, unknown>> {
    await this.auth.getUser(input.uid);
    await this.secondPlatformRequests.approve(input);
    return this.customerDetail(input.uid);
  }

  async declineSecondPlatformRequest(input: { actor: AdminActor; uid: string; reason: string; now: Date }): Promise<Record<string, unknown>> {
    await this.auth.getUser(input.uid);
    await this.secondPlatformRequests.decline(input);
    return this.customerDetail(input.uid);
  }

  async cancelAccountDeletion(input: { actor: AdminActor; uid: string; reason: string; now: Date }): Promise<Record<string, unknown>> {
    return new AccountDeletionService(this.db, this.auth).cancel(input);
  }

  async createGrant(input: {
    requestId?: string;
    actor: AdminActor;
    uid: string;
    product: Product;
    mobilePlatform?: "android" | "ios";
    reason: string;
    endsAt?: string;
    now: Date;
  }): Promise<Record<string, unknown>> {
    if (!ADMIN_GRANT_PRODUCTS.includes(input.product)) throw new HttpError(400, "This product cannot be granted manually.");
    if ((input.product === "mobile_polyglot_permanent" || input.product === "premium_lifetime_pass") && !input.mobilePlatform) {
      throw new HttpError(400, "Choose Android or iOS as the first mobile platform for this grant.");
    }
    if (input.reason.trim().length < 10) throw new HttpError(400, "A clear audit reason of at least ten characters is required.");
    await this.auth.getUser(input.uid);
    const transactionId = `manual-${input.requestId ?? randomUUID()}`;
    const endsAt = input.endsAt ? new Date(input.endsAt) : undefined;
    if (endsAt && (!Number.isFinite(endsAt.getTime()) || endsAt <= input.now)) throw new HttpError(400, "Grant expiry must be a valid future date.");
    await this.store.upsertGrant({
      id: "",
      uid: input.uid,
      provider: "admin",
      providerTransactionId: transactionId,
      product: input.product,
      state: "active",
      startsAt: input.now.toISOString(),
      ...(endsAt ? { endsAt: endsAt.toISOString() } : {}),
      metadata: {
        reason: input.reason.trim(),
        actorUid: input.actor.uid,
        ...(input.mobilePlatform ? (input.product === "premium_lifetime_pass"
          ? { primaryMobilePlatform: input.mobilePlatform }
          : { mobilePlatform: input.mobilePlatform }) : {})
      }
    }, { id: `admin-grant:${transactionId}`, created: Math.floor(input.now.getTime() / 1000) });
    await recordAdminAudit({
      db: this.db, actor: input.actor, action: "grant.create", targetType: "user", targetId: input.uid,
      summary: `Granted ${input.product}`, metadata: { transactionId, reason: input.reason.trim(), mobilePlatform: input.mobilePlatform ?? null, endsAt: endsAt?.toISOString() ?? null }, now: input.now
    });
    return this.customerDetail(input.uid);
  }

  async repairCustomerEmail(input: { actor: AdminActor; uid: string; email: string; reason: string; now: Date }): Promise<Record<string, unknown>> {
    const email = input.email.trim().toLowerCase();
    const user = await this.auth.getUser(input.uid);
    if (!user.providerData.some((provider) => provider.providerId === "google.com" || provider.providerId === "apple.com")) {
      throw new HttpError(409, "Identity repair is limited to Google or Apple accounts.");
    }
    if (user.email && user.email.toLowerCase() !== email) {
      throw new HttpError(409, "This account already has a different email address. Link or merge accounts through the dedicated recovery workflow.");
    }
    try {
      const existing = await this.auth.getUserByEmail(email);
      if (existing.uid !== input.uid) throw new HttpError(409, "That email address already belongs to another WonderLang account.");
    } catch (error) {
      if ((error as { code?: string }).code !== "auth/user-not-found") throw error;
    }
    const updated = await this.auth.updateUser(input.uid, { email, emailVerified: false });
    await this.auth.revokeRefreshTokens(input.uid);
    await recordAdminAudit({
      db: this.db,
      actor: input.actor,
      action: "identity.email.repair",
      targetType: "user",
      targetId: input.uid,
      summary: "Repaired missing federated identity email",
      metadata: { email, reason: input.reason.trim(), sessionsRevoked: true },
      now: input.now
    });
    return { user: publicUser(updated), sessionsRevoked: true, requiresFreshProviderSignIn: true };
  }

  async reconcileWebsitePurchase(input: { actor: AdminActor; uid: string; sessionId: string; reason: string; now: Date }): Promise<Record<string, unknown>> {
    const original = await this.auth.getUser(input.uid);
    if (original.disabled) throw new HttpError(409, "This account is disabled.");
    const user = await restoreAccountEmail(this.auth, original);
    if (!user.email || !user.emailVerified) throw new HttpError(409, "The account needs a verified email before its purchase can be linked. No accounts were merged.");
    // Same exact-email, live-payment, refund/dispute and single-owner checks as
    // self-service claiming. Never create a manual grant or resend fulfillment.
    await recordAdminAudit({ db: this.db, actor: input.actor, action: "purchase.reconcile.requested", targetType: "user", targetId: input.uid,
      summary: "Requested verified website purchase reconciliation", metadata: { sessionId: input.sessionId, reason: input.reason, emailRestored: !original.emailVerified && user.emailVerified }, now: input.now });
    await claimWebsiteOrder(this.store, { uid: user.uid, email: user.email, email_verified: true } as DecodedIdToken, input.sessionId);
    await recordAdminAudit({ db: this.db, actor: input.actor, action: "purchase.reconcile.completed", targetType: "user", targetId: input.uid,
      summary: "Linked the original Stripe purchase", metadata: { sessionId: input.sessionId }, now: input.now });
    return this.customerDetail(input.uid);
  }

  async retainItchPolyglot(input:{actor:AdminActor;uid:string;paymentId:string;reason:string;now:Date}) {
    const {uid,paymentId,now}=input;
    const payment=await ownedWebsitePayment(this.db,uid,paymentId);
    const charge=payment.latest_charge;
    if(payment.status!=='succeeded'||!payment.livemode||!charge||typeof charge==='string'||charge.disputed||
       !(charge.amount_refunded>0&&charge.amount_refunded<charge.amount))throw new HttpError(409,'A partially refunded live payment is required.');
    const link=this.db.doc('providerTransactions/'+stableDocumentId('stripe',paymentId));
    const entitlement=this.db.doc('entitlements/'+uid);
    const newId=this.store.grantId({provider:'stripe',providerTransactionId:paymentId,product:'desktop_polyglot'});
    const replacement=this.db.doc('grants/'+newId);
    const at=now.toISOString();
    return this.db.runTransaction(async tx=>{
      const identity=(await tx.get(link)).data();
      if(identity?.uid!==uid||!identity.grantId||identity.blockedState||identity.retainedProduct)throw new HttpError(409,'Payment is no longer eligible.');
      const grants=await tx.get(this.db.collection('grants').where('uid','==',uid));
      const original=grants.docs.find(d=>d.id===identity.grantId);
      const old=original?.data() as LedgerGrant|undefined;
      const session=old?.metadata?.stripeCheckoutSessionId;
      if(!original||!old||old.provider!=='stripe'||old.providerTransactionId!==paymentId||old.product!=='premium_lifetime_pass'||
         old.state!=='active'||old.providerSubscriptionId||typeof session!=='string'||!/^cs_live_[a-zA-Z0-9_]+$/.test(session))
        throw new HttpError(409,'Expected an active website Lifetime Pass.');
      const order=(await tx.get(this.db.doc('websiteOrders/'+session))).data();
      if(order?.claimedByUid!==uid||order.request?.offer!=='premium'||order.request?.delivery!=='direct')
        throw new HttpError(409,'Expected a claimed itch.io Lifetime Pass.');
      const revision=Number((await tx.get(entitlement)).data()?.revision||0)+1;
      const next:LedgerGrant={...old,id:newId,product:'desktop_polyglot',metadata:{websiteCheckout:true,stripeCheckoutSessionId:session,
        productCode:old.metadata?.productCode??null,previousGrantId:original.id}};
      const effective=projectEntitlements(uid,[...grants.docs.filter(d=>d.id!==original.id).map(d=>d.data() as LedgerGrant),next],now,revision);
      const audit=await recordAdminAudit({db:this.db,transaction:tx,actor:input.actor,action:'grant.retain_itch_polyglot',
        targetType:'grant',targetId:original.id,summary:'Lifetime Pass changed to itch.io Polyglot after partial refund',
        metadata:{uid,paymentId,session,newId,reason:input.reason,amountRefunded:charge.amount_refunded,currency:payment.currency},now});
      tx.update(original.ref,{state:'revoked',endsAt:at,updatedAt:at,'metadata.stripeCheckoutSessionId':FieldValue.delete(),
        'metadata.originalSessionId':session,'metadata.replacedBy':newId});
      tx.create(replacement,{...next,updatedAt:at,sourceEventId:audit,sourceEventCreated:Math.floor(now.getTime()/1000)});
      tx.update(link,{grantId:newId,retainedProduct:next.product,updatedAt:at});
      tx.set(entitlement,effective);
      return {effective};
    });
  }

  async revokeAdminGrant(input: { actor: AdminActor; grantId: string; reason: string; now: Date }): Promise<Record<string, unknown>> {
    if (input.reason.trim().length < 10) throw new HttpError(400, "A clear audit reason of at least ten characters is required.");
    const snapshot = await this.db.collection("grants").doc(input.grantId).get();
    if (!snapshot.exists) throw new HttpError(404, "Grant not found.");
    const grant = snapshot.data() as { provider: string; providerTransactionId: string; product: Product; uid: string };
    if (grant.provider !== "admin") throw new HttpError(409, "Only manual administrator grants can be revoked here. Use the provider refund/revoke workflow for paid access.");
    await this.store.revokeByProviderTransaction({
      provider: "admin", providerTransactionId: grant.providerTransactionId, state: "revoked",
      sourceEvent: { id: `admin-revoke:${randomUUID()}`, created: Math.floor(input.now.getTime() / 1000) }, at: input.now
    });
    if (isLegacyChapterProduct(grant.product)) {
      await this.store.revokeByProviderTransaction({
        provider: "admin",
        providerTransactionId: chapterMigrationTransactionId(grant.providerTransactionId),
        state: "revoked",
        sourceEvent: { id: `admin-revoke-migration:${randomUUID()}`, created: Math.floor(input.now.getTime() / 1000) },
        at: input.now
      });
    }
    await recordAdminAudit({
      db: this.db, actor: input.actor, action: "grant.revoke", targetType: "grant", targetId: input.grantId,
      summary: `Revoked ${grant.product}`, metadata: { uid: grant.uid, reason: input.reason.trim() }, now: input.now
    });
    return this.customerDetail(grant.uid);
  }

  async updateUserAccess(input: { actor: AdminActor; uid: string; disabled: boolean; reason: string; now: Date }): Promise<Record<string, unknown>> {
    if (input.reason.trim().length < 10) throw new HttpError(400, "A clear audit reason of at least ten characters is required.");
    if (!input.disabled) {
      const request = await this.db.collection("accountDeletionRequests").doc(input.uid).get();
      if (request.data()?.state === "scheduled") {
        throw new HttpError(409, "Deletion is scheduled. Open the account and cancel deletion to restore sign-in during the recovery window.");
      }
    }
    if (input.disabled) await this.auth.updateUser(input.uid, { disabled: true });
    const invalidated = await invalidateDeviceSignInsForUid(this.db, input.uid, input.now);
    await this.auth.revokeRefreshTokens(input.uid);
    const user = input.disabled
      ? await this.auth.getUser(input.uid)
      : await this.auth.updateUser(input.uid, { disabled: false });
    await recordAdminAudit({
      db: this.db, actor: input.actor, action: input.disabled ? "user.disable" : "user.enable", targetType: "user", targetId: input.uid,
      summary: input.disabled ? "Disabled sign-in and revoked sessions" : "Re-enabled sign-in",
      metadata: { reason: input.reason.trim(), ...invalidated }, now: input.now
    });
    return { user: publicUser(user) };
  }

  async revokeSessions(input: { actor: AdminActor; uid: string; reason: string; now: Date }): Promise<void> {
    if (input.reason.trim().length < 10) throw new HttpError(400, "A clear audit reason of at least ten characters is required.");
    const invalidated = await invalidateDeviceSignInsForUid(this.db, input.uid, input.now);
    await this.auth.revokeRefreshTokens(input.uid);
    await recordAdminAudit({
      db: this.db, actor: input.actor, action: "user.sessions.revoke", targetType: "user", targetId: input.uid,
      summary: "Revoked all Firebase sessions and pending device approvals", metadata: { reason: input.reason.trim(), ...invalidated }, now: input.now
    });
  }

  async operations(): Promise<Record<string, unknown>> {
    const [events, outbox, reconciliationRuns, providerSecrets, cloudStorage, cloudStorageMonitor, cloudSaveCleanupMonitor, cleanupPending, cleanupProcessing, cleanupFailed, cleanupFailures, devicePending, deviceApproved, deviceIssuing, deviceConsumed, deviceExpired] = await Promise.all([
      this.db.collection("providerEvents").orderBy("receivedAt", "desc").limit(80).get(),
      this.db.collection("outbox").orderBy("createdAt", "desc").limit(80).get(),
      this.db.collection("subscriptionReconciliationRuns").orderBy("startedAt", "desc").limit(30).get(),
      this.db.collection("providerSecrets").select("encrypted.keyId").get(),
      this.db.collection("operationalMetrics").doc("cloudStorage").get(),
      this.db.collection("operationalMetrics").doc("cloudStorageMonitor").get(),
      this.db.collection("operationalMetrics").doc("cloudSaveCleanup").get(),
      this.count(this.db.collection("cloudSaveCleanupJobs").where("state", "==", "pending")),
      this.count(this.db.collection("cloudSaveCleanupJobs").where("state", "==", "processing")),
      this.count(this.db.collection("cloudSaveCleanupJobs").where("state", "==", "failed")),
      this.db.collection("cloudSaveCleanupJobs").where("state", "==", "failed").limit(50).get(),
      this.count(this.db.collection("deviceSignInSessions").where("state", "==", "pending")),
      this.count(this.db.collection("deviceSignInSessions").where("state", "==", "approved")),
      this.count(this.db.collection("deviceSignInSessions").where("state", "==", "issuing")),
      this.count(this.db.collection("deviceSignInSessions").where("state", "==", "consumed")),
      this.count(this.db.collection("deviceSignInSessions").where("state", "==", "expired"))
    ]);
    const tokensByKeyId = new Map<string, number>();
    for (const secret of providerSecrets.docs) {
      const keyId = secret.get("encrypted.keyId");
      const label = typeof keyId === "string" && keyId ? keyId : "invalid_or_unknown";
      tokensByKeyId.set(label, (tokensByKeyId.get(label) ?? 0) + 1);
    }
    const cleanupMetric = cloudSaveCleanupMonitor.exists ? cloudSaveCleanupMonitor.data() : undefined;
    const cleanupMonitor = cleanupMetric ? {
      state: cleanupMetric.state === "failed" ? "failed" : "succeeded",
      lastRunAt: safeOperationalTimestamp(cleanupMetric.lastRunAt),
      scanned: Math.max(0, Math.trunc(Number(cleanupMetric.scanned) || 0)),
      deleted: Math.max(0, Math.trunc(Number(cleanupMetric.deleted) || 0)),
      failed: Math.max(0, Math.trunc(Number(cleanupMetric.failed) || 0)),
      skipped: Math.max(0, Math.trunc(Number(cleanupMetric.skipped) || 0)),
      lastError: cleanupMetric.state === "failed" ? "Cloud-save cleanup worker failed." : null
    } : null;
    return {
      providerEvents: events.docs.map((doc) => publicProviderEventSummary(doc.id, doc.data())),
      outbox: outbox.docs.map((doc) => publicOutboxSummary(doc.id, doc.data())),
      reconciliationRuns: reconciliationRuns.docs.map((doc) => publicReconciliationRunSummary(doc.id, doc.data())),
      providerTokenVault: {
        encryptedTokens: providerSecrets.size,
        keys: [...tokensByKeyId.entries()].map(([keyId, tokens]) => ({ keyId, tokens })).sort((a, b) => a.keyId.localeCompare(b.keyId))
      },
      deviceSignIn: {
        pending: devicePending,
        approved: deviceApproved,
        issuing: deviceIssuing,
        consumed: deviceConsumed,
        expired: deviceExpired
      },
      cloudStorage: cloudStorage.exists ? cloudStorage.data() : null,
      cloudStorageMonitor: cloudStorageMonitor.exists ? cloudStorageMonitor.data() : null,
      cloudSaveCleanup: {
        pending: cleanupPending,
        processing: cleanupProcessing,
        failed: cleanupFailed,
        monitor: cleanupMonitor,
        failures: cleanupFailures.docs.flatMap((snapshot) => {
          if (!CLEANUP_JOB_ID.test(snapshot.id)) return [];
          const row = snapshot.data();
          return [{
            id: snapshot.id,
            state: "failed",
            attemptCount: Math.max(0, Math.min(10, Math.trunc(Number(row.attemptCount) || 0))),
            createdAt: safeOperationalTimestamp(row.createdAt),
            lastAttemptAt: safeOperationalTimestamp(row.lastAttemptAt),
            lastError: row.lastError === "Cleanup job contained an unsafe object path."
              ? row.lastError
              : "Cloud Storage revision deletion failed."
          }];
        }).sort((a, b) => Date.parse(String(b.lastAttemptAt ?? b.createdAt ?? "")) - Date.parse(String(a.lastAttemptAt ?? a.createdAt ?? "")))
      }
    };
  }

  async retryCloudSaveCleanup(input: { actor: AdminActor; jobId: string; reason: string; now: Date }): Promise<void> {
    if (input.reason.trim().length < 10) throw new HttpError(400, "A clear audit reason is required.");
    const ref = this.db.collection("cloudSaveCleanupJobs").doc(input.jobId);
    await this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new HttpError(404, "Cloud-save cleanup job not found.");
      if (snapshot.data()?.state !== "failed") throw new HttpError(409, "Only terminal failed cleanup jobs can be manually retried.");
      transaction.update(ref, {
        state: "pending",
        attemptCount: 0,
        notBefore: input.now.toISOString(),
        lastError: FieldValue.delete(),
        leaseOwner: FieldValue.delete(),
        leaseUntil: FieldValue.delete(),
        manuallyRetriedAt: input.now.toISOString()
      });
    });
    await recordAdminAudit({
      db: this.db,
      actor: input.actor,
      action: "cloud_save_cleanup.retry",
      targetType: "cloudSaveCleanupJob",
      targetId: input.jobId,
      summary: "Reset failed cloud-save cleanup job for retry",
      metadata: { reason: input.reason.trim() },
      now: input.now
    });
  }

  async retryOutbox(input: { actor: AdminActor; jobId: string; reason: string; now: Date }): Promise<void> {
    if (input.reason.trim().length < 10) throw new HttpError(400, "A clear audit reason is required.");
    const ref = this.db.collection("outbox").doc(input.jobId);
    await this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new HttpError(404, "Outbox job not found.");
      if (snapshot.data()?.state !== "failed") throw new HttpError(409, "Only terminal failed jobs can be manually retried.");
      transaction.update(ref, { state: "pending", attemptCount: 0, notBefore: input.now.toISOString(), lastError: null, manuallyRetriedAt: input.now.toISOString() });
    });
    await recordAdminAudit({ db: this.db, actor: input.actor, action: "outbox.retry", targetType: "outbox", targetId: input.jobId, summary: "Reset failed job for retry", metadata: { reason: input.reason.trim() }, now: input.now });
  }

  async releaseProviderEvent(input: { actor: AdminActor; eventId: string; reason: string; now: Date }): Promise<void> {
    if (input.reason.trim().length < 10) throw new HttpError(400, "A clear audit reason is required.");
    const ref = this.db.collection("providerEvents").doc(input.eventId);
    const snapshot = await ref.get();
    if (!snapshot.exists) throw new HttpError(404, "Provider event not found.");
    if (snapshot.data()?.status !== "failed") throw new HttpError(409, "Only failed provider events can be released.");
    await ref.update({ status: "released", lastAttemptAt: null, releasedForRedeliveryAt: input.now.toISOString() });
    await recordAdminAudit({ db: this.db, actor: input.actor, action: "provider_event.release", targetType: "providerEvent", targetId: input.eventId, summary: "Released failed event for provider redelivery", metadata: { reason: input.reason.trim() }, now: input.now });
  }

  async inventory(): Promise<Record<string, unknown>> {
    const [summary, recent] = await Promise.all([
      this.inventorySummary(),
      this.db.collection("legacyFulfillments").orderBy("createdAt", "desc").limit(30).get()
    ]);
    return {
      initialized: this.inventoryInitialized(summary),
      summary,
      recentFulfillments: recent.docs.map((doc) => publicFulfillmentSummary(doc.id, doc.data()))
    };
  }

  async audit(limit = 100): Promise<Record<string, unknown>> {
    const cappedLimit = Math.min(Math.max(limit, 1), 200);
    const [snapshot, bootstrapSnapshot] = await Promise.all([
      this.db.collection("adminAudit").orderBy("createdAt", "desc").limit(cappedLimit).get(),
      this.db.collection("adminBootstrapAudit").orderBy("createdAt", "desc").limit(cappedLimit).get()
    ]);
    const bootstrapEntries = dataRows(bootstrapSnapshot).map((entry) => ({
      id: entry.id,
      actorUid: entry.actorUid,
      actorEmail: entry.targetEmail ?? "verified bootstrap administrator",
      action: entry.action ?? "admin_claim.set",
      targetType: "user",
      targetId: entry.targetUid,
      summary: `Initial administrator claim ${String(entry.state ?? "recorded")}`,
      metadata: {
        state: entry.state ?? "unknown",
        signInProvider: entry.signInProvider ?? "unknown",
        ...(entry.completedAt ? { completedAt: entry.completedAt } : {}),
        ...(entry.failedAt ? { failedAt: entry.failedAt } : {})
      },
      createdAt: entry.createdAt
    }));
    const entries = [...dataRows(snapshot), ...bootstrapEntries]
      .sort((left, right) => Date.parse(String(right.createdAt ?? "")) - Date.parse(String(left.createdAt ?? "")))
      .slice(0, cappedLimit);
    return { entries };
  }
}
