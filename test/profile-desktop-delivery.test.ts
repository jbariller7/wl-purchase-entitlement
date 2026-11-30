import { describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import type { LedgerGrant } from "../src/domain/model.js";
import { ownedWebsitePurchases } from "../src/providers/stripe/website-commerce.js";

describe("profile desktop deliveries", () => {
  it("shows the assigned website download and historical Steam key for their active owner", async () => {
    const order = (id: string, data: object) => ({ id, data: () => data });
    const website = order("cs_site", { buyerEmail: "buyer@example.com", request: { offer: "single", delivery: "direct", learningLanguage: "french" } });
    const lookup = vi.fn((collection: string) => ({
      where: (field: string, _eq: string, uid: string) => {
        expect([collection, field, uid]).toEqual(["websiteOrders", "claimedByUid", "u"]);
        return { get: async () => ({ docs: [website] }) };
      },
      doc: (id: string) => ({ get: async () => collection === "legacyOrders"
        ? order(id, { firebaseUid: "u", buyerEmail: "buyer@example.com", productCode: "French", playMode: "STEAM" })
        : { exists: true, data: () => ({ keys: [{ key: id === "cs_site" ? "https://example.test/download" : "TEST-STEAM" }] }) } })
    }));
    const grants = ["cs_site", "cs_old"].map((id, index) => ({ id, uid: "u", provider: index ? "steam" : "stripe",
      providerTransactionId: id, product: "desktop_language", state: "active", startsAt: "2020-01-01", metadata: { stripeCheckoutSessionId: id } })) as LedgerGrant[];
    const db = { collection: lookup } as unknown as Firestore;
    expect(await ownedWebsitePurchases(db, "u", grants)).toMatchObject([
      { learningLanguage: "french", delivery: "direct", keys: ["https://example.test/download"] },
      { learningLanguage: "french", delivery: "steam", keys: ["TEST-STEAM"] }
    ]);
    expect((await ownedWebsitePurchases(db, "u", grants.map(g => ({ ...g, state: "refunded" })))).every(row => !row.keys.length)).toBe(true);
    expect(await ownedWebsitePurchases(db, "u", grants.map(g => ({ ...g, uid: "different" })))).toMatchObject([{ keys: [] }]);
  });
});
