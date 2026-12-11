import type { Product } from "./model.js";

export const websiteOfferProducts = {
  single: "desktop_language",
  polyglot: "desktop_polyglot",
  adventurer: "multiplatform_adventurer",
  premium: "premium_lifetime_pass",
  mobile_monthly: "mobile_full_monthly",
  mobile_permanent: "mobile_polyglot_permanent",
} as const satisfies Record<string, Product>;

export const ADVENTURER_NAME = "WonderLang — Polyglot (Multiplatform)";

// Keep this order aligned with the language labels in website-checkout-locales.json.
export const websiteLearningLanguages = [
  "french", "spanish", "german", "italian", "portuguese", "korean", "japanese", "mandarin", "english", "arabic", "russian",
] as const;
