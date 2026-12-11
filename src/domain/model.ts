export type Provider = "stripe" | "google_play" | "apple" | "steam" | "itch" | "admin";

export type Product =
  | "apple_sandbox_cloud"
  | "mobile_full_monthly"
  | "mobile_polyglot_permanent"
  | "multiplatform_adventurer"
  | "premium_lifetime_pass"
  // Deprecated pre-split website lifetime identifier. Existing ledger rows keep
  // their original product while receiving Premium Lifetime Pass capabilities.
  | "mobile_full_lifetime"
  | "legacy_chapter_1"
  | "legacy_chapter_2"
  | "legacy_chapter_3"
  | "legacy_chapter_4"
  | "legacy_mobile_full"
  | "desktop_language"
  | "desktop_polyglot"
  | "desktop_lifetime";

export type LedgerState = "active" | "grace" | "pending" | "expired" | "revoked" | "refunded";

export interface LedgerGrant {
  id: string;
  uid: string;
  provider: Provider;
  providerCustomerId?: string;
  providerTransactionId: string;
  providerSubscriptionId?: string;
  product: Product;
  state: LedgerState;
  startsAt: string;
  currentPeriodEndsAt?: string;
  graceEndsAt?: string;
  endsAt?: string;
  refundedAt?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface EffectiveEntitlements {
  uid: string;
  computedAt: string;
  revision: number;
  fullGame: boolean;
  allLanguages: boolean;
  cloudSave: boolean;
  cloudSaveEndsAt?: string;
  mobilePlatforms: Array<"android" | "ios">;
  permanentMobilePlatforms: Array<"android" | "ios">;
  pcMacAccess: boolean;
  futureContent: boolean;
  premiumLifetime: boolean;
  multiplatformAdventurer?: boolean;
  secondMobilePlatformEligible: boolean;
  chapters: number[];
  accessKind: "premium_lifetime" | "permanent" | "subscription" | "legacy" | "desktop" | "none";
  subscriptionState: "active" | "grace" | "inactive";
  subscriptionEndsAt?: string;
  graceEndsAt?: string;
  sourceGrantIds: string[];
}

export type ProviderEventStatus = "received" | "processing" | "processed" | "failed" | "released";

export interface ProviderEventRecord {
  id: string;
  provider: Provider;
  providerEventId: string;
  eventType: string;
  receivedAt: string;
  status: ProviderEventStatus;
  attemptCount: number;
  payloadSha256: string;
  processedAt?: string;
  lastError?: string;
}

export type OutboxKind =
  | "manual_access_delivery"
  | "purchase_confirmation"
  | "fulfill_legacy_order"
  | "email_receipt"
  | "allocate_legacy_key"
  | "mailerlite_sync"
  | "meta_conversion"
  | "tiktok_conversion"
  | "google_conversion"
  | "cancel_stripe_subscription"
  | "delete_account_data";

export interface OutboxJob {
  id: string;
  kind: OutboxKind;
  dedupeKey: string;
  createdAt: string;
  notBefore: string;
  attemptCount: number;
  state: "pending" | "processing" | "complete" | "failed" | "canceled";
  payload: Record<string, unknown>;
  completedAt?: string;
  lastError?: string;
}

export interface LegacyOrder {
  id: string;
  stripeCheckoutSessionId: string;
  stripePaymentIntentId?: string;
  buyerEmail: string;
  paymentLinkId?: string;
  productCode: string;
  playMode: "STEAM" | "DIRECT";
  quantity: number;
  amountTotal: number;
  currency: string;
  paidAt: string;
  firebaseUid?: string;
}
