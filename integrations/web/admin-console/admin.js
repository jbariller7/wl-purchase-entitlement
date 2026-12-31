import { deliveryValueHtml, handleDeliveryCopy } from "../delivery-value.js";
import {renderSteamAttribution,bindSteamAttribution} from './steam-attribution.js';
import {bindManualAccess} from './manual-access.js';
import {renderCustomerSupport, bindCustomerSupport} from './customer-support.js';
import websiteDefaultPrices from '../../../catalog/website-prices.json';
import {hasDirectoryFilters, searchCustomers} from './directory-search.js';
import {currencyFractionDigits} from '../../../src/domain/regional-pricing.ts';
import { runImportBatches } from "./import-runner.js";
import {renderVip,bindVip} from './beyond-vip.js';
import {renderContacts,bindContacts} from './contacts.js';
import { initializeApp } from "firebase/app";
import { renderDiscountLinks, bindDiscountLinks, demoDiscountLinks } from "./discount-links.js";
import {renderExperiments,bindExperiments,demoExperiments} from './experiments.js';
import { getToken as getAppCheckToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import {
  getAuth, getRedirectResult, GoogleAuthProvider, OAuthProvider, onAuthStateChanged,
  signInWithPopup, signInWithRedirect, signOut
} from "firebase/auth";
import "./admin.css";

const appNode = document.querySelector("#app");
document.addEventListener("click", handleDeliveryCopy);
const previewHosts = new Set(["localhost", "127.0.0.1", "wl-purchase-entitlement.netlify.app", "wonderlang.app"]);
let demo = previewHosts.has(location.hostname) && new URLSearchParams(location.search).get("demo") === "1";
const demoProfile = new URLSearchParams(location.search).get("profile");
const state = { auth: null, appCheck: null, user: demo ? { email: "owner@wonderlang.net" } : null, config: { environment: demo ? "test" : "unknown", checkoutEnabled: false }, view: "overview", customer: null, secondPlatformRequests: [], stripeDiagnostic: null, googlePlayDiagnostic: null, firebaseAuthDiagnostic: null, appleCatalogDiagnostic: null, keyInventoryComparison: null, previews: {}, notice: null };
let viewLoadRevision = 0;

const demoOverview = {
  metrics: { activeSubscriptions: 184, permanentCustomers: 271, premiumCustomers: 56, lifetimeCustomers: 327, graceSubscriptions: 6, pendingSecondPlatformRequests: 1, failedOperations: 3, cloudStorageBytes: 18427904, cloudStorageDailyChangeBytes: 524288 },
  alerts: [
    { view: "operations", tone: "danger", title: "2 delivery jobs need attention", detail: "Retries are paused in this test deployment", action: "Open operations" },
    { view: "customers", tone: "neutral", title: "1 Premium second-platform request awaiting review", detail: "Approve or decline it with an audit reason", action: "Review request" },
    { view: "inventory", tone: "warning", title: "Japanese Steam inventory is low", detail: "8 keys available · threshold 10", action: "Review inventory" },
    { view: "customers", tone: "neutral", title: "6 subscriptions are in payment grace", detail: "Access remains available for up to seven days", action: "View customers" }
  ],
  activity: [
    { time: new Date().toISOString(), customer: "amina@example.com", event: "mobile_full_monthly", amount: null, state: "active" },
    { time: new Date(Date.now() - 900000).toISOString(), customer: "theo@example.com", event: "premium_lifetime_pass", amount: null, state: "active" }
  ]
};
const demoSecondPlatformRequest = {
  uid: "demo_8a2f43",
  email: "amina@example.com",
  state: "pending",
  sourcePlatform: "android",
  requestedPlatform: "ios",
  revision: 1,
  submittedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  updatedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  approvalLeaseUntil: null,
  decisionAt: null
};
const demoCustomer = {
  user: { uid: "demo_8a2f43", email: "amina@example.com", emailVerified: true, disabled: demoProfile === "deletion", providers: ["google.com", "apple.com"], createdAt: "2026-02-14T10:00:00Z", lastSignInAt: new Date().toISOString() },
  entitlements: { accessKind: "premium_lifetime", cloudSave: true, mobilePlatforms: ["android", "ios"], permanentMobilePlatforms: ["android"], pcMacAccess: true, futureContent: true, premiumLifetime: true, secondMobilePlatformEligible: true, subscriptionState: "active", subscriptionEndsAt: "2026-09-23T00:00:00Z", sourceGrantIds: ["grant_demo", "grant_demo_premium"] },
  effectiveProducts: ["mobile_full_monthly", "premium_lifetime_pass"],
  subscription: { provider: "stripe", phase: "active", providerStatus: "active", startsAt: "2026-08-01T00:00:00Z", renewsAt: "2026-09-23T00:00:00Z", endsAt: null, graceEndsAt: null, trialEndsAt: null, cancelAtPeriodEnd: false },
  grants: [{ id: "grant_demo", provider: "stripe", providerCustomerId: "cus_demo", providerTransactionId: "sub_demo", providerSubscriptionId: "sub_demo", product: "mobile_full_monthly", state: "active", startsAt: "2026-08-01T00:00:00Z" }, { id: "grant_demo_premium", provider: "stripe", providerCustomerId: "cus_demo", providerTransactionId: "pi_demo_premium", product: "premium_lifetime_pass", state: "active", startsAt: "2026-08-20T00:00:00Z", metadata: { primaryMobilePlatform: "android" } }],
  providerIdentities: [{ provider: "stripe", product: "mobile_full_monthly", customerId: "cus_demo", transactionId: "sub_demo", subscriptionId: "sub_demo", state: "active" }],
  legacyDiscount: null, stripeCustomerId: "cus_demo", cloudSaveProfiles: [{
    profileId: "default", name: "Default", currentRevision: "7dcb303f-18d2-4b98-b665-058c332271df", byteLength: 88642,
    sha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789", createdAt: "2026-08-26T10:00:00.000Z", updatedAt: new Date().toISOString(), retainedRevisionCount: 3,
    revisions: [
      { revision: "7dcb303f-18d2-4b98-b665-058c332271df", updatedAt: new Date().toISOString(), current: true },
      { revision: "8ecb303f-18d2-4b98-b665-058c332271df", updatedAt: new Date(Date.now() - 86_400_000).toISOString(), current: false },
      { revision: "9fcb303f-18d2-4b98-b665-058c332271df", updatedAt: new Date(Date.now() - 172_800_000).toISOString(), current: false }
    ]
  }],
  payments: [{ id: "pi_demo", amount: 699, amountReceived: 699, amountRefunded: 0, refundableAmount: 699, currency: "USD", status: "succeeded", createdAt: new Date().toISOString(), refunds: [] }],
  deletionRequest: demoProfile === "deletion" ? {
    state: "scheduled",
    requestedAt: new Date().toISOString(),
    deleteAfter: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  } : null,
  secondMobilePlatformRequest: demoSecondPlatformRequest
};

const demoUnclaimedPurchase = {
  sessionId: "cs_live_demo_unclaimed", product: "Premium Lifetime Pass", purchasedAt: "2026-11-17T23:35:00.000Z",
};
if (demo && demoProfile === "purchase-claim") {
  Object.assign(demoCustomer.user, { email: "buyer@example.com", emailVerified: false, providers: ["password"] });
  Object.assign(demoCustomer, {
    grants: [], providerIdentities: [], payments: [], cloudSaveProfiles: [], subscription: null, secondMobilePlatformRequest: null,
    unclaimedWebsitePurchases: [demoUnclaimedPurchase],
  });
  syncDemoCustomerEntitlements();
}

function syncDemoCustomerEntitlements() {
  const active = demoCustomer.grants.filter((grant) => grant.state === "active" || grant.state === "grace");
  const permanentMobilePlatforms = new Set();
  const mobilePlatforms = new Set();
  let premiumLifetime = false;
  let multiplatformAdventurer = false;
  let permanent = false;
  let subscription = false;
  let subscriptionInGrace = false;

  for (const grant of active) {
    const platform = grant.metadata?.mobilePlatform ?? grant.metadata?.primaryMobilePlatform ??
      (grant.provider === "google_play" ? "android" : grant.provider === "apple" ? "ios" : null);
    if (grant.product === "premium_lifetime_pass" || grant.product === "mobile_full_lifetime") {
      premiumLifetime = true;
      if (platform) permanentMobilePlatforms.add(platform);
    } else if (grant.product === "multiplatform_adventurer") {
      multiplatformAdventurer = true;
      permanent = true;
      permanentMobilePlatforms.add("android");
      permanentMobilePlatforms.add("ios");
    } else if (grant.product === "mobile_polyglot_permanent" || grant.product === "legacy_mobile_full") {
      permanent = true;
      if (platform) permanentMobilePlatforms.add(platform);
    } else if (grant.product === "mobile_full_monthly") {
      subscription = true;
      subscriptionInGrace ||= grant.state === "grace";
    }
  }

  permanentMobilePlatforms.forEach((platform) => mobilePlatforms.add(platform));
  if (subscription) {
    mobilePlatforms.add("android");
    mobilePlatforms.add("ios");
  }
  demoCustomer.effectiveProducts = [...new Set(active.map((grant) => grant.product))];
  demoCustomer.entitlements = {
    ...demoCustomer.entitlements,
    accessKind: premiumLifetime ? "premium_lifetime" : permanent ? "permanent" : subscription ? "subscription" : "none",
    cloudSave: premiumLifetime || multiplatformAdventurer,
    mobilePlatforms: [...mobilePlatforms].sort(),
    permanentMobilePlatforms: [...permanentMobilePlatforms].sort(),
    pcMacAccess: premiumLifetime || multiplatformAdventurer,
    futureContent: premiumLifetime,
    premiumLifetime,
    ...(multiplatformAdventurer ? {multiplatformAdventurer} : {}),
    secondMobilePlatformEligible: premiumLifetime,
    subscriptionState: subscription ? (subscriptionInGrace ? "grace" : "active") : "inactive",
    sourceGrantIds: active.map((grant) => grant.id)
  };
}
const demoCatalog = {
  revision: 3,
  monthly: { stripePriceId: "price_test_monthly", unitAmount: 699, currency: "USD", recurring: true },
  polyglot: { stripePriceId: "price_test_polyglot", unitAmount: 3199, currency: "USD", recurring: false },
  premium: { stripePriceId: "price_test_premium", unitAmount: 5999, currency: "USD", recurring: false },
  monthlyPriceHistory: [], polyglotPriceHistory: [], premiumPriceHistory: [],
  regionalPrices: {
    monthly: { USD: "6.99", EUR: "6.49", GBP: "5.99", JPY: "787" },
    polyglot: { USD: "31.99", EUR: "30.99", GBP: "26.80", JPY: "3600" },
    premium: { USD: "59.99", EUR: "59.99", GBP: "50.25", JPY: "6750" }
  },
  notes: { priceChangesAffect: "new_checkouts_only", existingSubscriptions: "keep_their_existing_stripe_price", oldPrices: "retained_for_existing_subscriptions_and_webhook_history" }
};
const demoOperations = {
  providerEvents: [{ id: "evt_demo_failed", provider: "stripe", eventType: "invoice.payment_failed", status: "failed", receivedAt: new Date().toISOString(), lastError: "Demo delivery failure" }],
  outbox: [{ id: "job_demo_failed", kind: "meta_conversion", state: "failed", attemptCount: 6, createdAt: new Date().toISOString(), lastError: "Demo token rejected" }],
  reconciliationRuns: [{ id: "reconcile_demo", state: "complete", startedAt: new Date().toISOString(), attempted: 24, succeeded: 24, failed: 0, providerAccess: "read_only" }],
  providerTokenVault: { encryptedTokens: 12, keys: [{ keyId: "staging-2026-08", tokens: 12 }] },
  deviceSignIn: { pending: 2, approved: 1, issuing: 0, consumed: 18, expired: 3 },
  cloudStorage: { capturedAt: new Date().toISOString(), revisionObjects: 384, revisionBytes: 17825792, stagingObjects: 4, stagingBytes: 602112, staleStagingObjects: 1, staleStagingBytes: 150528, totalObjects: 388, totalBytes: 18427904, dailyChangeBytes: 524288, growthAlert: false, staleUploadAlert: true },
  cloudStorageMonitor: { state: "succeeded", lastSucceededAt: new Date().toISOString(), lastError: null },
  cloudSaveCleanup: {
    pending: 2,
    processing: 0,
    failed: 1,
    monitor: { state: "succeeded", lastRunAt: new Date().toISOString(), scanned: 3, deleted: 1, failed: 1, skipped: 1, lastError: null },
    failures: [{ id: "4acb303f-18d2-4b98-b665-058c332271df", state: "failed", attemptCount: 10, createdAt: new Date(Date.now() - 86_400_000).toISOString(), lastAttemptAt: new Date().toISOString(), lastError: "Cloud Storage revision deletion failed." }]
  }
};
const demoInventory = { source: "google_sheets", state: "ready", checkedAt: new Date().toISOString(), totals: { available: 77, assigned: 483, total: 560 }, issues: [], summary: [{ sheetTab: "Steam English", available: 42, assigned: 318, lowStockThreshold: 15, lowStock: false }, { sheetTab: "Steam Japanese", available: 8, assigned: 94, lowStockThreshold: 10, lowStock: true }, { sheetTab: "Itch English", available: 27, assigned: 71, lowStockThreshold: 20, lowStock: false }], recentFulfillments: [] };
const demoInventoryComparison = {
  checkedAt: new Date().toISOString(), readOnly: true, state: "in_sync", passed: true, readyForInitialImport: false,
  sheet: { available: 77, assigned: 483, total: 560, duplicateRows: 0 },
  firestore: { available: 77, assigned: 483, total: 560 }, issues: [],
  tabs: demoInventory.summary.map((row) => ({
    sheetTab: row.sheetTab,
    sheet: { available: row.available, assigned: row.assigned, total: row.available + row.assigned, duplicateRows: 0 },
    firestore: { available: row.available, assigned: row.assigned, total: row.available + row.assigned },
    delta: { available: 0, assigned: 0, total: 0 }, matches: true
  }))
};
for(const [index,kind] of ['single','polyglot','premium'].entries()){
 demoCatalog.regionalPrices[kind]=Object.fromEntries(Object.entries(websiteDefaultPrices).map(([code,values])=>[code,values[index]]));
 demoCatalog[kind]={stripePriceId:'price_demo_'+kind,unitAmount:Number(websiteDefaultPrices.USD[index])*100,currency:'USD',recurring:false};
}
const demoAudit = { entries: [{ id: "audit_demo", actorEmail: "owner@wonderlang.net", action: "catalog.price.change", targetType: "catalog", targetId: "monthly", summary: "Changed monthly price for new checkouts", createdAt: new Date().toISOString() }] };
const ZERO_DECIMAL_CURRENCIES = new Set(["CLP", "JPY", "KRW", "VND"]);

function minorAmount(currency, majorAmount) {
  const normalizedCurrency = String(currency || "").trim().toUpperCase();
  const value = Number(majorAmount);
  return Math.round(value * 10 ** currencyFractionDigits(normalizedCurrency));
}

function majorAmount(currency, unitAmount) {
  const normalizedCurrency = String(currency || "").trim().toUpperCase();
  const digits = currencyFractionDigits(normalizedCurrency);
  return (Number(unitAmount) / 10 ** digits).toFixed(digits);
}

function beyondOrders({orders}){
 const waiting=orders.filter(o=>o.status==='awaiting_release');
 const columns=['status','email','edition','platform','mobile','locale','paidAt','amount','paymentId'];
 const values=o=>[o.status,o.email,o.edition==='multi'?'Multiplatform Adventure':'Single Platform',
  ({steam:'PC/Mac Steam',itch:'PC/Mac itch.io',ios:'iOS',android:'Android'})[o.platform],
  o.mobile.join(' + '),o.locale,o.paidAt,new Intl.NumberFormat('en',{style:'currency',currency:o.currency,currencyDisplay:'code'}).format(o.amount/10**new Intl.NumberFormat('en',{style:'currency',currency:o.currency}).resolvedOptions().maximumFractionDigits),o.paymentId];
 const rows=orders.map(o=>'<tr>'+values(o).map(v=>'<td>'+escapeHtml(String(v))+'</td>').join('')+'</tr>').join('');
 return {html:`<section class="panel"><h2>WonderLang Beyond preorders</h2>
  <p>${waiting.length} awaiting release · ${orders.length} total. Refunds and disputes are excluded from the delivery file. Process cancellations in Stripe.</p>
  <button class="button primary" id="bp-download" ${waiting.length?'':'disabled'}>Download release list (CSV)</button>
  <div style="overflow:auto"><table><thead><tr><th>Status</th><th>Email</th><th>Edition</th><th>Platform</th><th>Mobile</th><th>Language</th><th>Recorded (UTC)</th><th>Paid</th><th>Stripe payment</th></tr></thead><tbody>${rows}</tbody></table></div></section>`,
  download(){
   const quote=v=>'"'+String(v).replace(/^[=+@-]/,"'function stripeHistory").replaceAll('"','""')+'"';
   const csv=[columns,...waiting.map(values)].map(row=>row.map(quote).join(',')).join('\r\n');
   const a=document.createElement('a');a.download='wonderlang-beyond-release.csv';
   a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }};
}

function stripeHistory(data){
 const labels={app_A:'.app A',app_B:'.app B',net:'.net',demo:'Demo',unknown:'Unassigned'};
 const esc=escapeHtml;
 const cards=Object.entries(labels).map(([key,title])=>`<button class="button" data-channel="${key}" aria-pressed="false">${title} · ${data.counts[key]}</button>`).join('');
 const types={link:'Discount link',sale:'Website sale',other:'Other Stripe discount',none:'No discount',unknown:'Unknown'};
 const choices=Object.entries(types).map(([k,label])=>`<option value="${k}">${label} · ${data.rows.filter(r=>(r.discount?.kind??'unknown')===k).length}</option>`).join('');
 const rows=data.rows.map(r=>{
  const currency=r.currency.toUpperCase();
  const money=currency&&r.amount!=null?new Intl.NumberFormat('en',{style:'currency',currency,currencyDisplay:'code'}).format(r.amount/10**new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits):'—';
  const d=r.discount??{kind:'unknown'};
  const discount=[types[d.kind],d.name,d.percent?d.percent+'% off':''].filter(Boolean).join(' · ');
  return `<tr data-discount="${esc(d.kind)}" data-origin="${esc(r.source)}"><td>${new Date(r.time).toISOString().slice(0,19).replace('T',' ')}</td><td>${labels[r.source]}</td><td>${esc(r.product)}</td><td>${esc(money)}</td><td>${esc(discount)}</td><td>…${esc(r.reference)}</td></tr>`;
 }).join('');
 return `<section class="panel" id="stripe-history"><h2>Paid storefront orders</h2>
 <p>Gross payments before refunds. Includes paid subscription invoices. Excludes free trials and Kickstarter upgrades. Unknown means the discount could not be verified. Older orders without a reliable source are unassigned.</p>
 <label>Discount <select id="stripe-discount"><option value="">All discounts and regular prices</option>${choices}</select></label>
 <span id="stripe-count" role="status">${data.rows.length} payments</span>
 <label>Month (UTC) <input type="month" id="stripe-month" value="${esc(data.month)}"></label>
 <div style="display:flex;flex-wrap:wrap;gap:8px;margin:18px 0"><button class="button primary" aria-pressed="true" data-channel="">All · ${data.rows.length}</button>${cards}</div>
 <div style="overflow:auto"><table><thead><tr><th>Paid (UTC)</th><th>Storefront</th><th>Edition</th><th>Amount</th><th>Discount</th><th>Reference</th></tr></thead><tbody>${rows}</tbody></table></div>
 <p id="no-sales" ${rows?'hidden':''}>No payments for this selection.</p></section>`;
}
let stripeMonth='';
const views = { preorders:"Beyond preorders", stripe:"Stripe sales", steam: "Steam attribution", overview: "Overview", customers: "Customers", contacts: "Contacts", vip: "Beyond VIP", discounts: "Discount links", sales: "Website sales", experiments: "Website A/B tests", billing: "Billing & prices", imports: "Imports", operations: "Operations", inventory: "Key inventory", audit: "Audit history", settings: "Settings" };
const endpoints = {
  steam: "/.netlify/functions/steam-attribution-admin",
  stripe: "/admin-api/v1/stripe-sales",
  experiments: "/admin-api/v1/experiments",
  contacts: "/admin-api/v1/contacts",
  preorders: "/admin-api/v1/beyond-preorders",
  vip: "/admin-api/v1/beyond-vip",
  discounts: "/admin-api/v1/discount-links",
  sales: "/admin-api/v1/discount-links",
  overview: "/admin-api/v1/overview", billing: "/admin-api/v1/catalog", operations: "/admin-api/v1/operations",
  inventory: "/admin-api/v1/inventory", audit: "/admin-api/v1/audit", settings: "/admin-api/v1/session",
  secondPlatformRequests: "/admin-api/v1/second-platform-requests"
};

function escapeHtml(value) { return String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]); }
function initials(email = "WL") { return email.split("@")[0].split(/[._-]/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "WL"; }
function formatMoney(amount, currency = "USD") {
  const normalizedCurrency = String(currency || "USD").toUpperCase();
  const divisor = ZERO_DECIMAL_CURRENCIES.has(normalizedCurrency) ? 1 : 100;
  return new Intl.NumberFormat(undefined, { style: "currency", currency: normalizedCurrency }).format(Number(amount || 0) / divisor);
}
function formatDate(value) { if (!value) return "—"; const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toLocaleString() : String(value); }
function formatBytes(value) { if (value === null || value === undefined || !Number.isFinite(Number(value))) return "Not sampled"; const bytes = Number(value); const sign = bytes < 0 ? "−" : ""; const absolute = Math.abs(bytes); const units = ["B", "KB", "MB", "GB", "TB"]; let index = 0; let scaled = absolute; while (scaled >= 1024 && index < units.length - 1) { scaled /= 1024; index += 1; } return `${sign}${scaled.toFixed(index === 0 ? 0 : scaled >= 10 ? 1 : 2)} ${units[index]}`; }
const TRUSTED_HTML_CELL = Symbol("trusted-html-cell");
function jsonCell(value) { return typeof value === "string" ? value : JSON.stringify(value ?? ""); }
function htmlCell(value) { return { [TRUSTED_HTML_CELL]: String(value) }; }
function navItem(id, number) { return `<button type="button" data-view="${id}" class="nav-item${state.view === id ? " selected" : ""}"><span>${number}</span>${views[id]}</button>`; }
function pageIntro(kicker, title, copy, actions = "") { return `<section class="page-intro"><div><p class="section-kicker">${kicker}</p><h2>${title}</h2><p>${copy}</p></div><div class="hero-actions">${actions}</div></section>`; }
function empty(message) { return `<div class="empty-state">${escapeHtml(message)}</div>`; }

const directory = { filters: { source: "registered", access: "all", cloud: "all", platform: "all", status: "all", q: "" }, cursor: null, result: null, history: [], resultPage: 0 };
function directorySelect(name, label, values) {
  return `<label>${label}<select name="${name}">${values.map(([value, text]) => `<option value="${value}" ${directory.filters[name] === value ? "selected" : ""}>${text}</option>`).join("")}</select></label>`;
}
const accessLabels = { premium_lifetime: "Premium Lifetime", permanent: "Permanent", subscription: "Monthly", legacy: "Legacy", desktop: "PC / Mac game", none: "No active access" };
const accessLabel = (kind, entitlements) => kind !== "premium_lifetime" && entitlements?.multiplatformAdventurer
  ? "WonderLang — Polyglot (Multiplatform)" : accessLabels[kind] || accessLabels.none;

function directoryAccess(row) {
  const active = accessLabel(row.entitlements.accessKind, row.entitlements);
  if (!row.unclaimedPurchaseCount) return active;
  const pending = row.unclaimedPurchaseCount === 1 ? "Purchase awaiting claim" : `${row.unclaimedPurchaseCount} purchases awaiting claim`;
  if (row.entitlements.accessKind === "none") return pending;
  return htmlCell(`${escapeHtml(active)}<br><small>${escapeHtml(pending)}</small>`);
}

function renderDirectory() {
  const result = directory.result || { rows: [], scanned: 0 };
  const visibleRows = result.completeSearch ? result.rows.slice(directory.resultPage * 100, (directory.resultPage + 1) * 100) : result.rows;
  const pending = directory.filters.source === "pending";
  const purchases = directory.filters.source === "purchases";
  const deletions = directory.filters.source === "deletions";
  return `<section id="customer-directory" class="panel form-panel customer-directory"><header><div><p class="section-kicker">ACCOUNT DIRECTORY</p><h3>${deletions ? "Scheduled deletions" : purchases ? "Website purchasers" : pending ? "Pending grants" : "Accounts and website purchases"}</h3></div><button type="button" class="button secondary" data-deletion-list>${deletions ? "All accounts" : "Scheduled deletions"}</button></header>
  <form id="directory-filters" class="stack-form"><label>Search part of an email, name or UID<input name="q" type="search" value="${escapeHtml(directory.filters.q)}" placeholder="e.g. gmail, Alice, or part of an account ID"></label>
  <div class="customer-filter-grid">
  ${directorySelect("source", "List", [["registered", "Accounts + buyer search"], ["deletions", "Scheduled deletions"], ["pending", "Pending first sign-in"], ["purchases", "Website purchases (all buyers)"]])}
  ${directorySelect("access", "Access", [["all", "All access types"], ["adventurer", "WonderLang — Polyglot (Multiplatform)"], ...Object.entries(accessLabels)])}
  ${directorySelect("cloud", "Cloud saves", [["all", "All"], ["yes", "Included"], ["no", "Not included"]])}
  ${directorySelect("platform", "Platform", [["all", "All"], ["android", "Android"], ["ios", "iOS"], ["desktop", "PC / Mac"]])}
  ${directorySelect("status", "Account status", [["all", "All"], ["enabled", "Enabled"], ["disabled", "Disabled"]])}
  </div><button class="button primary">Apply filters / Refresh</button></form>
  <p class="panel-copy">${deletions ? "Open a request to check its deadline. Confirm the account owner asked for recovery before canceling deletion." : purchases ? "Every recorded website checkout, including buyers who have not signed in. Unclaimed rows show the purchased product, not active account access; payment eligibility is verified with Stripe when claimed. A buyer with multiple orders appears once per order." : pending ? "These imported grants are waiting for the exact verified email to sign in. Access shown is what the pending grant provides; it is not an active account or a sent invitation." : "Search by email to see matching accounts and website orders, even before first sign-in. Choose All account statuses to include buyers without accounts."}</p>
  ${table(purchases ? ["Email", "Purchased product", "Action", "Status"] : ["Email", "Name", "Access", "Platforms", "Cloud saves", "Status", "Last sign-in / order", "Action"], visibleRows.map(row => !purchases && row.purchase ? [
    row.email, "Website order", row.purchase.productLabel || row.purchase.offer,
    row.purchase.delivery==="steam"?"Steam":row.purchase.delivery==="direct"?"Direct download":"Mobile",
    "—", row.purchase.claimed?"Claimed":"Unclaimed purchase",
    formatDate(row.purchase.orderedAt),htmlCell(`<button type="button" class="text-button" data-purchase-open="${escapeHtml(row.purchase.sessionId)}">View purchase</button>`)
  ] : purchases ? [row.email || "Email unavailable", (row.purchase?.productLabel || row.purchase?.offer || "Unknown product") + (row.purchase?.delivery === "steam" ? " - Steam" : row.purchase?.delivery === "direct" ? " - Direct download" : ""), htmlCell(`<button class="text-button" data-purchase-open="${escapeHtml(row.purchase.sessionId)}">View purchase</button>`), row.purchase?.claimed ? "Claimed" : "Unclaimed purchase"] : [row.email || "Email unavailable", row.name || "—", directoryAccess(row), [...row.entitlements.mobilePlatforms, ...(row.entitlements.pcMacAccess ? ["PC / Mac"] : [])].join(", ") || "—", row.entitlements.cloudSave ? "Included" : "No", pending ? "Pending sign-in" : row.deletionScheduled ? "Deletion scheduled · " + formatDate(row.deleteAfter) : row.disabled ? "Disabled" : row.unclaimedPurchaseCount && !row.emailVerified ? "Email verification needed" : "Enabled", formatDate(row.lastSignInAt), row.uid ? htmlCell(`<button class="text-button" data-directory-open="${escapeHtml(row.uid)}">${row.deletionScheduled ? "Review recovery" : "Open account"}</button>`) :
    pending && row.hasPendingLifetimePass && row.email
      ? htmlCell(`<button class="text-button" data-revoke-pending-lifetime="${escapeHtml(row.email)}">Revoke Lifetime Pass</button>`)
      : "Awaiting sign-in"]))}
  <p class="panel-copy">${result.completeSearch ? `${result.rows.length} matches across all ${result.scanned} records in this list. Showing ${visibleRows.length ? directory.resultPage * 100 + 1 : 0}–${Math.min((directory.resultPage + 1) * 100, result.rows.length)}.` : `${result.rows.length} accounts in this page. Use search or filters to search the entire list.`}</p>
  <div class="card-actions"><button class="button secondary" data-directory-prev ${(result.completeSearch ? directory.resultPage > 0 : directory.history.length) ? "" : "disabled"}>Previous page</button><button class="button secondary" data-directory-next ${(result.completeSearch ? (directory.resultPage + 1) * 100 < result.rows.length : result.nextCursor) ? "" : "disabled"}>Next page</button></div></section>`;
}
function shell(content) {
  const environment = demo ? "Simulated demo" : "Account administration";
  const demoBanner = demo ? `<aside class="demo-banner" role="note"><div><strong>SIMULATED DEMO — NOT LIVE DATA</strong><span>Every customer, payment, key count and operation on this page is fictional. Demo actions never call Firebase, Stripe, Google Play, Apple, Sheets or MailerLite.</span></div><a href="/admin/">Exit demo</a></aside>` : "";
  return `<div class="ops-shell"><aside class="side-nav">
    <div class="brand"><span class="brand-mark">W</span><span><strong>WonderLang</strong><small>Operations</small></span></div>
    <nav aria-label="Operations sections">${Object.keys(views).map((id, index) => navItem(id, String(index + 1).padStart(2, "0"))).join("")}</nav>
    <div class="side-foot"><span class="health-dot"></span><span><strong>${demo ? "Simulated data" : "Admin access"}</strong><small>Server-enforced controls</small></span></div>
  </aside><main class="workspace"><header class="topbar"><button class="mobile-menu" type="button" aria-label="Open navigation">Menu</button>
    <div><p class="eyebrow">CONTROL CENTRE</p><h1>${escapeHtml(views[state.view])}</h1></div>
    <div class="top-actions"><span class="environment"><i></i>${escapeHtml(environment)}</span><button class="user-menu" type="button" data-action="sign-out"><span>${initials(state.user?.email)}</span>${escapeHtml(state.user?.email)}</button></div>
  </header><div class="page-content">${demoBanner}${content}</div></main></div><div id="toast" class="toast" role="status" aria-live="polite"></div>`;
}

function metric(label, value, note, tone) { const display = typeof value === "number" ? value.toLocaleString() : escapeHtml(value); return `<article class="metric-card ${tone}"><p>${label}</p><strong>${display}</strong><span>${note}</span></article>`; }
function renderOverview(data) {
  const m = data.metrics || {};
  return `${pageIntro("TODAY AT A GLANCE", "Your business, in one view.", "Purchases, access, delivery health and anything that needs intervention.", '<button class="button secondary" data-view="customers">Find a customer</button><button class="button primary" data-view="imports">Import customers</button>')}
  <section class="metric-grid">${metric("Active monthly", m.activeSubscriptions, "Full mobile game", "accent")}${metric("Polyglot permanent", m.permanentCustomers, "One mobile platform", "dark")}${metric("Premium Lifetime", m.premiumCustomers, "PC/Mac, cloud and future content", "dark")}${metric("Payment grace", m.graceSubscriptions, "Seven-day access window", "warning")}${metric("Cloud storage", formatBytes(m.cloudStorageBytes), `${formatBytes(m.cloudStorageDailyChangeBytes)} since prior snapshot`, "dark")}${metric("Needs attention", m.failedOperations, "Manual review queue", "danger")}</section>
  <section class="panel"><header><h3>Store reviewer accounts</h3><button class="button secondary" data-view="overview">Refresh login counts</button></header>
  <p class="panel-copy">Successful sign-in sessions observed by the account API. Refreshes and token renewals do not add logins. Browser sign-in and native email-link sign-in count separately; desktop handoffs do not. Counts are an activity indicator, not a count of people.</p>
  ${table(["Store", "Account", "Status", "Total logins", "Last 24 hours", "Last 7 days", "Last login", "Action"], (data.reviewers || []).map(r => [r.slot === "apple" ? "Apple" : "Google Play", r.email || "Not created", r.exists ? (r.disabled ? "Disabled" : "Enabled") : "Not created", r.totalLogins ?? "—", r.last24Hours ?? "—", r.last7Days ?? "—", formatDate(r.lastLoginAt), htmlCell(r.exists ? `<button class="text-button" data-directory-open="${escapeHtml(r.uid)}">Manage account</button><button class="text-button" data-reviewer-credentials="${escapeHtml(r.slot)}">${r.credentialsSaved ? "Show credentials" : "Save existing password"}</button>` : `<button class="button secondary" data-create-reviewer="${escapeHtml(r.slot)}">Create review account</button>`)]))}
  <p class="panel-copy">Accounts receive Premium Lifetime and no admin permissions. Manage account lets you disable access and revoke sessions. Passwords are stored encrypted and can be revealed here by administrators. Credential views are recorded in the audit history.</p>
  <div id="reviewer-credentials" role="status"></div></section>
  <section class="dashboard-grid"><article class="panel attention-panel"><header><div><p class="section-kicker">ATTENTION QUEUE</p><h3>What needs you</h3></div><button class="text-button" data-view="operations">See all</button></header><div class="alert-list">${(data.alerts || []).length ? data.alerts.map((a) => { const view = ["operations", "inventory", "customers"].includes(a.view) ? a.view : "operations"; return `<button class="alert-row" data-view="${view}"><span class="alert-icon ${escapeHtml(a.tone)}"></span><span><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.detail)}</small></span><b>${escapeHtml(a.action)} →</b></button>`; }).join("") : empty("Nothing needs attention.")}</div></article>
  <article class="panel quick-panel"><header><div><p class="section-kicker">SAFE SHORTCUTS</p><h3>Quick actions</h3></div></header><div class="quick-grid">${[["Customer lookup", "Search access, purchases and saves", "customers"], ["Change a price", "New checkouts only", "billing"], ["Issue a refund", "Find the customer, then preview the payment refund", "customers"], ["Import purchases", "Dry-run before applying", "imports"]].map(([t,d,v]) => `<button class="quick-action" data-view="${v}"><span>↗</span><strong>${t}</strong><small>${d}</small></button>`).join("")}</div></article></section>
  <section class="panel activity-panel"><header><div><p class="section-kicker">LIVE LEDGER</p><h3>Recent entitlement activity</h3></div></header>${table(["When", "Customer", "Event", "Value", "Status"], (data.activity || []).map((r) => [formatDate(r.time), r.customer, r.event, r.amount ? formatMoney(r.amount, r.currency) : "—", htmlCell(`<span class="state-pill">${escapeHtml(r.state)}</span>`)]))}</section>`;
}

function deletionNotice(request) {
  if (request?.state === "canceled") {
    return `<p class="panel-copy">Account deletion canceled ${escapeHtml(formatDate(request.canceledAt))}.</p>`;
  }
  if (request?.state !== "scheduled") return "";
  const available = Date.parse(request.deleteAfter) > Date.now();
  return `<section class="alert warning"><div><strong>Account deletion scheduled</strong>
    <span>Requested ${escapeHtml(formatDate(request.requestedAt))}. Recovery deadline ${escapeHtml(formatDate(request.deleteAfter))}.</span>
    <span>${available ? "Canceling stops permanent deletion, restores sign-in and keeps existing purchases and saves." : "Recovery is unavailable. Check the deletion status before taking further action."}</span></div>
    ${available ? '<button class="button primary" data-customer-action="cancel-deletion">Cancel deletion and restore account</button>' : ""}</section>`;
}

function renderCustomers() {
  const c = state.customer;
  const canVerifyEmail = Boolean(c && !c.user.disabled && !c.user.emailVerified
    && c.user.email);
  const unclaimed = c?.unclaimedWebsitePurchases || [];
  const unclaimedPanel = unclaimed.length ? `<section class="panel customer-unclaimed">
    <header><h3>Website purchases awaiting claim</h3></header>
    <p class="panel-copy">${canVerifyEmail
      ? "These purchases match the account email. The customer needs to verify that address, then refresh their account to claim eligible purchases."
      : c.user.disabled
        ? "These purchases match the account email. The account is currently disabled."
        : "These purchases match the account email. Ask the customer to refresh their account to claim eligible purchases."}</p>
    ${table(["Purchased product", "Purchased", "Action"], unclaimed.map(purchase => [
      purchase.product,
      formatDate(purchase.purchasedAt),
      htmlCell(`<button type="button" class="text-button" data-purchase-open="${escapeHtml(purchase.sessionId)}">View purchase</button>`),
    ]))}
    ${canVerifyEmail ? '<div class="card-actions"><button type="button" class="button primary" data-open-customer-support="verify">Create email verification link</button></div>' : ''}
  </section>` : "";
  const desktopOrders = (c?.purchases || []).filter(order => order.delivery);
  const downloadsPanel = desktopOrders.length ? `<section class="panel desktop-deliveries"><header><h3>PC / Mac purchases</h3></header>
    ${table(["Edition", "Delivery", "Assigned to customer"], desktopOrders.map(order => {
      const edition = order.learningLanguage || ({ polyglot: "Polyglot", premium: "Premium Lifetime Pass", adventurer: "WonderLang — Polyglot (Multiplatform)" }[order.offer]) || "Single language";
      const steam = order.delivery === "steam";
      const values = order.keys.map(key => deliveryValueHtml(key, order.delivery, escapeHtml)).join("");
      return [edition.charAt(0).toUpperCase() + edition.slice(1), steam ? "Steam key" : "itch.io download",
        values ? htmlCell(values) : order.deliveryStatus === "unavailable" ? "Delivery lookup unavailable" :
          order.deliveryStatus === "pending" ? "Awaiting assignment" : order.state];
    }))}</section>` : "";
  const openRequestRows = (state.secondPlatformRequests || []).map((request) => [
    request.email,
    request.requestedPlatform === "ios" ? "iOS" : "Android",
    formatDate(request.submittedAt),
    request.state,
    htmlCell(`<button class="text-button" data-second-platform-open="${escapeHtml(request.uid)}">Open customer</button>`)
  ]);
  const requestQueue = `<section class="panel"><header><div><p class="section-kicker">PREMIUM BENEFIT REQUESTS</p><h3>Other mobile platform</h3></div><span class="state-pill">${openRequestRows.length} open</span></header><p class="panel-copy">Premium Lifetime customers may request permanent access on their other mobile platform. Approval creates one audited, idempotent grant; no payment is taken.</p>${table(["Customer", "Requested", "Submitted", "State", "Action"], openRequestRows)}</section>`;
  const paymentRows = (c?.payments || []).map((p) => [formatDate(p.createdAt), `${p.id} (${p.livemode ? "LIVE" : "TEST"})`, formatMoney(p.amountReceived || p.amount, p.currency), formatMoney(p.amountRefunded || 0, p.currency), p.status, p.refundableAmount > 0 ? htmlCell(`<button class="text-button" data-refund="${escapeHtml(p.id)}" data-website-payment="${p.websitePayment===true}" data-amount="${Number(p.refundableAmount)}" data-currency="${escapeHtml(p.currency)}">Refund</button>${p.websitePayment&&p.amountRefunded>0&&c.purchases?.some(o=>o.offer==="premium"&&o.delivery==="direct"&&o.state==="active")?`<button class="text-button" data-keep-itch="${escapeHtml(p.id)}">Keep itch.io Polyglot only</button>`:""}`) : "—"]);
  const providerRows = (c?.providerIdentities || []).map((p) => [p.provider, p.product, p.customerId || "—", p.transactionId, p.subscriptionId || "—", p.state]);
  const cloudProfileRows = (c?.cloudSaveProfiles || []).map((profile) => {
    const revisions = Array.isArray(profile.revisions) ? profile.revisions : [];
    const history = revisions.length
      ? htmlCell(`<details class="revision-history"><summary>${revisions.length} retained version${revisions.length === 1 ? "" : "s"}</summary><ol>${revisions.map((revision) => `<li><strong>${revision.current ? "Current" : "Previous"}</strong><span>${escapeHtml(formatDate(revision.updatedAt))}</span><code>${escapeHtml(String(revision.revision || "").slice(0, 12))}</code>${revision.current ? "" : `<button class="text-button" data-restore-profile="${escapeHtml(profile.profileId)}" data-restore-revision="${escapeHtml(revision.revision)}">Restore</button>`}</li>`).join("")}</ol></details>`)
      : "No cloud upload yet";
    const action = profile.currentRevision
      ? htmlCell(`<button class="text-button" data-download-profile="${escapeHtml(profile.profileId)}">Download complete profile</button>`)
      : "Waiting for first game sync";
    return [profile.name, formatDate(profile.updatedAt), formatBytes(profile.byteLength || 0), String(profile.sha256 || "").slice(0, 12) || "—", history, action];
  });
  const sub = c?.subscription;
  const secondPlatformRequest = c?.secondMobilePlatformRequest;
  const requestActionable = secondPlatformRequest?.state === "pending" || (secondPlatformRequest?.state === "approving" && Date.parse(secondPlatformRequest.approvalLeaseUntil || "") <= Date.now());
  const requestPanel = secondPlatformRequest ? `<section class="alert ${secondPlatformRequest.state === "approved" ? "success" : secondPlatformRequest.state === "declined" || secondPlatformRequest.state === "canceled" ? "warning" : "neutral"}"><div><strong>Premium ${secondPlatformRequest.requestedPlatform === "ios" ? "iOS" : "Android"} request · ${escapeHtml(secondPlatformRequest.state)}</strong><span>Submitted ${formatDate(secondPlatformRequest.submittedAt)} · request revision ${Number(secondPlatformRequest.revision || 0)}. Approval grants permanent access without taking a payment.</span></div>${requestActionable ? `<div class="card-actions"><button class="button primary" data-second-platform-decision="approve" data-request-uid="${escapeHtml(c.user.uid)}">Approve</button><button class="button danger" data-second-platform-decision="decline" data-request-uid="${escapeHtml(c.user.uid)}">Decline</button></div>` : ""}</section>` : "";
  const identityRepairPanel = c && !(Object.hasOwn(c.user, "primaryEmail") ? c.user.primaryEmail : c.user.email) && (c.user.providers || []).some((provider) => provider === "google.com" || provider === "apple.com") ? `<section class="panel form-panel"><header><div><p class="section-kicker">IDENTITY REPAIR</p><h3>Restore a missing provider email</h3></div><span class="state-pill">Audit required</span></header><p class="panel-copy">Use only after the player confirms the exact Google or Apple account. The repaired email remains unverified until the player signs in again, and all existing sessions are revoked.</p><form id="email-repair-form" class="stack-form"><label>Confirmed account email<input type="email" name="email" required autocomplete="off"></label><label>Audit reason<textarea name="reason" minlength="10" maxlength="500" required placeholder="Why is this identity repair authorized?"></textarea></label><button class="button primary">Repair email and revoke sessions</button></form></section>` : "";
  const purchaseRepairPanel = c ? `<section class="panel form-panel"><header><div><p class="section-kicker">PURCHASE RECOVERY</p><h3>Link a paid website purchase</h3></div></header><p class="panel-copy">Verifies the original Stripe payment against this account’s verified email. Restores a missing Gmail address from its authenticated Google identity when possible. Does not merge accounts, create a manual grant, or resend purchase emails.</p><form id="purchase-recovery-form" class="stack-form"><label>Stripe Checkout Session ID<input name="sessionId" required pattern="cs_live_[A-Za-z0-9_]+" autocomplete="off"></label><label>Recovery reason<textarea name="reason" minlength="10" maxlength="500" required></textarea></label><button class="button primary">Verify and link purchase</button></form></section>` : "";
  const detail = c ? `${deletionNotice(c.deletionRequest)}${downloadsPanel}${requestPanel}${unclaimedPanel}${identityRepairPanel}${purchaseRepairPanel}<section class="customer-grid"><article class="panel detail-card"><header><div><p class="section-kicker">ACCOUNT</p><h3>${escapeHtml(c.user.email || c.user.uid)}</h3></div><span class="state-pill">${c.user.disabled ? "Disabled" : "Enabled"}</span></header><dl class="definition-grid"><div><dt>Firebase UID</dt><dd>${escapeHtml(c.user.uid)}</dd></div><div><dt>Login providers</dt><dd>${escapeHtml((c.user.providers || []).join(", ") || "None")}</dd></div><div><dt>Email verified</dt><dd>${c.user.emailVerified ? "Yes" : "No"}</dd></div><div><dt>Last sign-in</dt><dd>${formatDate(c.user.lastSignInAt)}</dd></div></dl><div class="card-actions"><button class="button secondary" data-customer-action="sessions">Revoke sessions</button>${c.deletionRequest?.state === "scheduled" ? "" : `<button class="button danger" data-customer-action="access">${c.user.disabled ? "Enable account" : "Disable account"}</button>`}</div></article>
    <article class="panel detail-card"><header><div><p class="section-kicker">EFFECTIVE ACCESS</p><h3>${escapeHtml(accessLabel(c.entitlements.accessKind, c.entitlements))}</h3></div></header><dl class="definition-grid"><div><dt>Products</dt><dd>${escapeHtml((c.effectiveProducts || []).join(", ") || "None")}</dd></div><div><dt>Current mobile platforms</dt><dd>${escapeHtml((c.entitlements.mobilePlatforms || []).join(", ") || "None")}</dd></div><div><dt>Permanent mobile platforms</dt><dd>${escapeHtml((c.entitlements.permanentMobilePlatforms || []).join(", ") || "None")}</dd></div><div><dt>PC / Mac</dt><dd>${c.entitlements.pcMacAccess ? "Included" : "Not included"}</dd></div><div><dt>Future content</dt><dd>${c.entitlements.futureContent ? "Included" : "Not included"}</dd></div><div><dt>Second mobile platform</dt><dd>${c.entitlements.secondMobilePlatformEligible ? ((c.entitlements.permanentMobilePlatforms || []).length > 1 ? "Granted" : "Eligible on request") : "Not included"}</dd></div><div><dt>Subscription</dt><dd>${escapeHtml(sub ? `${sub.phase} · ${sub.provider}` : "None")}</dd></div><div><dt>Renews / ends</dt><dd>${formatDate(sub?.renewsAt || sub?.endsAt || sub?.graceEndsAt)}</dd></div><div><dt>Cloud saves</dt><dd>${c.entitlements.cloudSave ? "Allowed" : "Retained, access inactive"}</dd></div></dl></article></section>
    <section class="split-grid"><article class="panel form-panel"><header><div><p class="section-kicker">MANUAL ACCESS</p><h3>Grant an entitlement</h3></div></header><form id="grant-form" class="stack-form"><label>Product<select name="product"><option value="mobile_polyglot_permanent">Polyglot Permanent Access</option><option value="multiplatform_adventurer">WonderLang — Polyglot (Multiplatform)</option><option value="premium_lifetime_pass">Premium Lifetime Pass</option></select></label><label>Mobile platform<select name="mobilePlatform"><option value="android">Android</option><option value="ios">iOS</option></select></label><label>Optional expiry<input type="datetime-local" name="endsAt"></label><label>Audit reason<textarea name="reason" minlength="10" required placeholder="Why is this grant authorized?"></textarea></label><button class="button primary">Grant access</button></form></article>
    <article class="panel"><header><div><p class="section-kicker">GRANTS</p><h3>Access ledger</h3></div></header>${table(["Product", "Source", "State", "Started", "Action"], (c.grants || []).map((g) => [g.product, g.provider, g.state, formatDate(g.startsAt), g.provider === "admin" && g.state === "active" && !g.metadata?.migration ? htmlCell(`<button class="text-button" data-revoke-grant="${escapeHtml(g.id)}">Revoke</button>`) : "—"]))}</article></section>
    <section class="panel"><header><div><p class="section-kicker">PROVIDER IDENTITIES</p><h3>Verified purchase links</h3></div></header>${table(["Provider", "Product", "Customer", "Transaction", "Subscription", "State"], providerRows)}</section>
    <section class="panel spaced"><header><div><p class="section-kicker">STRIPE PAYMENTS</p><h3>Payments and refunds</h3></div></header>${table(["Created", "Payment", "Received", "Refunded", "Status", "Action"], paymentRows)}</section>
    <section class="panel spaced"><header><div><p class="section-kicker">CLOUD SAVE PROFILES</p><h3>Complete player workspaces</h3></div></header><p class="panel-copy">Each profile is one atomic bundle containing global.rmmzsave and every save slot. The current version plus three previous versions are retained. Download and restore actions require a support reason and are recorded in Admin Audit.</p>${table(["Profile", "Updated", "Bytes", "SHA-256", "Revision history", "Action"], cloudProfileRows)}</section>` : empty("Search an exact email, Firebase UID, Stripe ID, or provider transaction to inspect an account.");
  return `<div class="customers-page">${pageIntro("CUSTOMER SUPPORT", "Customers", "Find an account, manage access, or help a player sign in.")}
  <div class="customer-tools">
  ${renderCustomerSupport(c?.user?.primaryEmail || c?.user?.email, escapeHtml)}
  <section class="panel customer-tool"><details><summary><span class="customer-tool-icon" aria-hidden="true">+</span><span><strong>Create account and grant access</strong><small>Add a customer, assign access, and optionally send an email</small></span></summary><p class="panel-copy">Add a customer by email, even if they have never signed in. Existing accounts are reused. The customer can sign in at wonderlang.app/account/ with this email. You can email a Lifetime Pass confirmation with or without a Steam key or download link.</p><form id="create-customer-form" class="stack-form"><label>Email address<input type="email" name="email" maxlength="254" autocomplete="off" required></label><label>Entitlement<select name="product"><option value="mobile_polyglot_permanent">Polyglot Permanent Access</option><option value="multiplatform_adventurer">WonderLang — Polyglot (Multiplatform)</option><option value="premium_lifetime_pass">Premium Lifetime Pass</option></select></label><label data-mobile-platform>First mobile platform<select name="mobilePlatform"><option value="android">Android</option><option value="ios">iOS</option></select></label><label>Optional expiry<input type="datetime-local" name="endsAt"></label><label>Audit reason<textarea name="reason" minlength="10" maxlength="500" required placeholder="Why is this access being granted?"></textarea></label><label data-desktop-delivery hidden>Desktop delivery<select name="delivery"><option value="none">Account access only (no key or download link)</option><option value="steam">Assign a Polyglot Steam key</option><option value="direct">Assign a private PC/Mac download link</option></select></label><label><input type="checkbox" name="sendEmail"> Send the standard confirmation email</label><label data-email-language hidden>Email language<select name="locale"><option value="en">English</option><option value="fr">French</option><option value="de">German</option><option value="es">Spanish</option><option value="es-MX">Spanish (Mexico)</option><option value="pt-BR">Portuguese (Brazil)</option><option value="pt-PT">Portuguese (Portugal)</option><option value="it">Italian</option><option value="nl">Dutch</option><option value="sv">Swedish</option><option value="pl">Polish</option><option value="uk">Ukrainian</option><option value="ru">Russian</option><option value="id">Indonesian</option><option value="ko">Korean</option><option value="ja">Japanese</option><option value="zh-CN">Chinese (Simplified)</option><option value="zh-TW">Chinese (Traditional)</option><option value="ar">Arabic</option><option value="hy">Armenian</option></select></label><button type="submit" class="button primary">Create account and grant access</button><div role="status" aria-live="polite" id="create-customer-status"></div></form></details></section></div>${renderDirectory()}${openRequestRows.length ? requestQueue : ""}<details class="panel customer-exact-search"><summary>Look up an exact account or payment ID</summary><form id="customer-search" class="search-bar"><input name="q" type="search" required aria-label="Exact account or payment lookup" placeholder="Exact email, UID, payment or store transaction ID" value="${escapeHtml(c?.user?.email || "")}"><button class="button primary">Find account</button></form></details><div id="customer-detail">${c ? `<div class="customer-detail-heading"><div><p class="section-kicker">SELECTED CUSTOMER</p><h2>${escapeHtml(c.user.email || c.user.uid)}</h2></div><div class="card-actions"><button class="button secondary" data-open-customer-support="${c.user.emailVerified || !canVerifyEmail ? 'password' : 'verify'}">Help with sign-in or verification</button><a class="button secondary" href="#customer-directory">Back to list</a></div></div>` : ""}${detail}</div></div>`;
}

function renderBilling(data) {
  const labels={single:'Single Language · PC/Mac',polyglot:'Polyglot · PC/Mac',premium:'Lifetime Pass'};
  const kinds=Object.keys(labels),regional=data.regionalPrices||{},currencies=Object.keys(regional.premium||{USD:'59.99'});
  const cards=kinds.map(kind=>{const offer=data[kind];return `<article class="price-card"><p>${labels[kind]}</p><strong>${offer?formatMoney(offer.unitAmount,offer.currency):'—'}</strong><span>one time</span><small>Live website checkout</small></article>`}).join('');
  const adventurer=data.adventurer;
  const adventurerCard=adventurer?`<article class="price-card"><p>WonderLang — Polyglot (Multiplatform)</p><strong>${formatMoney(Math.round(Number(adventurer.regionalPrices.EUR)*100),'EUR')}</strong><span>${adventurer.available?'Live website checkout':adventurer.stripePriceId?'Checkout pending release':'Stripe setup required'}</span><small>Other currencies follow PC/Mac Polyglot × 1.177.</small>${adventurer.stripePriceId?'':'<button type="button" class="button secondary" data-provision-adventurer>Create Stripe product and price</button>'}</article>`:'';
  return `${pageIntro('BILLING CONTROL','Edit website prices.','Change desktop product prices and Lifetime Pass prices. The website and demo load these prices automatically.')}
  <section class="price-grid">${cards}${adventurerCard}</section><section class="panel form-panel"><h3>Preview a price change</h3>
  <form id="price-form" class="stack-form"><label>Product<select name="kind">${kinds.map(k=>`<option value="${k}">${labels[k]}</option>`).join('')}</select></label>
  <label>Change method<select name="mode" id="price-mode"><option value="amount">Set one currency price</option><option value="percent">Adjust all currencies by a percentage</option></select></label>
  <div id="price-amount-fields" class="field-row"><label>Amount<input name="amount" inputmode="decimal" required></label><label>Currency<select name="currency">${currencies.map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}</select></label></div>
  <label id="price-percent-field" hidden>Percentage change<input name="percentChange" type="number" min="-99.99" max="1000" step="0.01" disabled placeholder="-10 or 10"><small>Use -10 to reduce every currency price by 10%, or 10 to increase it by 10%. Prices are rounded to the precision supported by Stripe.</small></label>
  <button class="button primary">Preview change</button></form><div id="price-preview"></div></section>
  <section class="panel spaced"><h3>How changes apply</h3><p>Changes apply to new website and demo checkouts, including newsletter links and public sales. Discounts apply to the updated base price. Open Stripe checkouts retain their quoted price. This is a permanent base-price change; use Sales for temporary promotions.</p><p>Mobile Monthly and Polyglot Permanent prices remain managed in Google Play and App Store Connect. Mobile website offers are unchanged by this editor.</p><p>Historical chapter purchases completed by the existing migration cutoff retain their import-only upgrade rules.</p></section>
  <section class="panel spaced"><p class="section-kicker">APPROVED REGIONAL PRICES</p><h3>Current website prices</h3>${table(['Currency',...kinds.map(k=>labels[k]),...(adventurer?['WonderLang — Polyglot (Multiplatform)']:[])],currencies.map(c=>[c,...kinds.map(k=>regional[k]?.[c]??'—'),...(adventurer?[adventurer.regionalPrices[c]??'—']:[])]))}</section>`;
}

function renderImports(data = {}) {
  state.importJobs = data.imports || [];
  return `${pageIntro("CUSTOMER MIGRATION", "Import without surprises.", "Paste CSV or choose a file, validate every row, then type a confirmation before anything is applied.", '<button class="button secondary" data-action="download-template">Download template</button>')}
  <section class="panel form-panel"><header><div><p class="section-kicker">CSV DRY RUN</p><h3>Purchase and entitlement import</h3></div><span class="state-pill">Maximum 500 rows</span></header><form id="import-form" class="stack-form"><label>CSV file<input id="import-file" type="file" accept=".csv,text/csv"></label><label>CSV rows<textarea name="csv" class="code-input" rows="12" required placeholder="email,kind,externalId,mobilePlatform,startsAt,endsAt,note&#10;person@example.com,mobile_polyglot_permanent,order_123,android,,,Historical permanent purchase"></textarea></label><button class="button primary">Validate import</button></form><div id="import-preview"></div></section>
  <section class="panel form-panel"><header><h3>Recent imports</h3></header><p>Progress is saved after each row. If a request times out or you close this page, resume the same import here.</p><div id="import-progress" role="status" aria-live="polite"></div>${table(["Created", "Records", "Progress", "Applied to accounts", "Awaiting first sign-in", "Action"], state.importJobs.map(j => [formatDate(j.createdAt), j.records, j.progressKnown === false ? "Interrupted — progress was not recorded by the old importer" : `${j.processed} / ${j.records} · ${j.state}`, j.progressKnown === false ? "Unknown" : j.applied, j.progressKnown === false ? "Unknown" : j.pending, j.state !== "complete" && (j.started || Date.parse(j.expiresAt) > Date.now()) ? htmlCell(`<button class="button secondary" data-resume-import="${escapeHtml(j.previewId)}">${j.started ? "Resume import" : "Review import"}</button>`) : "—"]))}</section>
  <section class="panel info-strip"><strong>Unknown email?</strong><p>The record waits for that exact verified email to sign in with Google, Apple or an email link. The importer never creates insecure placeholder accounts.</p></section>`;
}

function renderOperations(data) {
  const emails=data.orderEmails||{};
  const emailRows=(emails.deliveries||[]).map(d=>[formatDate(d.startedAt),d.state,d.locale,d.messageId]);
  const outbox = (data.outbox || []).map((j) => [formatDate(j.createdAt), j.kind, j.state, j.attemptCount ?? 0, jsonCell(j.lastError), j.state === "failed" ? htmlCell(`<button class="text-button" data-retry-job="${escapeHtml(j.id)}">Retry</button>`) : "—"]);
  const events = (data.providerEvents || []).map((e) => [formatDate(e.receivedAt), e.provider, e.eventType, e.status, jsonCell(e.lastError), e.status === "failed" ? htmlCell(`<button class="text-button" data-release-event="${escapeHtml(e.id)}">Release</button>`) : "—"]);
  const reconciliation = (data.reconciliationRuns || []).map((r) => [formatDate(r.startedAt), r.state, r.attempted ?? 0, r.succeeded ?? 0, r.failed ?? 0, r.providerAccess || "read_only"]);
  const tokenKeys = (data.providerTokenVault?.keys || []).map((k) => [k.keyId, k.tokens]);
  const storage = data.cloudStorage;
  const cleanup = data.cloudSaveCleanup || { pending: 0, processing: 0, failed: 0 };
  const deviceSignIn = data.deviceSignIn || { pending: 0, approved: 0, issuing: 0, consumed: 0, expired: 0 };
  const cleanupFailures = (cleanup.failures || []).map((job) => [formatDate(job.lastAttemptAt || job.createdAt), job.id, job.attemptCount ?? 0, job.lastError, htmlCell(`<button class="text-button" data-retry-cleanup="${escapeHtml(job.id)}">Retry</button>`)]);
  return `${pageIntro("DELIVERY CONTROL", "Every side effect is traceable.", "Webhook ingestion, asynchronous work, and read-only provider reconciliation are idempotent. Only terminal failures can be manually retried.")}
  <section class="panel"><header><div><p class="section-kicker">PURCHASE EMAILS</p><h3>orders@wonderlang.app</h3></div></header><p class="panel-copy">Sending: ${emails.enabled?'enabled':'disabled'} · SMTP credential: ${emails.configured?'configured':'missing'} · Start: ${formatDate(emails.startAt)}. Check Workspace email logs before retrying an uncertain delivery.</p><button class="button secondary" data-test-order-email>Send a test to jonathan@wonderlang.app</button>${table(['Started','State','Language','Message ID'],emailRows)}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">SUBSCRIPTION RECONCILIATION</p><h3>Missed-webhook safety</h3></div></header>${table(["Started", "State", "Checked", "Succeeded", "Failed", "Provider access"], reconciliation)}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">PROVIDER TOKEN VAULT</p><h3>${Number(data.providerTokenVault?.encryptedTokens || 0).toLocaleString()} encrypted Play subscription tokens</h3></div></header><p class="panel-copy">Only key identifiers and token counts are visible here; purchase tokens and key material never leave the server vault.</p>${table(["Encryption key ID", "Tokens"], tokenKeys)}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">PC/MAC SIGN-IN</p><h3>Privacy-safe device-code activity</h3></div></header><p class="panel-copy">Only aggregate session states are exposed. Codes, polling secrets, device labels and player identities never appear in Operations.</p>${table(["State", "Sessions", "Meaning"], [["Pending", deviceSignIn.pending, "Waiting for account approval"], ["Approved", deviceSignIn.approved, "Approved but not collected"], ["Issuing", deviceSignIn.issuing, "One-time token lease in progress"], ["Consumed", deviceSignIn.consumed, "Completed; awaiting scheduled cleanup"], ["Expired", deviceSignIn.expired, "Expired; awaiting scheduled cleanup"]])}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">CLOUD STORAGE</p><h3>${storage ? formatBytes(storage.totalBytes) : "No inventory snapshot yet"}</h3></div><span class="state-pill">${data.cloudStorageMonitor?.state === "failed" ? "Monitor failed" : storage ? formatDate(storage.capturedAt) : "Monitoring off"}</span></header>${data.cloudStorageMonitor?.state === "failed" ? `<p class="panel-copy">${escapeHtml(data.cloudStorageMonitor.lastError || "Cloud Storage inventory request failed.")}</p>` : ""}${storage ? table(["Inventory", "Objects", "Bytes", "Needs attention"], [["Immutable revisions", storage.revisionObjects, formatBytes(storage.revisionBytes), "—"], ["Staging uploads", storage.stagingObjects, formatBytes(storage.stagingBytes), storage.staleStagingObjects ? `${storage.staleStagingObjects} stale · ${formatBytes(storage.staleStagingBytes)}` : "None"], ["Daily change", "—", formatBytes(storage.dailyChangeBytes), storage.growthAlert ? "Over threshold" : "Within threshold"]]) : empty("Enable the isolated monitor only after Firebase Storage is provisioned.")}${table(["Revision cleanup queue", "Jobs", "Status"], [["Pending", cleanup.pending, "Waiting"], ["Processing", cleanup.processing, "Leased"], ["Failed", cleanup.failed, cleanup.failed ? "Needs attention" : "Clear"], ["Last worker run", cleanup.monitor?.scanned ?? "—", cleanup.monitor?.state ? `${cleanup.monitor.state} · ${formatDate(cleanup.monitor.lastRunAt)}` : "Worker off"]])}${cleanup.monitor?.state === "failed" ? `<p class="panel-copy">Cloud-save cleanup worker failed. Review the scheduled function and Firebase IAM/billing.</p>` : ""}${cleanupFailures.length ? `<h4>Failed revision cleanup</h4>${table(["Last attempt", "Job", "Attempts", "Last error", "Action"], cleanupFailures)}` : ""}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">OUTBOX</p><h3>Queued operations</h3></div></header>${table(["Created", "Kind", "State", "Attempts", "Last error", "Action"], outbox)}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">PROVIDER EVENTS</p><h3>Webhook ledger</h3></div></header>${table(["Received", "Provider", "Type", "Status", "Last error", "Action"], events)}</section>`;
}

function renderInventory(data) {
  const ready = data.state === "ready";
  return `${pageIntro("KEY INVENTORY", "Google Sheets key registry", "Live counts from the Google Sheets registry used for key delivery. This page never changes or allocates keys.", '<button class="button secondary" data-view="inventory">Refresh inventory</button>')}
  <p class="panel-copy">${ready ? "Checked" : "Check attempted"}: ${formatDate(data.checkedAt)} · Read-only Google Sheets access</p>
  ${!ready ? `<aside class="alert warning"><div><strong>Google Sheets inventory is unavailable</strong><span>${escapeHtml((data.issues || []).join(" "))}</span></div></aside>` : `
  <section class="metrics-grid">${metric("Available", data.totals?.available || 0, "Unassigned key rows")}${metric("Assigned", data.totals?.assigned || 0, "Assigned key rows")}${metric("Total", data.totals?.total || 0, "Nonempty key rows")}</section>
  ${(data.issues || []).map(issue => `<aside class="alert warning"><p>${escapeHtml(issue)}</p></aside>`).join("")}
  <section class="inventory-grid">${(data.summary || []).map(r => `<article class="inventory-card ${r.lowStock ? "low" : ""}"><p>${escapeHtml(r.sheetTab)}</p><strong>${Number(r.available).toLocaleString()}</strong><span>available</span><small>${Number(r.assigned).toLocaleString()} assigned · ${Number(r.total ?? (r.available + r.assigned)).toLocaleString()} total</small><small>Low-stock alert at ${Number(r.lowStockThreshold).toLocaleString()}${r.duplicateRows ? ` · ${Number(r.duplicateRows)} duplicate rows` : ""}</small></article>`).join("")}</section>`}
  <section class="panel"><header><h3>How counts are calculated</h3></header><p class="panel-copy">Each configured inventory tab is read directly from Google Sheets. Rows with a key in column A and an empty assignment cell in column B are available; rows with an assignment are counted as assigned. Empty key rows are ignored. Keys and customer emails stay on the server and are never displayed here. Steam and Itch keys are separate from account entitlements.</p></section>`;
}

function renderAudit(data) {
  return `${pageIntro("ADMIN AUDIT", "A record of every sensitive action.", "Price changes, refunds, imports, grants, account controls and retries include the acting administrator and reason.")}
  <section class="panel"><header><div><p class="section-kicker">IMMUTABLE HISTORY</p><h3>Latest actions</h3></div></header>${table(["When", "Administrator", "Action", "Target", "Summary"], (data.entries || []).map((e) => [formatDate(e.createdAt), e.actorEmail, e.action, `${e.targetType}:${e.targetId}`, e.summary]))}</section>`;
}

function diagnosticDetails(check) {
  if ((check.issues || []).length) return check.issues.join(" ");
  const values = Object.entries(check.details || {}).filter(([, value]) => value !== null && value !== "" && (!Array.isArray(value) || value.length));
  if (!values.length) return "No issues found";
  return values.map(([key, value]) => `${key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (letter) => letter.toUpperCase())}: ${Array.isArray(value) ? value.join(", ") : value}`).join(" · ");
}

function renderSettings(data) {
  const labels = { STRIPE_WEBHOOKS_ENABLED: "Stripe webhooks", GOOGLE_PLAY_WEBHOOKS_ENABLED: "Google Play webhooks", APPLE_WEBHOOKS_ENABLED: "Apple webhooks", OUTBOX_PROCESSING_ENABLED: "Outbox worker", AD_CONVERSIONS_ENABLED: "Ad conversions", LEGACY_FULFILLMENT_ENABLED: "Legacy fulfillment", SUBSCRIPTION_CANCELLATION_ENABLED: "Subscription cancellation", ACCOUNT_DELETION_PROCESSING_ENABLED: "Account deletion purge", STRIPE_MUTATIONS_ENABLED: "Stripe mutations", APP_CHECK_ENFORCEMENT_ENABLED: "Firebase App Check", SUBSCRIPTION_RECONCILIATION_ENABLED: "Subscription reconciliation", CLOUD_STORAGE_MONITORING_ENABLED: "Cloud storage monitoring", CLOUD_SAVE_CLEANUP_ENABLED: "Cloud-save revision cleanup", DEVICE_SIGN_IN_ENABLED: "PC/Mac device sign-in", DEVICE_SIGN_IN_CLEANUP_ENABLED: "Expired device-code cleanup", ADMIN_BOOTSTRAP_ENABLED: "Initial admin bootstrap" };
  const controls = data.controls || {};
  const diagnostic = state.stripeDiagnostic;
  const playDiagnostic = state.googlePlayDiagnostic;
  const authDiagnostic = state.firebaseAuthDiagnostic;
  const appleDiagnostic = state.appleCatalogDiagnostic;
  const diagnosticRows = (diagnostic?.checks || []).map((check) => [check.label, check.resourceId, check.state === "passed" ? "Passed" : "Failed", diagnosticDetails(check)]);
  const playDiagnosticRows = (playDiagnostic?.checks || []).map((check) => [check.label, check.resourceId, check.state === "passed" ? "Passed" : "Failed", diagnosticDetails(check)]);
  const authDiagnosticRows = (authDiagnostic?.checks || []).map((check) => [check.label, check.resourceId, check.state === "passed" ? "Passed" : "Failed", diagnosticDetails(check)]);
  const appleDiagnosticRows = (appleDiagnostic?.checks || []).map((check) => [check.label, check.resourceId, check.state === "passed" ? "Passed" : "Failed", diagnosticDetails(check)]);
  return `${pageIntro("SECURITY & SETUP", "Test mode is enforced by the server.", "The visible label is informational; secret-key mode and administrator claims are validated on every protected request.")}
  <section class="settings-grid"><article class="panel detail-card"><header><div><p class="section-kicker">ADMIN SESSION</p><h3>${escapeHtml(data.actor?.email || state.user?.email)}</h3></div></header><dl class="definition-grid"><div><dt>Firebase UID</dt><dd>${escapeHtml(data.actor?.uid || "Demo")}</dd></div><div><dt>Signed in through</dt><dd>${escapeHtml((data.providers || ["demo"]).join(", "))}</dd></div><div><dt>Authorization</dt><dd>Server-verified admin claim</dd></div><div><dt>Capabilities</dt><dd>${escapeHtml((data.capabilities || []).join(", "))}</dd></div></dl></article>
  <article class="panel"><header><div><p class="section-kicker">DEPLOYMENT GUARDS</p><h3>${escapeHtml(controls.APP_ENVIRONMENT || state.config.environment || "Unknown")} environment</h3></div></header><div class="guard-list">${Object.entries(labels).map(([key, label]) => `<div><span>${label}</span><b>${controls[key] ? "On" : "Off"}</b></div>`).join("")}</div></article></section>
  <section class="panel spaced"><header><div><p class="section-kicker">READ-ONLY PROVIDER CHECK</p><h3>Stripe catalog diagnostic</h3></div><button type="button" class="button secondary" data-run-stripe-diagnostic>${diagnostic ? "Run again" : "Run diagnostic"}</button></header><p class="panel-copy">Reads the configured test Prices, Products and historical-owner Coupon. It never creates a customer, Checkout Session, refund, subscription or webhook event and it never returns the API key.</p>${diagnostic ? `<div class="guard-list"><div><span>Credential</span><b>${escapeHtml(`${diagnostic.keyType} ${diagnostic.mode}`)}</b></div><div><span>Result</span><b>${diagnostic.passed ? "Passed" : "Needs attention"}</b></div><div><span>Checked</span><b>${escapeHtml(formatDate(diagnostic.checkedAt))}</b></div><div><span>Stripe canary switches</span><b>${diagnostic.canarySwitches?.checkoutTestingEnabled ? "On" : "Off"}</b></div></div>${table(["Check", "Resource", "State", "Details"], diagnosticRows)}` : empty("No provider call has been made from this page. Run the diagnostic after the restricted test key is installed.")}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">READ-ONLY PROVIDER CHECK</p><h3>Google Play catalog diagnostic</h3></div><button type="button" class="button secondary" data-run-google-play-diagnostic>${playDiagnostic ? "Run again" : "Run diagnostic"}</button></header><p class="panel-copy">Reads Mobile Monthly, its three-day trial, and both wonderlangfull purchase options. During the pre-update rollout it requires legacy buy to remain active at USD 25.99 and buy-polyglot-permanent to remain draft at USD 31.99. It never acknowledges a purchase or changes Play Console data.</p>${playDiagnostic ? `<div class="guard-list"><div><span>Package</span><b>${escapeHtml(playDiagnostic.packageName)}</b></div><div><span>Result</span><b>${playDiagnostic.passed ? "Passed" : "Needs attention"}</b></div><div><span>Expected rollout</span><b>${escapeHtml(playDiagnostic.rolloutPhase === "compatible_update_live" ? "Compatible update live" : "Legacy live · new option draft")}</b></div><div><span>Play webhook processing</span><b>${playDiagnostic.webhookProcessingEnabled ? "On" : "Off"}</b></div></div>${table(["Check", "Resource", "State", "Details"], playDiagnosticRows)}` : empty("No Google Play provider call has been made from this page.")}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">READ-ONLY PROVIDER CHECK</p><h3>Firebase Authentication diagnostic</h3></div><button type="button" class="button secondary" data-run-firebase-auth-diagnostic>${authDiagnostic ? "Run again" : "Run diagnostic"}</button></header><p class="panel-copy">Reads the WonderLang account project, authorized domains, passwordless-email policy, account privacy controls, Google provider and Apple provider. It discards all provider secrets and never changes Firebase Authentication.</p>${authDiagnostic ? `<div class="guard-list"><div><span>Project</span><b>${escapeHtml(authDiagnostic.projectId)}</b></div><div><span>Result</span><b>${authDiagnostic.passed ? "Passed" : "Needs attention"}</b></div><div><span>Mode</span><b>Read only</b></div></div>${table(["Check", "Resource", "State", "Details"], authDiagnosticRows)}` : empty("No Firebase Authentication provider call has been made from this page.")}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">READ-ONLY PROVIDER CHECK</p><h3>Apple catalog diagnostic</h3></div><button type="button" class="button secondary" data-run-apple-catalog-diagnostic>${appleDiagnostic ? "Run again" : "Run diagnostic"}</button></header><p class="panel-copy">Reads the App Store app, Mobile Monthly, its current three-day trial, Polyglot Permanent and all four restore-only chapter products. It uses two-minute read-only App Store Connect authorization, discards the token and private key, and never changes Apple products.</p>${appleDiagnostic ? `<div class="guard-list"><div><span>App</span><b>${escapeHtml(appleDiagnostic.appId)}</b></div><div><span>Bundle</span><b>${escapeHtml(appleDiagnostic.bundleId)}</b></div><div><span>Result</span><b>${appleDiagnostic.passed ? "Passed" : "Needs attention"}</b></div><div><span>Mode</span><b>Read only</b></div></div>${table(["Check", "Resource", "State", "Details"], appleDiagnosticRows)}` : empty("No App Store Connect provider call has been made from this page. A separate server API key is required.")}</section>
  <section class="panel spaced"><header><div><p class="section-kicker">SSO READINESS</p><h3>Google and Apple</h3></div></header><ul class="policy-list"><li>Both providers use Firebase Authentication.</li><li>Signing in never grants admin access by itself.</li><li>Google and Apple identities merge only through verified account-linking rules.</li><li>The Netlify domain must be authorized in Firebase and Apple Services ID settings.</li></ul></section>`;
}

function table(headers, rows) { if (!rows.length) return empty("No records in this environment."); return `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell && typeof cell === "object" && Object.hasOwn(cell, TRUSTED_HTML_CELL) ? cell[TRUSTED_HTML_CELL] : escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`; }
function toast(message, error = false) { const node = document.querySelector("#toast"); if (!node) return; node.textContent = message; node.className = `toast show${error ? " error" : ""}`; setTimeout(() => node.classList.remove("show"), 4500); }

async function api(path, options = {}) {
  if (demo) return demoApi(path, options);
  const token = await state.auth.currentUser.getIdToken(true);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  if (state.appCheck) {
    try {
      const appCheckToken = await getAppCheckToken(state.appCheck, false);
      if (appCheckToken.token) headers["x-firebase-appcheck"] = appCheckToken.token;
    } catch {
      // App Check remains fail-open until every shipping client has been registered and tested.
    }
  }
  const response = await fetch(path, { method: options.method || "GET", headers, ...(options.body ? { body: JSON.stringify(options.body) } : {}) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(body.error || `Request failed (${response.status}).`); error.status = response.status; throw error; }
  return body;
}
function demoApi(path, options) {
  if(path.startsWith('/admin-api/v1/stripe-sales'))return {month:stripeMonth||new Date().toISOString().slice(0,7),rows:[],counts:{app_A:0,app_B:0,net:0,demo:0,unknown:0}};
  if (path === "/admin-api/v1/customer-email-verification" || path === "/admin-api/v1/customer-password-recovery") {
    if (demoProfile !== "purchase-claim") throw Error("Customer support links are unavailable in this demo profile.");
    const password = path.endsWith("password-recovery");
    return { email: options.body.email, link: `https://example.invalid/${password ? "password-recovery" : "verify-email"}`,
      ...(password ? { expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() } : {}) };
  }
  if (path === `/admin-api/v1/website-purchases/${demoUnclaimedPurchase.sessionId}` && demoProfile === "purchase-claim") {
    return {
      ...demoUnclaimedPurchase, buyerEmail: demoCustomer.user.email, delivery: "steam", claimedByUid: null,
      payment: { status: "paid", amount: 6995, currency: "eur", paymentIntentId: "pi_demo_unclaimed" },
      fulfillment: { keys: [], recordedAt: null }, email: { state: "sent", sentAt: demoUnclaimedPurchase.purchasedAt }, warnings: [],
    };
  }
  if(path==="/.netlify/functions/steam-attribution-admin") {if(options.method==="POST")throw Error("Steam reconciliation requires an authenticated production admin.");return {clicks:[],reports:[],allocations:[],truncated:false};}
  if(path.startsWith("/admin-api/v1/beyond-preorders"))return {orders:[]};
  if(path.startsWith('/admin-api/v1/beyond-vip'))return {reservations:[],nextCursor:null};
  if(path.startsWith('/admin-api/v1/contacts'))return {messages:[],nextCursor:null};
  if(path.startsWith('/admin-api/v1/experiments'))return demoExperiments(path,options);
  if (path.startsWith("/admin-api/v1/discount-links")) return demoDiscountLinks(path, options);
  if (path.startsWith("/admin-api/v1/customers?")) {
    const f = new URLSearchParams(path.split("?")[1]);
    const pending = f.get("source") === "pending";
    const scheduled = demoCustomer.deletionRequest?.state === "scheduled";
    if (f.get("source") === "deletions" && !scheduled) return { rows: [], scanned: 0, nextCursor: null };
    const row = { uid: pending ? null : demoCustomer.user.uid, email: pending ? "invited@example.com" : demoCustomer.user.email, disabled: !pending && demoCustomer.user.disabled, deletionScheduled: !pending && scheduled, deleteAfter: demoCustomer.deletionRequest?.deleteAfter, lastSignInAt: pending ? null : demoCustomer.user.lastSignInAt, entitlements: demoCustomer.entitlements, emailVerified: demoCustomer.user.emailVerified,
      unclaimedPurchaseCount: pending ? 0 : demoCustomer.unclaimedWebsitePurchases?.length ?? 0 };
    if (f.get("source") === "purchases") {
      if (!row.unclaimedPurchaseCount) return { rows: [], scanned: 0, nextCursor: null };
      row.purchase = { sessionId: demoUnclaimedPurchase.sessionId, productLabel: demoUnclaimedPurchase.product, delivery: "steam", claimed: false };
      row.uid = null;
    }
    const match = (!f.get("q") || row.email.toLowerCase().includes(f.get("q").toLowerCase())) && (f.get("access") === "all" || f.get("access") === row.entitlements.accessKind) && (f.get("cloud") === "all" || (f.get("cloud") === "yes") === row.entitlements.cloudSave) && (f.get("status") === "all" || row.disabled === (f.get("status") === "disabled"));
    return { rows: match ? [row] : [], scanned: 1, nextCursor: null };
  }
  const method = options.method || "GET";
  if (path.includes("overview")) return demoOverview;
  if (method === "GET" && path === endpoints.secondPlatformRequests) {
    return { requests: ["pending", "approving"].includes(demoSecondPlatformRequest.state) ? [demoSecondPlatformRequest] : [] };
  }
  const secondPlatformDecision = path.match(/^\/admin-api\/v1\/second-platform-requests\/([^/]+)\/(approve|decline)$/);
  if (method === "POST" && secondPlatformDecision) {
    const uid = decodeURIComponent(secondPlatformDecision[1]);
    const decision = secondPlatformDecision[2];
    if (uid !== demoSecondPlatformRequest.uid) throw new Error("Demo Premium request no longer exists.");
    if (!["pending", "approving"].includes(demoSecondPlatformRequest.state)) throw new Error("This demo Premium request has already been decided.");
    const now = new Date().toISOString();
    demoSecondPlatformRequest.state = decision === "approve" ? "approved" : "declined";
    demoSecondPlatformRequest.updatedAt = now;
    demoSecondPlatformRequest.decisionAt = now;
    demoSecondPlatformRequest.approvalLeaseUntil = null;
    if (decision === "approve") {
      const platform = demoSecondPlatformRequest.requestedPlatform;
      const grantId = `grant_demo_premium_second_${platform}`;
      if (!demoCustomer.grants.some((grant) => grant.id === grantId)) {
        demoCustomer.grants.unshift({
          id: grantId,
          provider: "admin",
          providerTransactionId: `premium-second-platform:${uid}:${platform}`,
          product: "mobile_polyglot_permanent",
          state: "active",
          startsAt: now,
          metadata: { mobilePlatform: platform, premiumSecondPlatformRequest: true }
        });
      }
      syncDemoCustomerEntitlements();
      addDemoAudit("second_platform_request.approve", "secondPlatformRequest", uid, `Approved fictional ${platform} permanent access in the safe demo`);
    } else {
      addDemoAudit("second_platform_request.decline", "secondPlatformRequest", uid, "Declined the fictional Premium request in the safe demo");
    }
    return demoCustomer;
  }
  if (method === "POST" && /\/customers\/[^/]+\/grants$/.test(path)) {
    const product = String(options.body?.product || "mobile_polyglot_permanent");
    const id = `grant_demo_${crypto.randomUUID()}`;
    demoCustomer.grants.unshift({
      id,
      provider: "admin",
      providerTransactionId: `admin:${id}`,
      product,
      state: "active",
      startsAt: new Date().toISOString(),
      metadata: { mobilePlatform: options.body?.mobilePlatform || "android" }
    });
    syncDemoCustomerEntitlements();
    addDemoAudit("grant.create", "grant", id, `Granted ${product} in the safe demo`);
    return { id, state: "active" };
  }
  if (method === "POST" && /\/customers\/[^/]+\/access$/.test(path)) {
    demoCustomer.user.disabled = Boolean(options.body?.disabled);
    addDemoAudit("user.access.update", "user", demoCustomer.user.uid, demoCustomer.user.disabled ? "Disabled demo account" : "Enabled demo account");
    return { disabled: demoCustomer.user.disabled };
  }
  if (method === "POST" && /\/customers\/[^/]+\/revoke-sessions$/.test(path)) {
    addDemoAudit("user.sessions.revoke", "user", demoCustomer.user.uid, "Revoked demo sessions");
    return { revoked: true };
  }
  if (method === "POST" && /\/customers\/[^/]+\/cancel-deletion$/.test(path)) {
    demoCustomer.deletionRequest = null;
    demoCustomer.user.disabled = false;
    addDemoAudit("account.deletion.cancel", "user", demoCustomer.user.uid, "Canceled demo account deletion");
    return { state: "canceled" };
  }
  if (method === "POST" && /\/grants\/[^/]+\/revoke$/.test(path)) {
    const id = decodeURIComponent(path.split("/").at(-2) || "");
    const grant = demoCustomer.grants.find((row) => row.id === id);
    if (!grant || grant.provider !== "admin" || grant.state !== "active") throw new Error("Only an active demo administrator grant can be revoked.");
    grant.state = "revoked";
    syncDemoCustomerEntitlements();
    addDemoAudit("grant.revoke", "grant", id, "Revoked demo administrator grant");
    return { revoked: true };
  }
  if (method === "GET" && path.includes("customers")) return demoCustomer;
  if (method === "GET" && path.includes("diagnostics/stripe-catalog")) return {
    checkedAt: new Date().toISOString(), mode: "test", keyType: "restricted", passed: true, readOnly: true,
    canarySwitches: { stripeMutations: false, stripeWebhooks: false, checkoutTestingEnabled: false },
    checks: [
      ["monthly-price", "Mobile Monthly Stripe history Price", "price_test_monthly"],
      ["polyglot-price", "Polyglot Stripe history Price", "price_test_polyglot"],
      ["premium-price", "Premium Lifetime checkout Price", "price_test_premium"],
      ["historical-owner-coupon", "Historical desktop-owner 50% Coupon", "wonderlang_desktop_owner_lifetime_50"]
    ].map(([id, label, resourceId]) => ({ id, label, resourceId, state: "passed", issues: [], details: { livemode: false } }))
  };
  if (method === "GET" && path.includes("diagnostics/google-play-catalog")) return {
    checkedAt: new Date().toISOString(), passed: true, readOnly: true, packageName: "com.wonderlang.app",
    rolloutPhase: "legacy_live_new_draft", webhookProcessingEnabled: false,
    checks: [
      { id: "monthly-base-plan", label: "Mobile Monthly base plan", resourceId: "wonderlangmonthly/monthly", state: "passed", issues: [], details: { state: "ACTIVE", usPrice: "USD 6.99" } },
      { id: "monthly-three-day-trial", label: "Mobile Monthly three-day trial", resourceId: "three-day-trial", state: "passed", issues: [], details: { state: "ACTIVE", duration: "P3D" } },
      { id: "legacy-buy-option", label: "Legacy wonderlangfull purchase option", resourceId: "buy", state: "passed", issues: [], details: { state: "ACTIVE", usPrice: "USD 25.99" } },
      { id: "polyglot-purchase-option", label: "Polyglot Permanent purchase option", resourceId: "buy-polyglot-permanent", state: "passed", issues: [], details: { state: "DRAFT", usPrice: "USD 31.99" } }
    ]
  };
  if (method === "GET" && path.includes("diagnostics/firebase-authentication")) return {
    checkedAt: new Date().toISOString(), passed: false, readOnly: true, projectId: "wonderlang-accounts",
    checks: [
      { id: "project-domains", label: "WonderLang account project and authorized domains", resourceId: "projects/wonderlang-accounts/config", state: "passed", issues: [], details: { missingDomains: [] } },
      { id: "passwordless-email", label: "Passwordless email sign-in", resourceId: "emailLink", state: "passed", issues: [], details: { emailEnabled: true, passwordRequired: false } },
      { id: "account-safety", label: "Account creation, linking and privacy policy", resourceId: "accountPolicy", state: "passed", issues: [], details: { separateProviderAccounts: true, userSignupEnabled: true, userDeletionEnabled: true, emailEnumerationProtection: true } },
      { id: "google-provider", label: "Google sign-in provider", resourceId: "google.com", state: "passed", issues: [], details: { enabled: true, oauthClientConfigured: true } },
      { id: "apple-provider", label: "Apple sign-in provider", resourceId: "apple.com", state: "failed", issues: ["Apple is not configured as a Firebase sign-in provider."], details: { enabled: false, serviceIdMatches: false, bundleIdPresent: false, codeFlowCredentialsComplete: false } }
    ]
  };
  if (method === "GET" && path.includes("diagnostics/apple-catalog")) return {
    checkedAt: new Date().toISOString(), passed: true, readOnly: true, appId: "6780447024", bundleId: "com.wonderlang.app",
    checks: [
      { id: "app", label: "WonderLang App Store app", resourceId: "6780447024", state: "passed", issues: [], details: { name: "WonderLang", bundleId: "com.wonderlang.app" } },
      { id: "monthly", label: "Mobile Monthly subscription", resourceId: "wonderlangmonthly", state: "passed", issues: [], details: { subscriptionGroupId: "22331966", state: "READY_TO_SUBMIT", period: "ONE_MONTH", usPrice: "USD 6.99" } },
      { id: "trial", label: "Mobile Monthly three-day trial", resourceId: "6804702003", state: "passed", issues: [], details: { active: true, duration: "THREE_DAYS", mode: "FREE_TRIAL", numberOfPeriods: 1 } },
      { id: "polyglot", label: "Polyglot Permanent non-consumable", resourceId: "wonderlangfull", state: "passed", issues: [], details: { type: "NON_CONSUMABLE", state: "APPROVED", usPrice: "USD 31.99" } },
      { id: "historical", label: "Historical chapter restore products", resourceId: "restore-only chapters", state: "passed", issues: [], details: { expectedProductIds: ["wonderlangch1", "wonderlangch2", "wonderlangch3", "wonderlangch4"], presentProductIds: ["wonderlangch1", "wonderlangch2", "wonderlangch3", "wonderlangch4"], newSalesRequired: false } }
    ]
  };
  if (path.endsWith("/catalog")) return demoCatalog;
  if (path.includes("operations")) return demoOperations;
  if (method === "GET" && path.includes("inventory/source-comparison")) return demoInventoryComparison;
  if (path.includes("inventory")) return demoInventory;
  if (path.includes("audit")) return demoAudit;
  if (path.includes("session")) return { actor: { uid: "demo_admin", email: state.user.email }, providers: ["google.com"], capabilities: Object.keys(views), controls: { APP_ENVIRONMENT: "test", STRIPE_WEBHOOKS_ENABLED: false, GOOGLE_PLAY_WEBHOOKS_ENABLED: false, APPLE_WEBHOOKS_ENABLED: false, OUTBOX_PROCESSING_ENABLED: false, AD_CONVERSIONS_ENABLED: false, LEGACY_FULFILLMENT_ENABLED: false, SUBSCRIPTION_CANCELLATION_ENABLED: false, ACCOUNT_DELETION_PROCESSING_ENABLED: false, STRIPE_MUTATIONS_ENABLED: false, APP_CHECK_ENFORCEMENT_ENABLED: false, SUBSCRIPTION_RECONCILIATION_ENABLED: false, CLOUD_STORAGE_MONITORING_ENABLED: false, CLOUD_SAVE_CLEANUP_ENABLED: false, DEVICE_SIGN_IN_ENABLED: false, DEVICE_SIGN_IN_CLEANUP_ENABLED: false, ADMIN_BOOTSTRAP_ENABLED: false } };
  if(path.includes('price-preview')){
    const {kind,percentChange,unitAmount,currency}=options.body;
    const current=demoCatalog.regionalPrices[kind];
    const proposed={...current};
    if(percentChange!==undefined){for(const [code,value] of Object.entries(current))proposed[code]=majorAmount(code,Math.round(minorAmount(code,value)*(1+percentChange/100)/(code==='KWD'?10:1))*(code==='KWD'?10:1));}
    else proposed[currency]=majorAmount(currency,unitAmount);
    return {previewId:crypto.randomUUID(),kind,proposed,changes:Object.keys(current).filter(code=>current[code]!==proposed[code]).map(currency=>({currency,before:current[currency],after:proposed[currency]})),confirmationPhrase:percentChange!==undefined?`CHANGE ${kind.toUpperCase()} BY ${percentChange}%`:`CHANGE ${kind.toUpperCase()} TO ${majorAmount(currency,unitAmount)} ${currency}`,warning:'Preview mode: these changes affect simulated prices only.'};
  }
  if(path.includes('price-commit')){
    const preview=demoConfirmed(options,state.previews.price);
    demoCatalog.regionalPrices[preview.kind]=preview.proposed;
    demoCatalog[preview.kind].unitAmount=minorAmount('USD',preview.proposed.USD);
    demoCatalog.revision++;
    addDemoAudit('catalog.price.change','catalog',preview.kind,'Changed simulated website prices');
    return demoCatalog;
  }
  if (path.includes("refunds/preview")) {
    const requestedAmount = Number(options.body?.amount);
    const refundableAmount = demoCustomer.payments[0].refundableAmount;
    const amount = Number.isSafeInteger(requestedAmount) && requestedAmount > 0 ? requestedAmount : refundableAmount;
    return {
      previewId: crypto.randomUUID(),
      paymentIntentId: demoCustomer.payments[0].id,
      amount,
      currency: "USD",
      confirmationPhrase: `REFUND ${(amount / 100).toFixed(2)} USD`,
      warnings: [
        "A refund does not cancel an active subscription.",
        amount < refundableAmount ? "A partial refund does not revoke access automatically." : "A full refund revokes the paid entitlement only after the verified Stripe webhook."
      ]
    };
  }
  if (path.includes("refunds/commit")) {
    const preview = demoConfirmed(options, state.previews.refund);
    const payment = demoCustomer.payments.find((row) => row.id === preview.paymentIntentId);
    if (!payment) throw new Error("Demo payment no longer exists.");
    payment.amountRefunded += preview.amount;
    payment.refundableAmount = Math.max(0, payment.amountReceived - payment.amountRefunded);
    payment.status = payment.refundableAmount ? "partially_refunded" : "refunded";
    addDemoAudit("stripe.refund.create", "paymentIntent", payment.id, `Refunded ${majorAmount(payment.currency, preview.amount)} ${payment.currency} in the safe demo`);
    return { refundId: `re_demo_${crypto.randomUUID()}`, status: "succeeded", amount: preview.amount, currency: preview.currency };
  }
  if (path === "/admin-api/v1/imports") return { imports: [] };
  if (path.includes("imports/preview")) return { previewId: crypto.randomUUID(), confirmationPhrase: "IMPORT 1 RECORD", summary: { records: 1, existingAccounts: 0, pendingFirstSignIn: 1, entitlements: 1, discounts: 0 }, rows: options.body?.rows || [], warnings: ["Unknown emails wait for verified first sign-in."] };
  if (path.includes("imports/commit")) {
    const preview = demoConfirmed(options, state.previews.import);
    addDemoAudit("import.commit", "import", preview.previewId, "Applied one fictional import row in the safe demo");
    return { state: "complete", records: preview.summary.records, processed: preview.summary.records, applied: 0, pending: preview.summary.records };
  }
  if (method === "POST" && /\/outbox\/[^/]+\/retry$/.test(path)) {
    const id = decodeURIComponent(path.split("/").at(-2) || "");
    const job = demoOperations.outbox.find((row) => row.id === id);
    if (!job || job.state !== "failed") throw new Error("Only a failed demo job can be retried.");
    job.state = "pending";
    job.attemptCount = 0;
    job.lastError = null;
    addDemoAudit("outbox.retry", "outbox", id, "Queued demo job for retry");
    return { queued: true };
  }
  if (method === "POST" && /\/cloud-save-cleanup\/[^/]+\/retry$/.test(path)) {
    const id = decodeURIComponent(path.split("/").at(-2) || "");
    const job = demoOperations.cloudSaveCleanup.failures.find((row) => row.id === id);
    if (!job) throw new Error("Demo cleanup failure no longer exists.");
    demoOperations.cloudSaveCleanup.failures = demoOperations.cloudSaveCleanup.failures.filter((row) => row.id !== id);
    demoOperations.cloudSaveCleanup.failed = Math.max(0, demoOperations.cloudSaveCleanup.failed - 1);
    demoOperations.cloudSaveCleanup.pending += 1;
    addDemoAudit("cloud_save_cleanup.retry", "cloudSaveCleanupJob", id, "Queued demo cleanup for retry");
    return { queued: true };
  }
  if (method === "POST" && /\/customers\/[^/]+\/cloud-save-profiles\/(?:default|[0-9a-f-]{36})\/download$/i.test(path)) {
    const profileId = decodeURIComponent(path.split("/").at(-2));
    addDemoAudit("cloud_save_profile.download", "user", demoCustomer.user.uid, `Downloaded fictional profile ${profileId} in the safe demo`);
    return {
      demoPayload: { magic: "WL_CLOUD_PROFILE", version: 1, profileId, files: { global: "[]", file1: "{}" } },
      filename: "wonderlang-profile-demo.json"
    };
  }
  if (method === "POST" && /\/customers\/[^/]+\/cloud-save-profiles\/(?:default|[0-9a-f-]{36})\/revisions\/[0-9a-f-]{36}\/restore$/i.test(path)) {
    const parts = path.split("/");
    const profileId = decodeURIComponent(parts.at(-4));
    const revision = decodeURIComponent(parts.at(-2));
    const profile = demoCustomer.cloudSaveProfiles.find((item) => item.profileId === profileId);
    const selected = profile?.revisions.find((item) => item.revision === revision && !item.current);
    if (!profile || !selected) throw new Error("That demo profile version is no longer available.");
    if (options.body?.confirmationPhrase !== `RESTORE ${profileId} ${revision}`) {
      throw new Error("The cloud-profile restoration confirmation phrase does not match.");
    }
    const formerCurrent = profile.revisions.find((item) => item.current);
    profile.revisions = [
      { ...selected, current: true, updatedAt: new Date().toISOString() },
      ...(formerCurrent ? [{ ...formerCurrent, current: false }] : []),
      ...profile.revisions.filter((item) => item !== selected && item !== formerCurrent)
    ].slice(0, 4);
    profile.currentRevision = revision;
    profile.updatedAt = new Date().toISOString();
    addDemoAudit("cloud_save_profile.restore_revision", "user", demoCustomer.user.uid, `Restored fictional profile ${profileId} revision ${revision}`);
    return { profileId, restoredRevision: revision, replacedRevision: formerCurrent?.revision || null };
  }
  if (method === "POST" && /\/provider-events\/[^/]+\/release$/.test(path)) {
    const id = decodeURIComponent(path.split("/").at(-2) || "");
    const event = demoOperations.providerEvents.find((row) => row.id === id);
    if (!event || event.status !== "failed") throw new Error("Only a failed demo event can be released.");
    event.status = "released";
    event.lastError = null;
    addDemoAudit("provider_event.release", "providerEvent", id, "Released demo provider event");
    return { released: true };
  }
  return { ok: true };
}

function demoConfirmed(options, preview) {
  if (!preview || options.body?.previewId !== preview.previewId) throw new Error("Preview expired. Create a fresh preview.");
  if (options.body?.confirmationPhrase !== preview.confirmationPhrase) throw new Error("Confirmation phrase does not match.");
  return preview;
}

function addDemoAudit(action, targetType, targetId, summary) {
  demoAudit.entries.unshift({ id: `audit_demo_${crypto.randomUUID()}`, actorEmail: state.user.email, action, targetType, targetId, summary, createdAt: new Date().toISOString() });
}

async function loadView(view) {
  const revision = ++viewLoadRevision;
  state.view = view;
  appNode.innerHTML = shell(`<div class="loading">Loading ${escapeHtml(views[view])}…</div>`);
  bindShell();
  try {
    let data;
    if (view === "overview") data = await api(endpoints.overview);
    else if (view === "customers") {
      const filters = {...directory.filters};
      const params = new URLSearchParams(filters);
      if (directory.cursor) params.set("cursor", directory.cursor);
      const accountRequest = hasDirectoryFilters(filters) ? searchCustomers({
        filters,
        fetchPage: page => api(`/admin-api/v1/customers?${new URLSearchParams(page)}`),
        isCurrent: () => revision === viewLoadRevision && state.view === view,
        onProgress: ({scanned, matches}) => {
          const loading = appNode.querySelector('.loading');
          if (loading) loading.textContent = `Searching all records in this list… ${scanned} checked, ${matches} matches found.`;
        }
      }) : api(`/admin-api/v1/customers?${params}`);
      const [result, accounts] = await Promise.all([api(endpoints.secondPlatformRequests), accountRequest]);
      if (revision !== viewLoadRevision || state.view !== view) return;
      state.secondPlatformRequests = result.requests || [];
      directory.result = accounts;
    }
    else if (view === "imports") data = await api("/admin-api/v1/imports");
    else if(view==='stripe')data=await api(endpoints.stripe+(stripeMonth?'?month='+encodeURIComponent(stripeMonth):''));
    else if (["preorders", "steam", "vip", "contacts", "discounts", "sales", "experiments", "billing", "operations", "inventory", "audit", "settings"].includes(view)) data = await api(endpoints[view]);
    if (revision !== viewLoadRevision || state.view !== view) return;
    const preorderView=view==='preorders'?beyondOrders(data):null;
    const content = preorderView?preorderView.html:view==='stripe'?stripeHistory(data):view === "steam" ? renderSteamAttribution(data) : view === "vip" ? renderVip(data) : view === "contacts" ? renderContacts(data) : view === "experiments" ? renderExperiments(data) : (view === "discounts" || view === "sales") ? renderDiscountLinks(data,view === "sales") : view === "overview" ? renderOverview(data) : view === "customers" ? renderCustomers() : view === "billing" ? renderBilling(data) : view === "imports" ? renderImports(data) : view === "operations" ? renderOperations(data) : view === "inventory" ? renderInventory(data) : view === "audit" ? renderAudit(data) : renderSettings(data);
    appNode.innerHTML = shell(content); bindShell(); bindView();
    if(preorderView)document.getElementById('bp-download').onclick=preorderView.download;
    if(view==='stripe'){
      document.querySelector('#stripe-month').onchange=e=>{stripeMonth=e.target.value;loadView('stripe')};
      const filters=document.querySelectorAll('#stripe-history [data-channel]');
      const discount=document.querySelector('#stripe-discount');
      const applyFilters=()=>{
        const source=document.querySelector('#stripe-history [data-channel][aria-pressed="true"]').dataset.channel;
        let count=0;
        document.querySelectorAll('#stripe-history [data-origin]').forEach(row=>{
          row.hidden=(!!source&&row.dataset.origin!==source)||(!!discount.value&&row.dataset.discount!==discount.value);
          if(!row.hidden)count++;
        });
        document.querySelector('#no-sales').hidden=count>0;
        document.querySelector('#stripe-count').textContent=count+' payments';
      };
      discount.onchange=applyFilters;
      filters.forEach(button=>button.onclick=()=>{
        filters.forEach(b=>{b.classList.toggle('primary',b===button);b.setAttribute('aria-pressed',String(b===button))});
        applyFilters();
      });
    }
    if(view === "steam") bindSteamAttribution({api,toast,reload:()=>loadView(view)},data);
    if(view === "experiments") bindExperiments({api,toast,reload:()=>loadView(view)});
    if(view === "vip") bindVip({api,toast},data);
    if(view === "contacts") bindContacts({api,toast,reload:()=>loadView(view)});
    if (view === "discounts" || view === "sales") bindDiscountLinks({ api, toast, reload: () => loadView(view) });
    if (state.notice) {
      const notice = state.notice;
      state.notice = null;
      toast(notice.message, notice.error);
    }
  } catch (error) {
    if (revision !== viewLoadRevision || state.view !== view) return;
    appNode.innerHTML = shell(`<section class="error-state"><h2>Could not load ${escapeHtml(views[view])}</h2><p>${escapeHtml(error.message)}</p><button class="button secondary" data-view="overview">Return to overview</button></section>`);
    bindShell();
    toast(error.message, true);
  }
}

function bindShell() {
  document.querySelector('[data-action="sign-out"]')?.addEventListener("click", () => state.auth ? signOut(state.auth) : location.reload());
  document.querySelector(".mobile-menu")?.addEventListener("click", () => document.querySelector(".side-nav")?.classList.toggle("open"));
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => loadView(b.dataset.view)));
}

function formDialog({ title, copy, fields, confirmText, danger = false }) {
  return new Promise((resolve) => {
    const holder = document.createElement("div");
    const titleId = `dialog-${crypto.randomUUID()}`;
    holder.className = "modal-backdrop";
    holder.innerHTML = `<section class="confirm-modal form-modal" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
      <header class="dialog-header"><div><p class="section-kicker">REVIEW REQUIRED</p><h3 id="${titleId}">${escapeHtml(title)}</h3><p>${escapeHtml(copy)}</p></div></header>
      <form class="stack-form">${fields}<div class="dialog-actions"><button type="button" class="button secondary" data-close>Cancel</button><button class="button ${danger ? "danger" : "primary"}">${escapeHtml(confirmText)}</button></div></form>
    </section>`;
    let settled = false;
    const close = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeydown);
      holder.remove();
      resolve(value);
    };
    const onKeydown = (event) => { if (event.key === "Escape") close(null); };
    holder.querySelector("[data-close]").addEventListener("click", () => close(null));
    holder.querySelector("form").addEventListener("submit", (event) => { event.preventDefault(); close(new FormData(event.currentTarget)); });
    document.addEventListener("keydown", onKeydown);
    document.body.append(holder);
    holder.querySelector("input, select, textarea")?.focus();
  });
}

async function reason(message) {
  const data = await formDialog({
    title: "Record an audit reason",
    copy: message,
    fields: '<label>Reason<textarea name="reason" minlength="10" maxlength="500" required placeholder="Explain why this action is authorized."></textarea></label>',
    confirmText: "Continue",
    danger: true
  });
  return data ? String(data.get("reason")).trim() : null;
}
async function mutate(path, body, success) {
  try {
    await api(path, { method: "POST", body });
    state.notice = { message: success, error: false };
    return true;
  } catch (error) {
    state.notice = null;
    toast(error.message, true);
    return false;
  }
}

function bindView() {
  document.querySelector('[data-provision-adventurer]')?.addEventListener('click', async event => {
    const button=event.currentTarget;
    button.disabled=true;
    try {
      if(await mutate('/admin-api/v1/catalog/provision-adventurer',{},'Polyglot (Multiplatform) product and regional price created.'))await loadView('billing');
    }
    finally { button.disabled=false; }
  });
  document.querySelector('[data-test-order-email]')?.addEventListener('click',async(event)=>{const button=event.currentTarget;button.disabled=true;try{await mutate('/admin-api/v1/order-emails/test',{},'Test accepted by Google. Check jonathan@wonderlang.app for delivery.');}finally{button.disabled=false;}});
  document.querySelector("[data-deletion-list]")?.addEventListener("click", () => {
    const source = directory.filters.source === "deletions" ? "registered" : "deletions";
    directory.filters = { source, access: "all", cloud: "all", platform: "all", status: "all", q: "" };
    directory.cursor = null; directory.history = []; directory.resultPage = 0; state.customer = null;
    loadView("customers");
  });
  document.querySelector("#directory-filters")?.addEventListener("submit", event => {
    event.preventDefault(); directory.filters = Object.fromEntries(new FormData(event.currentTarget));
    directory.cursor = null; directory.history = []; directory.resultPage = 0; state.customer = null; loadView("customers");
  });
  document.querySelector("[data-directory-next]")?.addEventListener("click", () => {
    if (directory.result?.completeSearch) {
      if ((directory.resultPage + 1) * 100 >= directory.result.rows.length) return;
      directory.resultPage++; appNode.innerHTML = shell(renderCustomers()); bindShell(); bindView(); return;
    }
    if (!directory.result?.nextCursor) return;
    directory.history.push(directory.cursor); directory.cursor = directory.result.nextCursor; loadView("customers");
  });
  document.querySelector("[data-directory-prev]")?.addEventListener("click", () => {
    if (directory.result?.completeSearch) {
      if (!directory.resultPage) return;
      directory.resultPage--; appNode.innerHTML = shell(renderCustomers()); bindShell(); bindView(); return;
    }
    if (!directory.history.length) return;
    directory.cursor = directory.history.pop(); loadView("customers");
  });
  document.querySelectorAll("[data-revoke-pending-lifetime]").forEach(button => button.addEventListener("click", async () => {
    const email = button.dataset.revokePendingLifetime;
    const auditReason = await reason(`Revoke the pending Lifetime Pass for ${email}?`);
    if (!auditReason) return;
    button.disabled = true;
    if (await mutate("/admin-api/v1/pending-grants/revoke-lifetime", {email, reason: auditReason}, `Pending Lifetime Pass revoked for ${email}.`)) {
      await loadView("customers");
    } else {
      button.disabled = false;
    }
  }));
  document.querySelectorAll("[data-purchase-open]").forEach(button => button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const order = await api(`/admin-api/v1/website-purchases/${encodeURIComponent(button.dataset.purchaseOpen)}`);
      const holder = document.createElement("div");
      holder.className = "modal-backdrop";
      const emailLabels = {sent: "Sent - accepted by the sending mail server", sending: "Sending / awaiting confirmation", uncertain: "Delivery uncertain - check Workspace logs", retryable: "Send failed - retry pending", pending: "Queued", processing: "Processing", failed: "Failed", complete: "Job completed; email receipt unavailable", not_recorded: "No confirmation-email record"};
      holder.innerHTML = `<section class="confirm-modal form-modal" role="dialog" aria-modal="true" aria-label="Purchase details" style="max-height:85vh;overflow:auto;width:min(760px,95vw)"><h2>Purchase details</h2><p><strong>${escapeHtml(order.buyerEmail)}</strong></p>${table(["Order", "Details"], [["Product", order.product], ["Delivery", order.delivery === "steam" ? "Steam key" : order.delivery === "direct" ? "Direct download" : "Account access"], ["Learning language", order.learningLanguage || "All included languages"], ["Purchased", formatDate(order.purchasedAt)], ["Account", order.claimedByUid ? "Linked to an account" : "Not yet claimed - purchase recorded"], ["Payment", order.payment ? `${order.payment.status} - ${formatMoney(order.payment.amount, order.payment.currency)}` : "Unavailable"], ["Stripe payment", order.payment?.paymentIntentId || "-"], ["Checkout", order.sessionId]])}<h3>Assigned delivery</h3>${order.fulfillment.keys.length ? order.fulfillment.keys.map(key => deliveryValueHtml(key, order.delivery, escapeHtml)).join("") : "<p>No assignment found in the available records.</p>"}<p>Assignment record: ${escapeHtml(formatDate(order.fulfillment.recordedAt))}. This is the record timestamp, not necessarily the original allocation time.</p><h3>Confirmation email</h3>${table(["Email", "Details"], [["Status", emailLabels[order.email.state] || order.email.state], ["Sent", formatDate(order.email.sentAt)], ["Send started", formatDate(order.email.startedAt)], ["Language", order.email.locale || "-"], ["Attempts", order.email.attempts ?? "-"], ["Message ID", order.email.messageId || "-"]])}<p>Sent means the sending mail server accepted the message; inbox delivery and spam placement must be checked in Workspace email logs.</p>${order.warnings.map(w => `<p role="status">${escapeHtml(w)}</p>`).join("")}<button type="button" class="button secondary" data-close>Close</button></section>`;
      document.body.append(holder);
      const close = () => { holder.remove(); button.focus(); };
      holder.querySelector("[data-close]").onclick = close;
      holder.addEventListener("keydown", event => {
        if (event.key === "Escape") close();
        if (event.key !== "Tab") return;
        const controls = holder.querySelectorAll("a[href], button");
        const first = controls[0], last = controls[controls.length - 1];
        const boundary = event.shiftKey ? first : last;
        if (document.activeElement === boundary) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      });
      holder.querySelector("[data-close]").focus();
    } catch (error) { toast(error.message, true); }
    finally { button.disabled = false; }
  }));
  document.querySelectorAll("[data-directory-open]").forEach(button => button.addEventListener("click", async () => {
    button.disabled = true;
    try { state.customer = await api(`/admin-api/v1/customers/${encodeURIComponent(button.dataset.directoryOpen)}`); await loadView("customers"); document.querySelector("#customer-detail")?.scrollIntoView({ block: "start" }); }
    catch (error) { button.disabled = false; toast(error.message, true); }
  }));
  document.querySelectorAll("[data-second-platform-open]").forEach((button) => button.addEventListener("click", async () => {
    try {
      state.customer = await api(`/admin-api/v1/customers/${encodeURIComponent(button.dataset.secondPlatformOpen)}`);
      await loadView("customers");
    } catch (error) {
      toast(error.message, true);
    }
  }));
  document.querySelectorAll("[data-second-platform-decision]").forEach((button) => button.addEventListener("click", async () => {
    const decision = button.dataset.secondPlatformDecision;
    const requested = state.customer?.secondMobilePlatformRequest?.requestedPlatform === "ios" ? "iOS" : "Android";
    const auditReason = await reason(`${decision === "approve" ? "Why are you granting" : "Why are you declining"} this Premium customer's ${requested} request?`);
    if (!auditReason) return;
    const uid = button.dataset.requestUid;
    const success = decision === "approve" ? `${requested} permanent access granted.` : `${requested} request declined.`;
    if (await mutate(`/admin-api/v1/second-platform-requests/${encodeURIComponent(uid)}/${decision}`, { reason: auditReason }, success)) {
      state.customer = await api(`/admin-api/v1/customers/${encodeURIComponent(uid)}`);
      await loadView("customers");
    }
  }));
  document.querySelector("#customer-search")?.addEventListener("submit", async (event) => { event.preventDefault(); const q = new FormData(event.currentTarget).get("q"); try { state.customer = await api(`/admin-api/v1/customers/search?q=${encodeURIComponent(q)}`); await loadView("customers"); } catch (error) { toast(error.message, true); } });
  document.querySelectorAll("[data-reviewer-credentials]").forEach(button => button.addEventListener("click", async () => {
    const slot = button.dataset.reviewerCredentials;
    const holder = document.querySelector("#reviewer-credentials");
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (demo) throw new Error("Reviewer credentials are unavailable in the demo.");
      if (button.textContent === "Save existing password") {
        holder.innerHTML = `<form id="save-reviewer-password" class="stack-form"><strong>Save the existing ${escapeHtml(slot)} reviewer password</strong><p>This stores an encrypted copy for admin retrieval. It does not change the account’s password.</p><label>Existing password<input type="password" name="password" minlength="12" maxlength="128" required autocomplete="off"></label><button class="button primary">Save encrypted password</button></form>`;
        holder.querySelector("form").addEventListener("submit", async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const submit = form.querySelector("button");
          submit.disabled = true;
          try {
            await api(`/admin-api/v1/reviewers/${slot}/credentials`, { method: "POST", body: { password: String(new FormData(form).get("password")) } });
            form.reset();
            holder.textContent = "Password saved. Use Show credentials to retrieve it whenever needed.";
            button.textContent = "Show credentials";
          } catch (error) { submit.disabled = false; toast(error.message, true); }
        });
      } else {
        const result = await api(`/admin-api/v1/reviewers/${slot}/credentials`);
        holder.innerHTML = `<strong>${escapeHtml(slot === "apple" ? "Apple" : "Google Play")} reviewer credentials</strong><p>Email: <code>${escapeHtml(result.email)}</code></p><p>Password: <code>${escapeHtml(result.password)}</code></p><button type="button" class="button secondary" data-hide-reviewer-password>Hide credentials</button>`;
        holder.querySelector("[data-hide-reviewer-password]").addEventListener("click", () => { holder.replaceChildren(); });
      }
    } catch (error) { holder.textContent = error.message; }
    finally { button.disabled = false; }
  }));
  document.querySelectorAll("[data-create-reviewer]").forEach(button => button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (demo) throw new Error("Account creation is unavailable in the demo.");
      const result = await api("/admin-api/v1/reviewers", { method: "POST", body: { slot: button.dataset.createReviewer } });
      document.querySelector("#reviewer-credentials").innerHTML += `<strong>Created. These credentials are saved securely and can be revealed again from this page.</strong><p>Email: <code>${escapeHtml(result.email)}</code></p><p>Password: <code>${escapeHtml(result.password)}</code></p><p>Reviewer instructions: open https://wonderlang.app/account/ on the test device, choose Sign in with a password, then generate the game sign-in link and tap Open WonderLang. Enter the same email if asked.</p>`;
      button.textContent = "Created";
    } catch (error) { button.disabled = false; document.querySelector("#reviewer-credentials").textContent = error.message; }
  }));
  document.querySelector("#purchase-recovery-form")?.addEventListener("submit", async (event) => { event.preventDefault(); const button = event.currentTarget.querySelector("button"); if (button.disabled) return; button.disabled = true; const form = new FormData(event.currentTarget); try { if (await mutate(`/admin-api/v1/customers/${state.customer.user.uid}/reconcile-website-purchase`, { sessionId: form.get("sessionId"), reason: form.get("reason") }, "Original Stripe purchase linked and recorded in Admin Audit.")) { state.customer = await api(`/admin-api/v1/customers/${state.customer.user.uid}`); await loadView("customers"); } } finally { button.disabled = false; } });
  document.querySelector("#email-repair-form")?.addEventListener("submit", async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); const body = { email: f.get("email"), reason: f.get("reason") }; if (await mutate(`/admin-api/v1/customers/${state.customer.user.uid}/repair-email`, body, "Email repaired. Existing sessions were revoked; the player must sign in again.")) { state.customer = await api(`/admin-api/v1/customers/${state.customer.user.uid}`); loadView("customers"); } });
  bindCustomerSupport({api, escapeHtml});
  bindManualAccess({api,demo,onCustomer:customer=>{state.customer=customer;}});
  const grantForm=document.querySelector("#grant-form");
  const syncGrantPlatform=()=>{const hidden=grantForm.elements.product.value==="multiplatform_adventurer";grantForm.elements.mobilePlatform.disabled=hidden;grantForm.elements.mobilePlatform.closest("label").hidden=hidden;};
  grantForm?.elements.product.addEventListener("change",syncGrantPlatform);
  if(grantForm)syncGrantPlatform();
  grantForm?.addEventListener("submit", async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); const body = { product: f.get("product"), reason: f.get("reason"), ...(f.get("mobilePlatform")?{mobilePlatform:f.get("mobilePlatform")} : {}), ...(f.get("endsAt") ? { endsAt: new Date(f.get("endsAt")).toISOString() } : {}) }; if (await mutate(`/admin-api/v1/customers/${state.customer.user.uid}/grants`, body, "Access granted.")) { state.customer = await api(`/admin-api/v1/customers/${state.customer.user.uid}`); loadView("customers"); } });
  document.querySelectorAll("[data-keep-itch]").forEach(b=>b.onclick=async()=>{
    const uid=state.customer.user.uid,paymentId=b.dataset.keepItch;
    const r=await reason("Remove Lifetime Pass benefits and keep the original PC/Mac itch.io Polyglot download for "+state.customer.user.email+"? No further refund will be issued. Enter audit reason.");
    if(r&&await mutate("/admin-api/v1/grants/retain-itch-polyglot",{uid,paymentId,reason:r},"Retained itch.io Polyglot only.")){
      state.customer=await api("/admin-api/v1/customers/"+uid);
      loadView("customers");
    }
  });
  document.querySelectorAll("[data-revoke-grant]").forEach((b) => b.addEventListener("click", async () => { const r = await reason("Why are you revoking this manual grant?"); if (r && await mutate(`/admin-api/v1/grants/${b.dataset.revokeGrant}/revoke`, { reason: r }, "Grant revoked.")) { state.customer = await api(`/admin-api/v1/customers/${state.customer.user.uid}`); loadView("customers"); } }));
  document.querySelectorAll("[data-customer-action]").forEach((b) => b.addEventListener("click", async () => {
    const action = b.dataset.customerAction;
    const { uid, email } = state.customer.user;
    const question = action === "sessions" ? "Why are you revoking all sessions?" : action === "cancel-deletion" ? `Confirm the owner of ${email || uid} requested recovery. Why are you canceling deletion and restoring sign-in?` : `Why are you ${state.customer.user.disabled ? "enabling" : "disabling"} this account?`;
    const r = await reason(question); if (!r) return;
    const path = action === "sessions" ? "revoke-sessions" : action === "cancel-deletion" ? "cancel-deletion" : "access";
    if (state.customer?.user.uid !== uid || state.view !== "customers") return;
    const body = action === "access" ? { reason: r, disabled: !state.customer.user.disabled } : { reason: r };
    if (await mutate(`/admin-api/v1/customers/${uid}/${path}`, body, action === "cancel-deletion" ? "Deletion canceled and account re-enabled." : "Account security updated.")) { state.customer = await api(`/admin-api/v1/customers/${state.customer.user.uid}`); loadView("customers"); }
  }));
  document.querySelectorAll("[data-refund]").forEach((b) => b.addEventListener("click", () => refundFlow(b)));
  document.querySelector("#price-form")?.addEventListener("submit", priceFlow);
  for(const eventName of ['input','change'])document.querySelector('#price-form')?.addEventListener(eventName,()=>document.querySelector('#price-preview').replaceChildren());
  document.querySelector('#price-mode')?.addEventListener('change',event=>{
    const percent=event.target.value==='percent';
    document.querySelector('#price-amount-fields').hidden=percent;
    document.querySelector('#price-percent-field').hidden=!percent;
    for(const name of ['amount','currency']){const input=document.querySelector(`#price-form [name="${name}"]`);input.disabled=percent;input.required=!percent;}
    const input=document.querySelector('#price-form [name="percentChange"]');input.disabled=!percent;input.required=percent;
    document.querySelector('#price-preview').replaceChildren();
  });
  document.querySelector("#import-form")?.addEventListener("submit", importFlow);
  document.querySelectorAll("[data-resume-import]").forEach(button => button.addEventListener("click", () => {
    const job = state.importJobs.find(j => j.previewId === button.dataset.resumeImport);
    if (job.started) startImport(job.previewId, job.confirmationPhrase);
    else showImportConfirmation(job);
  }));
  document.querySelector("#import-file")?.addEventListener("change", async (event) => { const file = event.target.files?.[0]; if (file) document.querySelector('[name="csv"]').value = await file.text(); });
  document.querySelector('[data-action="download-template"]')?.addEventListener("click", downloadTemplate);
  document.querySelector("[data-run-stripe-diagnostic]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      state.stripeDiagnostic = await api("/admin-api/v1/diagnostics/stripe-catalog");
      state.notice = { message: state.stripeDiagnostic.passed ? "Stripe catalog diagnostic passed." : "Stripe catalog diagnostic found issues.", error: !state.stripeDiagnostic.passed };
      await loadView("settings");
    } catch (error) {
      button.disabled = false;
      toast(error.message, true);
    }
  });
  document.querySelector("[data-run-google-play-diagnostic]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      state.googlePlayDiagnostic = await api("/admin-api/v1/diagnostics/google-play-catalog");
      state.notice = { message: state.googlePlayDiagnostic.passed ? "Google Play catalog diagnostic passed." : "Google Play catalog diagnostic found issues.", error: !state.googlePlayDiagnostic.passed };
      await loadView("settings");
    } catch (error) {
      button.disabled = false;
      toast(error.message, true);
    }
  });
  document.querySelector("[data-run-firebase-auth-diagnostic]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      state.firebaseAuthDiagnostic = await api("/admin-api/v1/diagnostics/firebase-authentication");
      state.notice = { message: state.firebaseAuthDiagnostic.passed ? "Firebase Authentication diagnostic passed." : "Firebase Authentication diagnostic found issues.", error: !state.firebaseAuthDiagnostic.passed };
      await loadView("settings");
    } catch (error) {
      button.disabled = false;
      toast(error.message, true);
    }
  });
  document.querySelector("[data-run-apple-catalog-diagnostic]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      state.appleCatalogDiagnostic = await api("/admin-api/v1/diagnostics/apple-catalog");
      state.notice = { message: state.appleCatalogDiagnostic.passed ? "Apple catalog diagnostic passed." : "Apple catalog diagnostic found issues.", error: !state.appleCatalogDiagnostic.passed };
      await loadView("settings");
    } catch (error) {
      button.disabled = false;
      toast(error.message, true);
    }
  });
  document.querySelectorAll("[data-retry-job]").forEach((b) => b.addEventListener("click", async () => { const r = await reason("Why should this terminal job be retried?"); if (r && await mutate(`/admin-api/v1/outbox/${b.dataset.retryJob}/retry`, { reason: r }, "Job queued for retry.")) loadView("operations"); }));
  document.querySelectorAll("[data-retry-cleanup]").forEach((b) => b.addEventListener("click", async () => { const r = await reason("Why should this failed cloud-save cleanup be retried?"); if (r && await mutate(`/admin-api/v1/cloud-save-cleanup/${b.dataset.retryCleanup}/retry`, { reason: r }, "Cloud-save cleanup queued for retry.")) loadView("operations"); }));
  document.querySelectorAll("[data-download-profile]").forEach((button) => button.addEventListener("click", async () => {
    const supportReason = await reason("Why do you need to download this customer's complete cloud-save profile?");
    if (!supportReason) return;
    button.disabled = true;
    try {
      const result = await api(`/admin-api/v1/customers/${encodeURIComponent(state.customer.user.uid)}/cloud-save-profiles/${encodeURIComponent(button.dataset.downloadProfile)}/download`, { method: "POST", body: { reason: supportReason } });
      let profileBlob;
      if (demo && result.demoPayload) profileBlob = new Blob([JSON.stringify(result.demoPayload)], { type: "application/json" });
      else {
        if (!result.downloadUrl) throw new Error("The private cloud-profile download URL is unavailable.");
        const response = await fetch(result.downloadUrl);
        if (!response.ok) throw new Error(`Cloud-profile download failed (${response.status}).`);
        profileBlob = await response.blob();
      }
      const objectUrl = URL.createObjectURL(profileBlob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = result.filename || "wonderlang-profile.json";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      toast("Complete cloud-save profile downloaded and recorded in Admin Audit.");
    } catch (error) { toast(error.message, true); }
    finally { button.disabled = false; }
  }));
  document.querySelectorAll("[data-restore-profile]").forEach((button) => button.addEventListener("click", async () => {
    const uid = state.customer.user.uid;
    const profileId = String(button.dataset.restoreProfile || "");
    const revision = String(button.dataset.restoreRevision || "");
    const confirmationPhrase = `RESTORE ${profileId} ${revision}`;
    const data = await formDialog({
      title: "Restore a previous complete profile",
      copy: "This changes the active cloud version. The current version is retained so the operation can be reversed.",
      fields: `<label>Support reason<textarea name="reason" minlength="10" maxlength="500" required placeholder="Explain why this restoration is authorized."></textarea></label><p>Type <code>${escapeHtml(confirmationPhrase)}</code> to confirm.</p><label>Confirmation phrase<input name="confirmationPhrase" required autocomplete="off"></label>`,
      confirmText: "Restore previous profile",
      danger: true
    });
    if (!data) return;
    const supportReason = String(data.get("reason") || "").trim();
    const typedPhrase = String(data.get("confirmationPhrase") || "").trim();
    const path = `/admin-api/v1/customers/${encodeURIComponent(uid)}/cloud-save-profiles/${encodeURIComponent(profileId)}/revisions/${encodeURIComponent(revision)}/restore`;
    if (await mutate(path, { reason: supportReason, confirmationPhrase: typedPhrase }, "Previous profile version restored and recorded in Admin Audit.")) {
      state.customer = await api(`/admin-api/v1/customers/${encodeURIComponent(uid)}`);
      await loadView("customers");
    }
  }));
  document.querySelectorAll("[data-release-event]").forEach((b) => b.addEventListener("click", async () => { const r = await reason("Why should this event be released for provider redelivery?"); if (r && await mutate(`/admin-api/v1/provider-events/${b.dataset.releaseEvent}/release`, { reason: r }, "Event released.")) loadView("operations"); }));
}

async function priceFlow(event) {
 event.preventDefault();
 const form=event.currentTarget,f=new FormData(form),button=form.querySelector('button');button.disabled=true;
 try {
  const currency=String(f.get('currency')||'USD').toUpperCase();
  const body=f.get('mode')==='percent'?{kind:f.get('kind'),percentChange:Number(f.get('percentChange'))}:{kind:f.get('kind'),currency,unitAmount:minorAmount(currency,f.get('amount'))};
  const p=await api('/admin-api/v1/catalog/price-preview',{method:'POST',body});state.previews.price=p;
  document.querySelector('#price-preview').innerHTML=table(['Currency','Current price','New price','Difference'],(p.changes||[]).map(c=>{const delta=minorAmount(c.currency,c.after)-minorAmount(c.currency,c.before);return [c.currency,formatMoney(minorAmount(c.currency,c.before),c.currency),formatMoney(minorAmount(c.currency,c.after),c.currency),(delta>0?'+':'')+formatMoney(delta,c.currency)]}))+confirmPanel('Price preview',p.warning,p.confirmationPhrase,'confirm-price');
  document.querySelector('#confirm-price').addEventListener('submit',async e=>{e.preventDefault();const phrase=new FormData(e.currentTarget).get('phrase');if(await mutate('/admin-api/v1/catalog/price-commit',{previewId:p.previewId,confirmationPhrase:phrase},'Prices changed for new checkouts.'))loadView('billing');});
 }catch(error){toast(error.message,true);}finally{button.disabled=false;}
}

async function refundFlow(button) {
  const currencyCode = String(button.dataset.currency || "USD").toUpperCase();
  const currency = escapeHtml(currencyCode);
  const zeroDecimal = ZERO_DECIMAL_CURRENCIES.has(currencyCode);
  const maximum = majorAmount(currencyCode, Number(button.dataset.amount));
  const data = await formDialog({
    title: "Prepare a Stripe refund",
    copy: `Review the amount and reason. The maximum shown is ${maximum} ${currencyCode}; leave amount blank to refund all remaining funds.`,
    fields: `<label>Amount (${currency})<input name="amount" type="number" inputmode="decimal" min="${zeroDecimal ? "1" : "0.01"}" max="${maximum}" step="${zeroDecimal ? "1" : "0.01"}" placeholder="All remaining funds"></label>
      <label>Stripe reason<select name="reason"><option value="requested_by_customer">Requested by customer</option><option value="duplicate">Duplicate</option><option value="fraudulent">Fraudulent</option></select></label>
      <label>Audit note<textarea name="note" minlength="10" maxlength="500" required placeholder="Explain why this refund is authorized."></textarea></label>`,
    confirmText: "Preview refund",
    danger: true
  });
  if (!data) return;
  const amountText = String(data.get("amount") || "").trim();
  const note = String(data.get("note") || "").trim();
  const refundReason = String(data.get("reason") || "requested_by_customer");
  try { const p = await api("/admin-api/v1/refunds/preview", { method: "POST", body: { uid: state.customer.user.uid, paymentIntentId: button.dataset.refund, websitePayment: button.dataset.websitePayment === "true", ...(amountText ? { amount: minorAmount(currencyCode, amountText) } : {}), reason: refundReason, note } }); state.previews.refund = p; const holder = document.createElement("div"); holder.className = "modal-backdrop"; holder.innerHTML = `<div class="confirm-modal">${confirmPanel("Refund preview", (p.warnings || []).join(" "), p.confirmationPhrase, "confirm-refund")}<button class="button secondary" data-close>Cancel</button></div>`; document.body.append(holder); holder.querySelector("[data-close]").addEventListener("click", () => holder.remove()); holder.querySelector("#confirm-refund").addEventListener("submit", async (e) => { e.preventDefault(); const phrase = new FormData(e.currentTarget).get("phrase"); if (await mutate("/admin-api/v1/refunds/commit", { previewId: p.previewId, confirmationPhrase: phrase }, "Refund submitted to Stripe.")) { holder.remove(); state.customer = await api(`/admin-api/v1/customers/${state.customer.user.uid}`); loadView("customers"); } }); } catch (error) { toast(error.message, true); }
}
function confirmPanel(title, warning, phrase, id) { return `<div class="confirmation"><h4>${escapeHtml(title)}</h4><p>${escapeHtml(warning)}</p><code>${escapeHtml(phrase)}</code><form id="${id}" class="stack-form"><label>Type the phrase exactly<input name="phrase" required autocomplete="off"></label><button class="button danger">Confirm action</button></form></div>`; }
function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim()); if (lines.length < 2) throw new Error("CSV needs a header and at least one data row.");
  const cells = (line) => { const out = []; let value = "", quoted = false; for (let i = 0; i < line.length; i += 1) { const c = line[i]; if (c === '"' && quoted && line[i + 1] === '"') { value += '"'; i += 1; } else if (c === '"') quoted = !quoted; else if (c === "," && !quoted) { out.push(value.trim()); value = ""; } else value += c; } out.push(value.trim()); return out; };
  const headers = cells(lines[0]); const required = ["email", "kind", "externalId", "mobilePlatform", "startsAt", "endsAt", "note"]; if (required.some((h) => !headers.includes(h))) throw new Error(`CSV header must include: ${required.join(", ")}.`);
  return lines.slice(1).map((line) => { const values = cells(line); return Object.fromEntries(headers.map((h, i) => [h, values[i] || undefined])); }).map((r) => ({ email: r.email, kind: r.kind, externalId: r.externalId, note: r.note, ...(r.mobilePlatform ? { mobilePlatform: r.mobilePlatform } : {}), ...(r.startsAt ? { startsAt: new Date(r.startsAt).toISOString() } : {}), ...(r.endsAt ? { endsAt: new Date(r.endsAt).toISOString() } : {}) }));
}
let activeImport = null;
function showImportConfirmation(p) {
  if (activeImport) return toast("An import is already running. Its progress is being saved.", true);
  const holder = document.querySelector("#import-preview");
  holder.innerHTML = `${p.summary ? `<div class="preview-summary">${Object.entries(p.summary).map(([k,v]) => `<div><span>${escapeHtml(k)}</span><strong>${Number(v)}</strong></div>`).join("")}</div>` : `<p>${Number(p.records)} saved records are ready for confirmation.</p>`}${confirmPanel("Import is ready", (p.warnings || []).join(" "), p.confirmationPhrase, "confirm-import")}`;
  holder.querySelector("#confirm-import").addEventListener("submit", e => {
    e.preventDefault();
    const phrase = new FormData(e.currentTarget).get("phrase");
    if (phrase.trim() !== p.confirmationPhrase) return toast("The confirmation phrase does not match.", true);
    startImport(p.previewId, phrase);
  });
}
async function startImport(previewId, confirmationPhrase) {
  if (activeImport) return toast("An import is already running. Its progress is being saved.", true);
  activeImport = previewId;
  const renderProgress = p => {
    const holder = document.querySelector("#import-progress");
    if (holder) holder.innerHTML = `<p><strong>${Number(p.processed)} / ${Number(p.records)} records processed</strong> — ${Number(p.applied)} applied to accounts; ${Number(p.pending)} awaiting first sign-in.</p><progress max="${Number(p.records)}" value="${Number(p.processed)}" style="width:100%"></progress><p>${p.busy ? "Waiting for the previous request to finish safely…" : "Keep this page open to continue. You can resume later without uploading the file again."}</p>`;
  };
  document.querySelector("#import-preview")?.replaceChildren();
  document.querySelectorAll("[data-resume-import], #import-form button").forEach(b => b.disabled = true);
  try {
    const result = await runImportBatches({ api, previewId, confirmationPhrase, onProgress: renderProgress });
    state.notice = { message: `Import completed: ${result.records} records — ${result.applied} applied to accounts, ${result.pending} awaiting first sign-in.`, error: false };
  } catch (error) {
    state.notice = { message: `Import paused: ${error.message} Completed rows are saved. Use Resume import; do not upload the file again.`, error: true };
  } finally {
    activeImport = null;
    if (state.view === "imports") await loadView("imports");
    else toast(state.notice.message, state.notice.error);
  }
}
async function importFlow(event) {
  event.preventDefault();
  if (activeImport) return toast("Wait for the current import to finish.", true);
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  try {
    const rows = parseCsv(new FormData(event.currentTarget).get("csv"));
    const p = await api("/admin-api/v1/imports/preview", { method: "POST", body: { rows } });
    state.previews.import = p;
    if (state.view === "imports") showImportConfirmation(p);
    toast("Import preview ready.");
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; }
}
function downloadTemplate() { const csv = "email,kind,externalId,mobilePlatform,startsAt,endsAt,note\nperson@example.com,mobile_polyglot_permanent,order_123,android,,,Historical permanent purchase\n"; const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); const a = document.createElement("a"); a.href = url; a.download = "wonderlang-import-template.csv"; a.click(); URL.revokeObjectURL(url); }

function signInScreen(message = "Sign in with an approved WonderLang administrator account.") {
  appNode.innerHTML = `<main class="sign-in-page"><section class="sign-in-card"><span class="brand-mark large">W</span><p class="eyebrow">WONDERLANG OPERATIONS</p><h1>Run the business<br>without the busywork.</h1><p>${escapeHtml(message)}</p><div class="sign-in-actions"><button data-provider="google">Continue with Google</button><button class="apple" data-provider="apple">Continue with Apple</button></div><small>Access requires a server-verified Firebase administrator claim. Signing in alone never grants access.</small></section></main>`;
  document.querySelector('[data-provider="google"]')?.addEventListener("click", () => { const provider = new GoogleAuthProvider(); provider.addScope("email"); provider.addScope("profile"); providerSignIn(provider); });
  document.querySelector('[data-provider="apple"]')?.addEventListener("click", () => { const provider = new OAuthProvider("apple.com"); provider.addScope("email"); provider.addScope("name"); providerSignIn(provider); });
}
async function providerSignIn(provider) { try { await signInWithPopup(state.auth, provider); } catch (error) { if (["auth/popup-blocked", "auth/cancelled-popup-request", "auth/operation-not-supported-in-this-environment"].includes(error?.code)) return signInWithRedirect(state.auth, provider); signInScreen(error?.message || "Sign-in failed."); } }
async function start() {
  if (demo) return loadView("overview"); signInScreen("Loading secure sign-in…");
  try {
    const response = await fetch("/api/v1/config");
    if (!response.ok) throw new Error("The account service is not configured yet.");
    state.config = await response.json();
    // Firebase persistence is keyed by app name. Never share the customer
    // session: rejecting a non-admin must not sign them out of the game/account.
    const firebaseApp = initializeApp(state.config.firebase, "wonderlang-operations");
    if (state.config.appCheck?.recaptchaEnterpriseSiteKey) state.appCheck = initializeAppCheck(firebaseApp, { provider: new ReCaptchaEnterpriseProvider(state.config.appCheck.recaptchaEnterpriseSiteKey), isTokenAutoRefreshEnabled: true });
    state.auth = getAuth(firebaseApp);
    await getRedirectResult(state.auth).catch(() => undefined);
    onAuthStateChanged(state.auth, async (user) => {
      if (!user) { state.user = null; return signInScreen(); }
      state.user = user;
      try { await api("/admin-api/v1/session"); loadView("overview"); }
      catch (error) {
        state.user = null;
        signInScreen(error?.message || "This account is not an administrator.");
      }
    });
  } catch (error) { signInScreen(error?.message || "The operations service is unavailable."); }
}
start();
