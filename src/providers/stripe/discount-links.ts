import { createHash } from "node:crypto";
import type Stripe from "stripe";
import type { Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import locales from "../../../catalog/website-checkout-locales.json" with { type: "json" };
import prices from "../../../catalog/website-prices.json" with { type: "json" };
import { HttpError } from "../../http/auth.js";
import { recordAdminAudit, type AdminActor } from "../../admin/audit.js";
import { websiteStripeClient, websiteStripeConfiguration, websitePriceId } from "./website-config.js";
import type { WebsiteSessionRequest } from "./website-session.js";
import { WebsiteCatalogService } from "../../catalog/website-service.js";
import { ADVENTURER_NAME, websiteLearningLanguages } from "../../domain/website-offers.js";

export const discountOffers = { single: "Single language · PC/Mac", polyglot: "Polyglot · PC/Mac", adventurer: ADVENTURER_NAME, premium: "Premium Lifetime Pass", mobile_monthly: "Mobile Monthly", mobile_permanent: "Mobile Permanent" };
const offerSchema=z.enum(["single", "polyglot", "adventurer", "premium", "mobile_monthly", "mobile_permanent"]);
const percentSchema=z.number().int().min(1).max(100);
export type DiscountOffer=z.infer<typeof offerSchema>;
export const discountLinkSchema = z.object({
  channel: z.enum(["newsletter", "website"]).default("newsletter"),
  id: z.string().uuid(), name: z.string().trim().min(1).max(40),
  offer: offerSchema,
  offers: z.array(offerSchema).min(1).max(Object.keys(discountOffers).length).optional(),
  percentOff: z.number().int().min(1).max(100),
  percentOffByOffer: z.object({single:percentSchema,polyglot:percentSchema,adventurer:percentSchema,premium:percentSchema,mobile_monthly:percentSchema,mobile_permanent:percentSchema}).partial().strict().optional(),
  locale: z.string().refine(s => Object.hasOwn(locales,s)), currency: z.string().refine(s => Object.hasOwn(prices,s)),
  delivery: z.enum(["steam", "direct"]).optional(),
  learningLanguage: z.enum(websiteLearningLanguages).optional(),
  mobilePlatform: z.enum(["android", "ios"]).optional(),
  duration: z.enum(["once", "forever", "repeating"]).default("once"), durationMonths: z.number().int().min(1).max(36).optional(),
  expiresAt: z.string().datetime().nullable().default(null)
}).strict().superRefine((v,c) => {
  const invalid=(message:string)=>c.addIssue({code:"custom",message});
  const offers=v.offers??[v.offer];
  if(v.percentOffByOffer){
    if(v.channel!=='website')invalid('Product-specific discounts are available for website sales only.');
    if(offers.some(o=>v.percentOffByOffer?.[o]===undefined)||Object.keys(v.percentOffByOffer).some(o=>!offers.includes(o as DiscountOffer)))invalid('Enter a discount for each selected product only.');
    if(v.percentOffByOffer[v.offer]!==v.percentOff)invalid('The primary product discount must match its percentage.');
  }
  if(v.offers && v.channel!=='website')invalid('Multiple products are available for website sales only.');
  if(new Set(offers).size!==offers.length || !offers.includes(v.offer))invalid('Choose unique products including the primary product.');
  if(v.mobilePlatform==='ios') invalid('iOS purchases are not available yet.');
  if(!offers.includes("mobile_monthly") && v.duration!=="once") invalid("Recurring discounts require Mobile Monthly.");
  if(v.duration==="repeating" && !v.durationMonths) invalid("Enter the number of discounted months.");
  if(v.duration!=="repeating" && v.durationMonths) invalid("Months apply only to repeating discounts.");
  if(!offers.includes("single") && v.learningLanguage) invalid("Learning language applies only to the single-language edition.");
  if(offers.every(o=>o.startsWith("mobile_")) && v.delivery) invalid("Mobile offers do not include desktop delivery.");
  if(!offers.some(o=>o.startsWith("mobile_")) && v.mobilePlatform) invalid("Choose a mobile platform only for mobile offers.");
});
export type DiscountInput = z.infer<typeof discountLinkSchema>;
export const websiteSaleEditSchema = z.object({
  expectedUpdatedAt: z.string().datetime(),
  sale: discountLinkSchema.refine(sale => sale.channel === "website", "Only website sales can be edited here."),
}).strict();
export type DiscountLink = DiscountInput & { active: boolean; ready: boolean; couponId: string; couponIds?: Partial<Record<DiscountOffer,string>>; createdAt: string; updatedAt: string; saleRevision?: string };
export function campaignOffers(link:Pick<DiscountInput,'offer'|'offers'>):DiscountOffer[]{return link.offers??[link.offer]}
function validateExpiry(expiresAt: string | null, now: Date) {
  if (expiresAt && (Date.parse(expiresAt) <= now.getTime() || Date.parse(expiresAt) > now.getTime() + 5 * 365 * 86400000)) {
    throw new HttpError(400, "Expiry must be in the future and within five years.");
  }
}
function couponTerms(sale: DiscountLink, offer: DiscountOffer) {
  const selected = discountForOffer(sale, offer);
  return {
    name: sale.name, percent_off: selected.percentOff, duration: selected.duration,
    ...(selected.duration === "repeating" ? { duration_in_months: selected.durationMonths! } : {}),
    ...(sale.expiresAt ? { redeem_by: Math.floor(Date.parse(sale.expiresAt) / 1000) } : {}),
  };
}
// Keep the existing single-product checkout/public-widget contract. A shared
// campaign is projected onto the product being purchased before validation.
export function discountForOffer(link:DiscountLink,offer:DiscountOffer):DiscountLink {
  if(!campaignOffers(link).includes(offer))throw new HttpError(400,'This checkout does not match the discount link.');
  const result={...link,offer,percentOff:link.percentOffByOffer?.[offer]??link.percentOff,couponId:link.couponIds?.[offer]??(offer===link.offer?link.couponId:'')};
  if(offer!=='mobile_monthly'){result.duration='once';delete result.durationMonths;}
  if(offer!=='single')delete result.learningLanguage;
  if(offer.startsWith('mobile_'))delete result.delivery;else delete result.mobilePlatform;
  return result;
}
export function assertDiscountAvailable(link: DiscountLink, now: Date, request?: WebsiteSessionRequest): void {
  if(link.offer.startsWith('mobile_') && link.mobilePlatform==='ios') throw new HttpError(410,"This offer is no longer available.");
  if(!link.ready || !link.active || (link.expiresAt && Date.parse(link.expiresAt)<=now.getTime())) throw new HttpError(410,"This offer is no longer available.");
  if(request){const selected=discountForOffer(link,request.offer);if((["delivery","learningLanguage","mobilePlatform"] as const).some(k=>selected[k] && selected[k]!==request[k]))throw new HttpError(400,"This checkout does not match the discount link.");}
}
export function applyDiscountToSession(parameters: Stripe.Checkout.SessionCreateParams, link: DiscountLink, origin: string, now: Date) {
  link=discountForOffer(link,(parameters.metadata?.wl_website_offer??link.offer) as DiscountOffer);
  if(!link.couponId)throw new HttpError(409,'This product discount is not ready.');
  delete parameters.allow_promotion_codes;
  parameters.discounts=[{coupon:link.couponId}];
  const campaign={wl_discount_link:link.id,wl_discount_name:link.name,wl_discount_channel:link.channel??'newsletter',wl_discount_percent:String(link.percentOff)};
  parameters.metadata={...parameters.metadata,...campaign};
  if(parameters.subscription_data) parameters.subscription_data.metadata={...parameters.subscription_data.metadata,...campaign};
  if(parameters.payment_intent_data) parameters.payment_intent_data.metadata={...parameters.payment_intent_data.metadata,...campaign};
  const submit=parameters.custom_text?.submit;
  parameters.custom_text={...parameters.custom_text,submit:{message:`${link.name} · −${link.percentOff}%\n\n${submit && typeof submit==="object"?submit.message:""}`}};
  parameters.cancel_url=`${origin}/shop/?campaign=${encodeURIComponent(link.id)}`;
  // Stripe requires at least 30 minutes. A scheduled worker closes sessions
  // crossing a campaign deadline sooner; completed purchases are always honored.
  const minimum=Math.floor(now.getTime()/1000)+1800;
  parameters.expires_at=link.expiresAt ? Math.max(minimum,Math.min(Math.floor(Date.parse(link.expiresAt)/1000),minimum+1800)) : minimum+1800;
}

export class DiscountLinks {
  constructor(private db: Firestore, private stripe: Stripe = websiteStripeClient(), private origin = websiteStripeConfiguration().origin) {}
  private ref(id: string) { if(!z.string().uuid().safeParse(id).success) throw new HttpError(400,"Invalid discount link."); return this.db.collection("websiteDiscountLinks").doc(id); }
  async get(id:string): Promise<DiscountLink> { const snap=await this.ref(id).get(); if(!snap.exists) throw new HttpError(404,"Discount link not found."); return snap.data() as DiscountLink; }
  url(link:DiscountLink) { return `${this.origin}/shop/?campaign=${link.id}&lang=${encodeURIComponent(link.locale)}&currency=${link.currency}`; }
  async saleSelections(): Promise<Record<string,string>> {
    const snapshot=await this.db.collection("websiteSaleSelections").get();
    return Object.fromEntries(snapshot.docs.filter(doc=>Object.hasOwn(discountOffers,doc.id)&&typeof doc.data().campaignId==="string").map(doc=>[doc.id,doc.data().campaignId]));
  }
  async saleCampaigns(now:Date) {
    const selections=await this.saleSelections();
    // One read per distinct campaign, even when it covers every offer.
    const links=new Map(await Promise.all([...new Set(Object.values(selections))].map(async id=>{
      try {const link=await this.get(id);assertDiscountAvailable(link,now);return [id,link] as const;}
      catch(error){if(!(error instanceof HttpError && [404,410].includes(error.status)))throw error;return [id,null] as const;}
    })));
    const result:DiscountLink[]=[];
    for(const [offer,id] of Object.entries(selections)) {
      const link=links.get(id);
      if(link && link.channel==='website' && campaignOffers(link).includes(offer as DiscountOffer))result.push(discountForOffer(link,offer as DiscountOffer));
    }
    return result;
  }
  async assertPublished(link:DiscountLink) {
    if(link.channel!=="website")return;
    const selected=await this.db.collection("websiteSaleSelections").doc(link.offer).get();
    if(selected.data()?.campaignId!==link.id)throw new HttpError(410,"This sale is no longer published.");
  }
  async closeCampaignSessions(id:string,now:Date,offer?:DiscountOffer) {
    const sessions=await this.db.collection("websiteDiscountSessions").where("campaignId","==",id).get();
    for(const session of sessions.docs)if(!offer||!session.data().offer||session.data().offer===offer)await session.ref.update({closeAfter:now.toISOString()});
    await this.closeDueSessions(now);
  }
  async setWebsiteSale(id:string,enabled:boolean,actor:AdminActor,now:Date) {
    const ref=this.ref(id);
    const {link,replaced}=await this.db.runTransaction(async tx=>{
      const snapshot=await tx.get(ref);
      if(!snapshot.exists)throw new HttpError(404,"Discount link not found.");
      const link=snapshot.data() as DiscountLink;
      if(link.channel!=="website")throw new HttpError(400,"Only website sales can be published here.");
      if(enabled)assertDiscountAvailable(link,now);
      const offers=campaignOffers(link);
      const refs=offers.map(offer=>this.db.collection("websiteSaleSelections").doc(offer));
      const old=await Promise.all(refs.map(ref=>tx.get(ref)));
      const replaced:Array<{id:string;offer:DiscountOffer}>=[];
      refs.forEach((ref,i)=>{const previous=old[i]?.data()?.campaignId;
        if(enabled||previous===id){tx.set(ref,{campaignId:enabled?id:null,updatedAt:now.toISOString()});if(previous&&(previous!==id||!enabled))replaced.push({id:previous,offer:offers[i]!});}
      });return {link,replaced};
    });
    for(const previous of replaced)await this.closeCampaignSessions(previous.id,now,previous.offer);
    await recordAdminAudit({db:this.db,actor,action:"discount-link.website-sale",targetType:"discount-link",targetId:id,summary:`${enabled?"Selected":"Removed"} ${link.name} for the website and demo`,now});
    return {id,enabled};
  }
  async list() {
    const snapshot=await this.db.collection("websiteDiscountLinks").orderBy("createdAt","desc").limit(250).get();
    const saleSelections=await this.saleSelections();
    return {saleSelections,links:snapshot.docs.map(doc=>{const link=doc.data() as DiscountLink; return {...link,url:this.url(link)};}), offers:discountOffers,locales:Object.keys(locales),currencies:Object.keys(prices)};
  }
  async create(input:DiscountInput,actor:AdminActor,now:Date) {
    validateExpiry(input.expiresAt,now);
    const ref=this.ref(input.id);
    await this.db.runTransaction(async tx=>{
      const old=await tx.get(ref);
      if(old.exists){ const saved=old.data() as DiscountLink; for(const key of Object.keys(input) as Array<keyof DiscountInput>) if(JSON.stringify(key==="channel"?(saved.channel??"newsletter"):saved[key])!==JSON.stringify(input[key])) throw new HttpError(409,"This link was already created with different settings."); return; }
      tx.create(ref,{...input,active:false,ready:false,couponId:`wl_campaign_${input.id}`,createdAt:now.toISOString(),updatedAt:now.toISOString()});
    });
    return this.provision(input.id,actor,now);
  }
  async editWebsiteSale(id: string, edit: z.infer<typeof websiteSaleEditSchema>, actor: AdminActor, now: Date) {
    const { expectedUpdatedAt } = edit;
    const sale = { ...edit.sale, expiresAt: edit.sale.expiresAt ? new Date(edit.sale.expiresAt).toISOString() : null };
    const current = await this.get(id);
    const assertEditable = (link: DiscountLink) => {
      if (link.channel !== "website" || sale.channel !== "website" || sale.id !== id) {
        throw new HttpError(400, "Only the selected website sale can be edited here.");
      }
      if (link.updatedAt !== expectedUpdatedAt) {
        throw new HttpError(409, "This sale changed while you were editing it. Refresh Website sales and try again.");
      }
    };
    assertEditable(current);
    validateExpiry(sale.expiresAt, now);

    const updatedAt = new Date(Math.max(now.getTime(), Date.parse(expectedUpdatedAt) + 1)).toISOString();
    const updated: DiscountLink = {
      ...sale, active: current.active, ready: true, couponId: "", couponIds: {},
      createdAt: current.createdAt, updatedAt, saleRevision: updatedAt,
    };
    const offers = campaignOffers(updated);
    const previousOffers = campaignOffers(current);
    const removedOffers = previousOffers.filter(offer => !offers.includes(offer));
    const couponIds = await Promise.all(offers.map(async offer => {
      const terms = couponTerms(updated, offer);
      if (current.ready && previousOffers.includes(offer) && JSON.stringify(terms) === JSON.stringify(couponTerms(current, offer))) {
        const couponId = discountForOffer(current, offer).couponId;
        if (couponId) return [offer, couponId] as const;
      }
      // Prepare replacements first. The old coupons remain usable by existing checkouts.
      const hash = createHash("sha256").update(JSON.stringify([id, offer, expectedUpdatedAt, terms])).digest("hex");
      const couponId = `wl_sale_${hash}`;
      await this.ensureCoupon(id, offer, couponId, terms, true);
      return [offer, couponId] as const;
    }));
    updated.couponIds = Object.fromEntries(couponIds);
    updated.couponId = updated.couponIds[updated.offer]!;

    const ref = this.ref(id);
    const deadline = sale.expiresAt;
    const shortened = deadline !== null && (!current.expiresAt || Date.parse(deadline) < Date.parse(current.expiresAt));
    const queue = this.db.collection("websiteDiscountSessions");
    const selectionRefs = removedOffers.map(offer => this.db.collection("websiteSaleSelections").doc(offer));
    await this.db.runTransaction(async tx => {
      const fresh = await tx.get(ref);
      if (!fresh.exists) throw new HttpError(404, "Discount link not found.");
      assertEditable(fresh.data() as DiscountLink);
      const [selections, sessions] = await Promise.all([
        Promise.all(selectionRefs.map(selection => tx.get(selection))),
        shortened || removedOffers.length ? tx.get(queue.where("campaignId", "==", id)) : null,
      ]);
      tx.set(ref, updated);
      selections.forEach((selection, index) => {
        if (selection.data()?.campaignId === id) {
          tx.set(selectionRefs[index]!, { campaignId: null, updatedAt });
        }
      });
      for (const session of sessions?.docs ?? []) {
        const { offer, closeAfter } = session.data();
        const cutoff = removedOffers.includes(offer ?? current.offer) ? updatedAt : shortened ? deadline : null;
        if (cutoff && closeAfter > cutoff) tx.update(session.ref, { closeAfter: cutoff });
      }
      await recordAdminAudit({
        db: this.db, actor, action: "discount-link.edit-website-sale", targetType: "discount-link", targetId: id,
        summary: `Edited website sale ${sale.name}`, metadata: { previousExpiry: current.expiresAt ?? null, expiresAt: deadline },
        now, transaction: tx,
      });
    });
    return { ...updated, url: this.url(updated) };
  }
  private async ensureCoupon(id: string, offer: DiscountOffer, couponId: string, terms: ReturnType<typeof couponTerms>, edited = false) {
    const priceId = offer === "adventurer" ? (await new WebsiteCatalogService(this.db).get()).adventurerPriceId : websitePriceId(offer);
    if (!priceId) throw new HttpError(409, "Set up the Polyglot (Multiplatform) Stripe price under Prices first.");
    const price = await this.stripe.prices.retrieve(priceId);
    if (!price.active || !price.livemode) throw new HttpError(409, "The website price is not active in live mode.");
    const product = typeof price.product === "string" ? price.product : price.product.id;
    try {
      await this.stripe.coupons.create({
        id: couponId, ...terms, applies_to: { products: [product] }, metadata: { wl_discount_link: id },
      }, { idempotencyKey: edited ? couponId : `wl-discount-link:${id}${couponId === `wl_campaign_${id}` ? "" : ":" + offer}` });
    } catch (error) {
      // Recover a successful Stripe creation followed by an interrupted database write.
      const existing = await this.stripe.coupons.retrieve(couponId).catch(() => null);
      if (!existing || !existing.valid || existing.metadata?.wl_discount_link !== id ||
        existing.percent_off !== terms.percent_off || existing.duration !== terms.duration ||
        (existing.duration_in_months ?? undefined) !== terms.duration_in_months ||
        !existing.applies_to?.products?.includes(product) ||
        (edited && (existing.name !== terms.name || (existing.redeem_by ?? undefined) !== terms.redeem_by))) throw error;
    }
  }
  async provision(id:string,actor:AdminActor,now:Date) {
    const link=await this.get(id); if(link.ready) return {...link,url:this.url(link)};
    if(link.expiresAt && Date.parse(link.expiresAt)<=now.getTime()) throw new HttpError(400,"This campaign has already expired. Create a new one.");
    const couponIds:Partial<Record<DiscountOffer,string>>={};
    for(const offer of campaignOffers(link)){
    const couponId=offer===link.offer?link.couponId:`wl_campaign_${link.id}_${offer}`;
    await this.ensureCoupon(id,offer,couponId,couponTerms(link,offer));
    couponIds[offer]=couponId;
    }
    const provisioned=await this.db.runTransaction(async tx=>{
      const ref=this.ref(id),fresh=await tx.get(ref);
      if(fresh.data()?.ready) return false;
      tx.update(ref,{ready:true,active:true,couponIds,updatedAt:now.toISOString()});
      return true;
    });
    if(provisioned) await recordAdminAudit({db:this.db,actor,action:"discount-link.create",targetType:"discount-link",targetId:id,summary:`Created ${link.name}: ${campaignOffers(link).map(offer=>`${discountOffers[offer]} ${discountForOffer(link,offer).percentOff}% off`).join(', ')}`,now});
    return {...await this.get(id),url:this.url(link)};
  }
  async setActive(id:string,active:boolean,actor:AdminActor,now:Date) {
    const ref=this.ref(id);
    const link=await this.db.runTransaction(async tx=>{
      const snapshot=await tx.get(ref);
      if(!snapshot.exists)throw new HttpError(404,"Discount link not found.");
      const link=snapshot.data() as DiscountLink;
      if(!link.ready)throw new HttpError(409,"Finish setting up this link first.");
      if(active && link.expiresAt && Date.parse(link.expiresAt)<=now.getTime())throw new HttpError(400,link.channel==="website"?"Set a future expiry before activating this sale.":"Expired links cannot be reactivated. Create a new link.");
      tx.update(ref,{active,updatedAt:new Date(Math.max(now.getTime(),Date.parse(link.updatedAt)+1)).toISOString()});
      return link;
    });
    await recordAdminAudit({db:this.db,actor,action:active?"discount-link.activate":"discount-link.deactivate",targetType:"discount-link",targetId:id,summary:`${active?"Activated":"Deactivated"} ${link.name}`,now});
    if(!active) {
      const sessions=await this.db.collection("websiteDiscountSessions").where("campaignId","==",id).get();
      // Queue all outstanding sessions before attempting Stripe, so failures retry.
      for(const session of sessions.docs) await session.ref.update({closeAfter:now.toISOString()});
      await this.closeDueSessions(now);
    }
    return {id,active};
  }
  async registerSession(link:DiscountLink,session:Stripe.Checkout.Session,now:Date) {
    const ref=this.db.collection("websiteDiscountSessions").doc(session.id);
    const entry={campaignId:link.id,offer:link.offer};
    try {
      await this.db.runTransaction(async tx=>{
        const [saved,queued]=await Promise.all([tx.get(this.ref(link.id)),tx.get(ref)]);
        if(!saved.exists)throw new HttpError(404,"Discount link not found.");
        const fresh=discountForOffer(saved.data() as DiscountLink,link.offer);
        assertDiscountAvailable(fresh,now);
        if(fresh.channel==="website") {
          const selected=await tx.get(this.db.collection("websiteSaleSelections").doc(link.offer));
          if(selected.data()?.campaignId!==link.id)throw new HttpError(410,"This sale is no longer published.");
          if(fresh.saleRevision!==link.saleRevision)throw new HttpError(409,"This sale has changed. Please select your offer again.");
        }
        const closeAfter=Math.min(session.expires_at*1000,fresh.expiresAt?Date.parse(fresh.expiresAt):Infinity,Date.parse(queued.data()?.closeAfter)||Infinity);
        if(closeAfter<=now.getTime())throw new HttpError(409,"This checkout has expired. Please select your offer again.");
        tx.set(ref,{...entry,closeAfter:new Date(closeAfter).toISOString()});
      });
    } catch(error) {
      await ref.set({...entry,closeAfter:now.toISOString()});
      if(session.status==="open") await this.stripe.checkout.sessions.expire(session.id);
      await ref.delete(); throw error;
    }
  }
  async closeDueSessions(now:Date) {
    const due=await this.db.collection("websiteDiscountSessions").where("closeAfter","<=",now.toISOString()).limit(100).get();
    let closed=0;
    for(const doc of due.docs) {
      try { const session=await this.stripe.checkout.sessions.retrieve(doc.id); if(session.status==="open") await this.stripe.checkout.sessions.expire(doc.id); await doc.ref.delete(); closed++; }
      catch { /* Keep the row for the next scheduled retry. */ }
    }
    return {scanned:due.size,closed};
  }
}
