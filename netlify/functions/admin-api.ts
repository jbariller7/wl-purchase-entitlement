import { purchaseDetails } from "../../src/admin/purchase-details.js";
import { issueCustomerEmailVerification } from "../../src/admin/customer-email-verification.js";
import {PasswordRecoveryService} from "../../src/identity/password-recovery.js";
import {EntitlementStore} from '../../src/infrastructure/entitlement-store.js';
import { ReviewerAccounts } from "../../src/admin/reviewer-accounts.js";
import {listVipReservations,syncVipSession} from '../../src/beyond-vip/service.js';
import {vipPledgeSummary} from '../../src/beyond-vip/pledge-summary.js';
import {ensureAdminCustomer} from '../../src/admin/create-customer.js';
import {queueAccessDelivery,accessDeliveryStatus} from '../../src/admin/access-delivery.js';
import {emailCopy} from '../../src/email/copy.js';
import {websiteStripeClient} from '../../src/providers/stripe/website-config.js';
import {listContacts} from '../../src/contact/service.js';
import {recordAdminAudit} from '../../src/admin/audit.js';
import {orderEmailStatus,testOrderEmail} from '../../src/email/admin.js';
import { DiscountLinks, discountLinkSchema, websiteSaleEditSchema } from "../../src/providers/stripe/discount-links.js";
import type { Config } from "@netlify/functions";
import { withLambda } from "@netlify/aws-lambda-compat";
import type { HandlerEvent, HandlerResponse, LambdaHandler } from "@netlify/aws-lambda-compat";
import { z } from "zod";
import { AdminBillingService } from "../../src/admin/billing-service.js";
import { WebsiteCatalogService } from "../../src/catalog/website-service.js";
import { accountDirectory, directoryQuery } from "../../src/admin/account-directory.js";
import { AdminCloudSaveService } from "../../src/admin/cloud-save-service.js";
import { LegacyKeyInventoryDiagnosticService } from "../../src/legacy/key-inventory-diagnostic.js";
import { AdminImportService } from "../../src/admin/import-service.js";
import { AdminOperationsService } from "../../src/admin/operations-service.js";
import { AdminProviderDiagnosticService } from "../../src/admin/provider-diagnostic-service.js";
import type { AdminActor } from "../../src/admin/audit.js";
import {salesMonth,stripeSales} from '../../src/analytics/stripe-sales.js';
import { experimentControl,controlExperiment,experimentReport } from '../../src/analytics/website-experiments.js';
import { deploymentControls } from "../../src/config/env.js";
import { requireAppCheck } from "../../src/http/app-check.js";
import { HttpError, requireAdmin, requireUser } from "../../src/http/auth.js";
import { apiAllowedOrigins, requestHeader, requireAllowedOrigin } from "../../src/http/origin.js";
import { consumeRateLimit, type RateLimitPolicy } from "../../src/http/rate-limit.js";
import { errorResponse, json, parseJsonBody } from "../../src/http/response.js";
import { firebaseAppCheck, firebaseAuth, firebaseStorage, firestore } from "../../src/infrastructure/firebase.js";

export const config: Config = {
  rateLimit: { windowSize: 60, windowLimit: 120, aggregateBy: ["domain", "ip"] }
};

const reason = z.string().trim().min(10).max(500);
const createCustomerSchema=z.object({
 email:z.string().trim().email().max(254),
 product:z.enum(['mobile_polyglot_permanent','premium_lifetime_pass','multiplatform_adventurer']),
 mobilePlatform:z.enum(['android','ios']).optional(),
 reason,
 endsAt:z.string().datetime().optional(),
 requestId:z.string().uuid(),
 sendEmail:z.boolean().default(false),
 delivery:z.enum(['none','steam','direct']).default('none'),
 locale:z.string().refine(v=>Object.hasOwn(emailCopy,v),'Choose a supported email language.').default('en')
}).strict().refine(value=>value.product==='multiplatform_adventurer'||Boolean(value.mobilePlatform),'Choose Android or iOS.');
const confirmation = z.string().trim().min(3).max(100);
const grantSchema = z.object({
  product: z.enum(["mobile_polyglot_permanent", "premium_lifetime_pass", "multiplatform_adventurer", "mobile_full_lifetime", "legacy_mobile_full", "legacy_chapter_1", "legacy_chapter_2", "legacy_chapter_3", "legacy_chapter_4"]),
  mobilePlatform: z.enum(["android", "ios"]).optional(),
  reason,
  endsAt: z.string().datetime().optional()
}).superRefine((value, context) => {
  if ((value.product === "mobile_polyglot_permanent" || value.product === "premium_lifetime_pass") && !value.mobilePlatform) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["mobilePlatform"], message: "Choose Android or iOS." });
  }
});
const pricePreviewSchema = z.union([
 z.object({kind:z.enum(["single", "polyglot", "premium"]),unitAmount:z.number().int().min(1).max(100_000_000),currency:z.string().trim().length(3)}).strict(),
 z.object({kind:z.enum(["single", "polyglot", "premium"]),percentChange:z.number().gt(-100).max(1000)}).strict()
]);
const commitSchema = z.object({ previewId: z.string().uuid(), confirmationPhrase: confirmation });
const refundPreviewSchema = z.object({
  websitePayment: z.boolean().optional(),
  uid: z.string().min(1).max(128),
  paymentIntentId: z.string().startsWith("pi_").max(255),
  amount: z.number().int().positive().optional(),
  reason: z.enum(["duplicate", "fraudulent", "requested_by_customer"]),
  note: reason
});
const importRowSchema = z.object({
  email: z.string().trim().email().max(320),
  kind: z.enum(["mobile_lifetime", "mobile_polyglot_permanent", "premium_lifetime_pass", "legacy_mobile_full", "legacy_chapter_1", "legacy_chapter_2", "legacy_chapter_3", "legacy_chapter_4", "desktop_discount"]),
  externalId: z.string().trim().min(1).max(200),
  mobilePlatform: z.enum(["android", "ios"]).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  note: z.string().trim().min(5).max(500)
}).superRefine((value, context) => {
  if ((value.kind === "mobile_polyglot_permanent" || value.kind === "premium_lifetime_pass") && !value.mobilePlatform) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["mobilePlatform"], message: "Choose Android or iOS." });
  }
});
const importPreviewSchema = z.object({ rows: z.array(importRowSchema).min(1).max(500) });
const reasonSchema = z.object({ reason });
const restoreProfileSchema = z.object({ reason, confirmationPhrase: confirmation });
const accessSchema = z.object({ disabled: z.boolean(), reason });
const repairEmailSchema = z.object({ email: z.string().trim().email().max(320), reason });

function routePath(event: HandlerEvent): string {
  return event.path.replace(/^\/\.netlify\/functions\/admin-api/, "").replace(/^\/admin-api/, "") || "/";
}

function secured(event: HandlerEvent, response: HandlerResponse): HandlerResponse {
  const origin = requestHeader(event.headers, "origin");
  const allowed = apiAllowedOrigins(false);
  return {
    ...response,
    headers: {
      ...(response.headers ?? {}),
      ...(origin && allowed.has(origin) ? { "access-control-allow-origin": origin } : {}),
      "access-control-allow-headers": "authorization, content-type, x-firebase-appcheck",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "cache-control": "no-store, max-age=0",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      vary: "Origin"
    }
  };
}

function adminRateLimitPolicy(method: string, path: string): RateLimitPolicy {
  if (method === "POST" && path === "/v1/imports/commit") return { action: "admin-import-chunk", limit: 300, windowSeconds: 10 * 60 };
  if (path.endsWith("/commit")) return { action: "admin-commit", limit: 10, windowSeconds: 60 * 60 };
  if (method === "POST") return { action: "admin-write", limit: 30, windowSeconds: 10 * 60 };
  return { action: "admin-read", limit: 180, windowSeconds: 60 };
}

function body<T>(schema: z.ZodType<T>, event: HandlerEvent): T {
  const parsed = schema.safeParse(parseJsonBody(event.body));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((issue) => issue.message).join("; "));
  return parsed.data;
}

async function dispatch(event: HandlerEvent): Promise<HandlerResponse> {
  requireAllowedOrigin(requestHeader(event.headers, "origin"), apiAllowedOrigins(false));
  if (event.httpMethod === "OPTIONS") return { statusCode: 204 };
  const token = requireAdmin(await requireUser(requestHeader(event.headers, "authorization")));
  await requireAppCheck(
    requestHeader(event.headers, "x-firebase-appcheck"),
    firebaseAppCheck(),
    deploymentControls().APP_CHECK_ENFORCEMENT_ENABLED
  );
  const actor: AdminActor = { uid: token.uid, email: token.email! };
  const db = firestore();
  const path = routePath(event);
  const now = new Date();
  await consumeRateLimit({ db, namespace: "admin", subject: token.uid, policy: adminRateLimitPolicy(event.httpMethod, path), now });
  if(event.httpMethod==='GET'&&path==='/v1/beyond-vip'){
    const q=event.queryStringParameters??{};
    const [page,pledgeSummary]=await Promise.all([
      listVipReservations(db,q.cursor,{...(q.tier?{tier:q.tier}:{}),...(q.state?{state:q.state}:{}),...(q.q?{q:q.q}:{})}),
      q.cursor?Promise.resolve(undefined):vipPledgeSummary(db)
    ]);
    return json(200,{...page,...(pledgeSummary?{pledgeSummary}:{})});
  }
  const vipRefresh=path.match(/^\/v1\/beyond-vip\/(cs_live_[A-Za-z0-9]+)\/refresh$/);
  if(event.httpMethod==='POST'&&vipRefresh){
    if(!(await db.collection('beyondVipReservations').doc(vipRefresh[1]!).get()).exists)throw new HttpError(404,'Reservation not found.');
    const result=await syncVipSession(db,websiteStripeClient(),vipRefresh[1]!,'admin-refresh');
    await recordAdminAudit({db,actor,action:'beyond-vip.refresh',targetType:'vip-reservation',targetId:vipRefresh[1]!,summary:'Refreshed VIP reservation payment status from Stripe',now});
    return json(200,result);
  }
  if(event.httpMethod==='GET'&&path==='/v1/contacts')return json(200,await listContacts(db,event.queryStringParameters?.cursor));
  const contactMatch=path.match(/^\/v1\/contacts\/([0-9a-f-]{36})$/i);
  if(event.httpMethod==='POST'&&contactMatch){
    const input=body(z.union([z.object({status:z.enum(['new','read','resolved'])}).strict(),z.object({retryEmail:z.literal(true)}).strict()]),event);
    const ref=db.collection('contactMessages').doc(contactMatch[1]!);
    await db.runTransaction(async tx=>{
      const doc=await tx.get(ref);if(!doc.exists)throw new HttpError(404,'Message not found');
      if('retryEmail'in input){if(doc.data()?.emailState!=='failed')throw new HttpError(409,'Only failed delivery can be retried');tx.update(ref,{emailState:'queued',attempts:0,nextAttemptAt:now.toISOString(),lastError:null})}
      else tx.update(ref,{status:input.status,updatedAt:now.toISOString()});
    });
    await recordAdminAudit({db,actor,action:'contact.update',targetType:'contact',targetId:contactMatch[1]!,summary:'retryEmail'in input?'Retried contact email forwarding':'Marked contact '+input.status,now});
    return json(200,{ok:true});
  }
  if (event.httpMethod === "POST" && path === "/v1/customer-password-recovery") {
    const input = body(z.object({email:z.string().trim().email(), reason,
      ownershipVerified:z.literal(true)}).strict(), event);
    return json(201, await new PasswordRecoveryService(db, firebaseAuth()).issue({...input,actor,now}));
  }
  if (event.httpMethod === "POST" && path === "/v1/customer-email-verification") {
    const input = body(z.object({ email: z.string().trim().email().max(254), reason }).strict(), event);
    return json(201, await issueCustomerEmailVerification(db, firebaseAuth(), { ...input, actor, now }));
  }
  const operations = new AdminOperationsService(db, firebaseAuth());
  const billing = new AdminBillingService(db);
  const diagnostics = new AdminProviderDiagnosticService(db);
  const imports = new AdminImportService(db, firebaseAuth());
  if (event.httpMethod === "POST" && path === "/v1/pending-grants/revoke-lifetime") {
    const input = body(z.object({ email: z.string().trim().email(), reason }).strict(), event);
    return json(200, await imports.revokePendingLifetimePass({ ...input, actor, now }));
  }
  const cloudSaves = new AdminCloudSaveService(db, firebaseStorage());
  const keyInventoryDiagnostic = new LegacyKeyInventoryDiagnosticService();

  if (path === "/v1/discount-links") {
    const discounts = new DiscountLinks(db);
    if (event.httpMethod === "GET") {
      const [list, catalog] = await Promise.all([discounts.list(),new WebsiteCatalogService(db).get()]);
      return json(200,{...list,prices:catalog.prices,adventurerPrices:catalog.adventurerPrices,
        adventurerAvailable:catalog.adventurerAvailable,adventurerConfigured:Boolean(catalog.adventurerPriceId)});
    }
    if (event.httpMethod === "POST") return json(201, await discounts.create(discountLinkSchema.parse(body(discountLinkSchema, event)), actor, now));
  }
  if(path==='/v1/beyond-preorders'&&event.httpMethod==='GET'){
    const orders=await db.collection('beyondPreorders').orderBy('paidAt','desc').get();
    return json(200,{orders:orders.docs.map(d=>({paymentId:d.id,...d.data()}))});
  }
  if(path==='/v1/stripe-sales'&&event.httpMethod==='GET')return json(200,await salesMonth(db,event.queryStringParameters?.month));
  if(path==='/v1/experiments'){
    if(event.httpMethod==='GET'){
      const report=await experimentReport(db,event.queryStringParameters?.id);
      const test=report.selected;
      const sales=test?await stripeSales(db,test.startedAt,test.endedAt??Date.now()):null;
      return json(200,{...report,paidOrders:sales?.counts});
    }
    if(event.httpMethod==='POST')return json(200,await controlExperiment(db,body(experimentControl,event),actor.uid));
  }
  const discountAction = path.match(/^\/v1\/discount-links\/([0-9a-f-]+)\/(active|provision|website-sale|edit-website-sale)$/i);
  if (event.httpMethod === "POST" && discountAction) {
    const discounts = new DiscountLinks(db);
    if (discountAction[2] === "edit-website-sale") {
      return json(200, await discounts.editWebsiteSale(discountAction[1]!, websiteSaleEditSchema.parse(body(websiteSaleEditSchema, event)), actor, now));
    }
    if (discountAction[2] === "website-sale") return json(200, await discounts.setWebsiteSale(discountAction[1]!, body(z.object({enabled:z.boolean()}).strict(), event).enabled, actor, now));
    if (discountAction[2] === "provision") return json(200, await discounts.provision(discountAction[1]!, actor, now));
    return json(200, await discounts.setActive(discountAction[1]!, body(z.object({active:z.boolean()}).strict(), event).active, actor, now));
  }

  if (event.httpMethod === "GET" && path === "/v1/session") {
    return json(200, {
      actor,
      providers: token.firebase?.sign_in_provider ? [token.firebase.sign_in_provider] : [],
      capabilities: ["customers", "grants", "prices", "refunds", "imports", "second_platform_requests", "cloud_save_download", "provider_diagnostics", "operations", "inventory", "audit"],
      controls: deploymentControls()
    });
  }
  if (event.httpMethod === "GET" && path === "/v1/overview") return json(200, { ...await operations.overview(), reviewers: await new ReviewerAccounts(db, firebaseAuth()).list(now) });
  if (event.httpMethod === "POST" && path === "/v1/reviewers") {
    const input = body(z.object({ slot: z.enum(["apple", "google"]) }).strict(), event);
    return json(201, await new ReviewerAccounts(db, firebaseAuth()).create(input.slot, actor, now));
  }
  const reviewerCredentials = path.match(/^\/v1\/reviewers\/(apple|google)\/credentials$/);
  if (reviewerCredentials) {
    const slot = reviewerCredentials[1] as "apple" | "google";
    const service = new ReviewerAccounts(db, firebaseAuth());
    if (event.httpMethod === "GET") return json(200, await service.credentials(slot, actor, now));
    if (event.httpMethod === "POST") {
      const input = body(z.object({ password: z.string().min(12).max(128) }).strict(), event);
      return json(200, await service.saveCredentials(slot, input.password, actor, now));
    }
  }
  const purchaseMatch = path.match(/^\/v1\/website-purchases\/(cs_[A-Za-z0-9_]{1,240})$/);
  if (event.httpMethod === "GET" && purchaseMatch) {
    const result = await purchaseDetails(db, purchaseMatch[1]!);
    await recordAdminAudit({db, actor, action: 'purchase.view', targetType: 'website-order', targetId: purchaseMatch[1]!, summary: 'Viewed purchase delivery and email status', now});
    return json(200, result);
  }
  if (event.httpMethod === "GET" && path === "/v1/customers") {
    const parsed = directoryQuery.safeParse(event.queryStringParameters || {});
    if (!parsed.success) throw new HttpError(400, "Invalid account directory filters.");
    return json(200, await accountDirectory(db, firebaseAuth(), parsed.data, now));
  }
  if(event.httpMethod==='POST'&&path==='/v1/customers'){
    const input=body(createCustomerSchema,event);
    if(input.product==='mobile_polyglot_permanent'&&input.delivery!=='none')throw new HttpError(400,'Mobile-only access does not include a desktop key.');
    if(input.sendEmail&&(!process.env.ORDER_EMAIL_SMTP_PASSWORD||process.env.ORDER_EMAILS_ENABLED!=='true'))throw new HttpError(503,'Confirmation emails are not currently available.');
    if(input.endsAt&&Date.parse(input.endsAt)<=now.getTime())throw new HttpError(400,'Grant expiry must be a future date.');
    const {user,created}=await ensureAdminCustomer(firebaseAuth(),input.email);
    if(created)await recordAdminAudit({db,actor,action:'customer.create',targetType:'user',targetId:user.uid,summary:'Created an unverified customer account for manual access',metadata:{reason:input.reason},now});
    const platform=input.mobilePlatform&&input.product!=='multiplatform_adventurer'?{mobilePlatform:input.mobilePlatform}:{};
    const customer=await operations.createGrant({actor,uid:user.uid,product:input.product,...platform,reason:input.reason,...(input.endsAt?{endsAt:input.endsAt}:{}),requestId:input.requestId,now});
    const deliveryId=await queueAccessDelivery(new EntitlementStore(db),{requestId:input.requestId,uid:user.uid,email:input.email.trim().toLowerCase(),product:input.product,...platform,delivery:input.delivery??'none',sendEmail:input.sendEmail??false,locale:input.locale??'en',actorUid:actor.uid});
    return json(created?201:200,{customer,created,deliveryId,delivery:await accessDeliveryStatus(new EntitlementStore(db),deliveryId)});
  }
  const accessDeliveryMatch=path.match(/^\/v1\/customer-deliveries\/([0-9a-f-]{36})$/i);
  if(event.httpMethod==='GET'&&accessDeliveryMatch)return json(200,await accessDeliveryStatus(new EntitlementStore(db),accessDeliveryMatch[1]!));
  if (event.httpMethod === "GET" && path === "/v1/customers/search") {
    const query = event.queryStringParameters?.q;
    if (!query || query.length > 4096) throw new HttpError(400, "Enter an exact email, Firebase UID, Stripe ID, or provider transaction ID.");
    return json(200, await operations.findCustomer(query));
  }
  if (event.httpMethod === "GET" && path === "/v1/second-platform-requests") {
    return json(200, await operations.openSecondPlatformRequests());
  }
  const secondPlatformDecisionMatch = path.match(/^\/v1\/second-platform-requests\/([A-Za-z0-9_-]{1,128})\/(approve|decline)$/);
  if (event.httpMethod === "POST" && secondPlatformDecisionMatch?.[1] && secondPlatformDecisionMatch[2]) {
    const decision = secondPlatformDecisionMatch[2];
    const input = { actor, uid: secondPlatformDecisionMatch[1], ...body(reasonSchema, event), now };
    return json(200, decision === "approve"
      ? await operations.approveSecondPlatformRequest(input)
      : await operations.declineSecondPlatformRequest(input));
  }
  const customerMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})$/);
  if (event.httpMethod === "GET" && customerMatch?.[1]) return json(200, await operations.customerDetail(customerMatch[1]));
  const grantCustomerMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/grants$/);
  if (event.httpMethod === "POST" && grantCustomerMatch?.[1]) {
    const input = body(grantSchema, event);
    return json(201, await operations.createGrant({
      actor,
      uid: grantCustomerMatch[1],
      product: input.product,
      ...(input.mobilePlatform ? { mobilePlatform: input.mobilePlatform } : {}),
      reason: input.reason,
      ...(input.endsAt ? { endsAt: input.endsAt } : {}),
      now
    }));
  }
  const accessMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/access$/);
  if (event.httpMethod === "POST" && accessMatch?.[1]) {
    return json(200, await operations.updateUserAccess({ actor, uid: accessMatch[1], ...body(accessSchema, event), now }));
  }
  const repairEmailMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/repair-email$/);
  const reconcilePurchaseMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/reconcile-website-purchase$/);
  if (event.httpMethod === "POST" && reconcilePurchaseMatch?.[1]) {
    const input = body(z.object({ sessionId: z.string().regex(/^cs_live_[A-Za-z0-9_]+$/).max(255), reason }).strict(), event);
    return json(200, await operations.reconcileWebsitePurchase({ actor, uid: reconcilePurchaseMatch[1], ...input, now }));
  }
  if (event.httpMethod === "POST" && repairEmailMatch?.[1]) {
    return json(200, await operations.repairCustomerEmail({
      actor,
      uid: repairEmailMatch[1],
      ...body(repairEmailSchema, event),
      now
    }));
  }
  const sessionsMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/revoke-sessions$/);
  if (event.httpMethod === "POST" && sessionsMatch?.[1]) {
    await operations.revokeSessions({ actor, uid: sessionsMatch[1], ...body(reasonSchema, event), now });
    return json(200, { revoked: true });
  }
  const cancelDeletionMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/cancel-deletion$/);
  if (event.httpMethod === "POST" && cancelDeletionMatch?.[1]) {
    return json(200, await operations.cancelAccountDeletion({ actor, uid: cancelDeletionMatch[1], ...body(reasonSchema, event), now }));
  }
  const cloudProfileDownloadMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/cloud-save-profiles\/(default|[0-9a-f-]{36})\/download$/i);
  if (event.httpMethod === "POST" && cloudProfileDownloadMatch?.[1] && cloudProfileDownloadMatch[2]) {
    return json(200, await cloudSaves.createProfileDownload({
      actor,
      uid: cloudProfileDownloadMatch[1],
      profileId: cloudProfileDownloadMatch[2],
      ...body(reasonSchema, event),
      now
    }));
  }
  const cloudProfileRestoreMatch = path.match(/^\/v1\/customers\/([A-Za-z0-9_-]{1,128})\/cloud-save-profiles\/(default|[0-9a-f-]{36})\/revisions\/([0-9a-f-]{36})\/restore$/i);
  if (event.httpMethod === "POST" && cloudProfileRestoreMatch?.[1] && cloudProfileRestoreMatch[2] && cloudProfileRestoreMatch[3]) {
    return json(200, await cloudSaves.restoreProfileRevision({
      actor,
      uid: cloudProfileRestoreMatch[1],
      profileId: cloudProfileRestoreMatch[2],
      revision: cloudProfileRestoreMatch[3],
      ...body(restoreProfileSchema, event),
      now
    }));
  }
  if(event.httpMethod==='POST'&&path==='/v1/grants/retain-itch-polyglot'){
    const input=body(z.object({uid:z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),paymentId:z.string().regex(/^pi_[A-Za-z0-9]+$/),reason}).strict(),event);
    return json(200,await operations.retainItchPolyglot({actor,now,...input}));
  }
  const revokeGrantMatch = path.match(/^\/v1\/grants\/([A-Za-z0-9_-]{1,128})\/revoke$/);
  if (event.httpMethod === "POST" && revokeGrantMatch?.[1]) {
    return json(200, await operations.revokeAdminGrant({ actor, grantId: revokeGrantMatch[1], ...body(reasonSchema, event), now }));
  }
  if (event.httpMethod === "GET" && path === "/v1/catalog") return json(200, await billing.catalogStatus());
  if (event.httpMethod === "POST" && path === "/v1/catalog/provision-adventurer") {
    return json(200, await new WebsiteCatalogService(db).provisionAdventurer(actor, now));
  }
  if (event.httpMethod === "GET" && path === "/v1/diagnostics/stripe-catalog") {
    return json(200, await diagnostics.stripeCatalog(now));
  }
  if (event.httpMethod === "GET" && path === "/v1/diagnostics/google-play-catalog") {
    return json(200, await diagnostics.googlePlayCatalog(now));
  }
  if (event.httpMethod === "GET" && path === "/v1/diagnostics/firebase-authentication") {
    return json(200, await diagnostics.firebaseAuthentication(now));
  }
  if (event.httpMethod === "GET" && path === "/v1/diagnostics/apple-catalog") {
    return json(200, await diagnostics.appleCatalog(now));
  }
  if (event.httpMethod === "POST" && path === "/v1/catalog/price-preview") {
    return json(200, await billing.previewPriceChange({ actor, ...body(pricePreviewSchema, event), now }));
  }
  if (event.httpMethod === "POST" && path === "/v1/catalog/price-commit") {
    return json(200, await billing.commitPriceChange({ actor, ...body(commitSchema, event), now }));
  }
  if (event.httpMethod === "POST" && path === "/v1/refunds/preview") {
    const input = body(refundPreviewSchema, event);
    return json(200, await billing.previewRefund({
      actor,
      uid: input.uid,
      paymentIntentId: input.paymentIntentId,
      websitePayment: input.websitePayment === true,
      reason: input.reason,
      note: input.note,
      ...(input.amount ? { amount: input.amount } : {}),
      now
    }));
  }
  if (event.httpMethod === "POST" && path === "/v1/refunds/commit") {
    return json(200, await billing.commitRefund({ actor, ...body(commitSchema, event), now }));
  }
  if (event.httpMethod === "POST" && path === "/v1/imports/preview") {
    const input = body(importPreviewSchema, event);
    return json(200, await imports.preview({
      actor,
      // Zod has already stripped unknown properties. Preserve every validated
      // optional field, especially the platform required by Polyglot/Premium.
      rows: input.rows.map((row) => ({
        email: row.email,
        kind: row.kind,
        externalId: row.externalId,
        note: row.note,
        ...(row.mobilePlatform ? { mobilePlatform: row.mobilePlatform } : {}),
        ...(row.startsAt ? { startsAt: row.startsAt } : {}),
        ...(row.endsAt ? { endsAt: row.endsAt } : {})
      })),
      now
    }));
  }
  if (event.httpMethod === "POST" && path === "/v1/imports/commit") {
    const input = body(commitSchema.extend({ protocolVersion: z.number().optional() }), event);
    if (input.protocolVersion !== 2) throw new HttpError(409, "The importer has been updated. Reload the admin page and resume your saved import in Imports. Do not upload it again.");
    return json(200, await imports.commit({ actor, ...input, now }));
  }
  if (event.httpMethod === "GET" && path === "/v1/imports") return json(200, await imports.recent(actor));
  const importStatusMatch = path.match(/^\/v1\/imports\/([0-9a-f-]{36})$/i);
  if (event.httpMethod === "GET" && importStatusMatch?.[1]) return json(200, await imports.status(actor, importStatusMatch[1]));
    if (event.httpMethod === "GET" && path === "/v1/operations") return json(200, {...await operations.operations(),orderEmails:await orderEmailStatus(db)});
    if (event.httpMethod === "POST" && path === "/v1/order-emails/test") return json(200,await testOrderEmail(db,actor));
  const retryMatch = path.match(/^\/v1\/outbox\/([A-Za-z0-9_-]{1,128})\/retry$/);
  if (event.httpMethod === "POST" && retryMatch?.[1]) {
    await operations.retryOutbox({ actor, jobId: retryMatch[1], ...body(reasonSchema, event), now });
    return json(200, { queued: true });
  }
  const cleanupRetryMatch = path.match(/^\/v1\/cloud-save-cleanup\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/retry$/i);
  if (event.httpMethod === "POST" && cleanupRetryMatch?.[1]) {
    await operations.retryCloudSaveCleanup({ actor, jobId: cleanupRetryMatch[1], ...body(reasonSchema, event), now });
    return json(200, { queued: true });
  }
  const releaseMatch = path.match(/^\/v1\/provider-events\/([A-Za-z0-9_-]{1,128})\/release$/);
  if (event.httpMethod === "POST" && releaseMatch?.[1]) {
    await operations.releaseProviderEvent({ actor, eventId: releaseMatch[1], ...body(reasonSchema, event), now });
    return json(200, { released: true });
  }
  if (event.httpMethod === "GET" && path === "/v1/inventory") return json(200, await keyInventoryDiagnostic.inventory(now));
  if (event.httpMethod === "GET" && path === "/v1/inventory/source-comparison") {
    return json(200, await keyInventoryDiagnostic.compare(await operations.inventorySummary(), now));
  }
  if (event.httpMethod === "GET" && path === "/v1/audit") {
    const limit = Number(event.queryStringParameters?.limit ?? 100);
    return json(200, await operations.audit(Number.isFinite(limit) ? limit : 100));
  }
  return json(404, { error: "Not found" });
}

export const lambdaHandler: LambdaHandler = async (event) => {
  try { return secured(event, await dispatch(event)); }
  catch (error) { return secured(event, errorResponse(error)); }
};

export default withLambda(lambdaHandler);
