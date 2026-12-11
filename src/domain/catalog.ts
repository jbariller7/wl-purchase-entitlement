import type { Product } from "./model.js";

export const MONTHLY_PRICE_USD_CENTS = 699;
export const POLYGLOT_PERMANENT_PRICE_USD_CENTS = 3199;
export const PREMIUM_LIFETIME_PRICE_USD_CENTS = 5999;
/** @deprecated Use PREMIUM_LIFETIME_PRICE_USD_CENTS. */
export const LIFETIME_PRICE_USD_CENTS = PREMIUM_LIFETIME_PRICE_USD_CENTS;
export const STRIPE_SUBSCRIPTION_TRIAL_DAYS = 3;
export const STRIPE_FAILURE_GRACE_DAYS = 7;
export const LEGACY_CHAPTER_FULL_UPGRADE_CUTOFF = "2026-08-24T23:59:59.999Z";

export const PRODUCT_CAPABILITIES: Record<
  Product,
  {
    fullGame: boolean;
    allLanguages: boolean;
    cloudSave: boolean;
    pcMacAccess?: boolean;
    futureContent?: boolean;
    secondMobilePlatformEligible?: boolean;
    chapter?: number;
  }
> = {
  apple_sandbox_cloud: { fullGame: false, allLanguages: false, cloudSave: true },
  mobile_full_monthly: { fullGame: true, allLanguages: true, cloudSave: false },
  mobile_polyglot_permanent: { fullGame: true, allLanguages: true, cloudSave: false },
  multiplatform_adventurer: { fullGame: true, allLanguages: true, cloudSave: true, pcMacAccess: true },
  premium_lifetime_pass: {
    fullGame: true,
    allLanguages: true,
    cloudSave: true,
    pcMacAccess: true,
    futureContent: true,
    secondMobilePlatformEligible: false
  },
  // Grandfather pre-split website lifetime grants as Premium, never as the
  // cheaper platform-scoped Polyglot purchase.
  mobile_full_lifetime: {
    fullGame: true,
    allLanguages: true,
    cloudSave: true,
    pcMacAccess: true,
    futureContent: true,
    secondMobilePlatformEligible: false
  },
  // The 2026 migration deliberately gifts permanent full access to every
  // historical mobile purchaser, including the handful of chapter owners.
  legacy_mobile_full: { fullGame: true, allLanguages: true, cloudSave: false },
  legacy_chapter_1: { fullGame: false, allLanguages: false, cloudSave: false, chapter: 1 },
  legacy_chapter_2: { fullGame: false, allLanguages: false, cloudSave: false, chapter: 2 },
  legacy_chapter_3: { fullGame: false, allLanguages: false, cloudSave: false, chapter: 3 },
  legacy_chapter_4: { fullGame: false, allLanguages: false, cloudSave: false, chapter: 4 },
  desktop_language: { fullGame: false, allLanguages: false, cloudSave: false, pcMacAccess: true },
  desktop_polyglot: { fullGame: false, allLanguages: false, cloudSave: false, pcMacAccess: true },
  desktop_lifetime: { fullGame: false, allLanguages: false, cloudSave: false, pcMacAccess: true }
};

export const LEGACY_PLAY_PRODUCT_MAP: Record<string, Product> = {
  wonderlangch1: "legacy_chapter_1",
  wonderlangch2: "legacy_chapter_2",
  wonderlangch3: "legacy_chapter_3",
  wonderlangch4: "legacy_chapter_4",
  wonderlangfull: "mobile_polyglot_permanent"
};
