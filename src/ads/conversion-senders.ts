import { metaConversionEnv, tiktokConversionEnv } from "../config/env.js";

interface ConversionPayload {
  experimentId?: string;
  variant?: string;
  eventName: "CompleteRegistration" | "InitiateCheckout" | "Purchase" | "Subscribe" | "StartTrial" | "SteamPurchaseEstimate";
  actionSource?: "website" | "other";
  modelScore?: number;
  modelVersion?: string;
  timePrecision?: string;
  reportId?: string;
  eventId: string;
  eventTime: number;
  eventSourceUrl: string;
  emailSha256?: string;
  ipAddress?: string;
  userAgent?: string;
  fbp?: string;
  fbc?: string;
  ttclid?: string;
  ttp?: string;
  value: number;
  currency: string;
  product: string;
  conversionKind?: string;
}

function asConversion(payload: Record<string, unknown>): ConversionPayload {
  return payload as unknown as ConversionPayload;
}

export async function sendMetaConversion(raw: Record<string, unknown>): Promise<Record<string,unknown>> {
  if(raw.conversionKind==='steam_modelled_purchase'){
    const {firestore}=await import('../infrastructure/firebase.js');const db=firestore();
    const [click,withdrawal]=await Promise.all([db.doc('steamClicks/'+String(raw.steamClickId)).get(),db.doc('steamWithdrawals/'+String(raw.steamVisitorHash)).get()]);
    const createdAt=Date.parse(String(click.data()?.createdAt||''));
    if(!click.exists||click.data()?.consent!==true||withdrawal.exists||!Number.isFinite(createdAt)||createdAt<Date.now()-30*86400000)return {provider:'meta',eventsReceived:0,skipped:true,reason:'Steam measurement consent withdrawn or expired'};
    if(!Number.isInteger(raw.eventTime)||Number(raw.eventTime)>Date.now()/1000||Number(raw.eventTime)<Date.now()/1000-7*86400)return {provider:'meta',eventsReceived:0,skipped:true,reason:'Steam event time is outside the delivery window'};
  }
  const configuration = metaConversionEnv();
  const pixel = configuration.META_PIXEL_ID;
  const token = configuration.META_ACCESS_TOKEN;
  const event = asConversion(raw);
  const site = event.eventSourceUrl?.startsWith('https://wonderlang.app/');
  const age = Date.now()-Number(event.fbc?.split('.')[2]);
  const userData: Record<string, unknown> = {
    ...(event.emailSha256 ? { em: [event.emailSha256] } : {}),
    ...(event.ipAddress ? { client_ip_address: event.ipAddress } : {}),
    ...(event.userAgent ? { client_user_agent: event.userAgent } : {}),
    ...(event.fbp ? { fbp: event.fbp } : {}),
    ...(event.fbc && (!site || (age>=0 && age<90*86400000)) ? { fbc: event.fbc } : {})
  };
  const response = await fetch(`https://graph.facebook.com/${configuration.META_GRAPH_API_VERSION}/${pixel}/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      access_token: token,
      ...(configuration.META_TEST_EVENT_CODE ? { test_event_code: configuration.META_TEST_EVENT_CODE } : {}),
      data: [{
        event_name: event.eventName,
        event_time: event.eventTime,
        event_id: event.eventId,
        action_source: event.actionSource ?? "website",
        event_source_url: event.eventSourceUrl,
        user_data: userData,
        custom_data: {
          ...(event.experimentId && (event.variant==='A'||event.variant==='B') ?
            {experiment_id:event.experimentId,ab_variant:event.variant} : {}),
          ...(event.eventName==='CompleteRegistration' ? {content_name:'WonderLang demo'} : {
            currency: event.currency,
            value: event.value,
            content_ids: [event.product],
            content_type: "product"
          }),
          ...(event.conversionKind ? {conversion_kind:event.conversionKind} : {}),
          ...(event.modelVersion ? {attribution_model:event.modelVersion,model_score:event.modelScore,time_precision:event.timePrecision,steam_report_id:event.reportId,modelled:true} : {})
        }
      }]
    }),
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) throw new Error(`Meta conversion failed (${response.status}).`);
  const result = await response.json() as { events_received?: number; error?: unknown };
  if (result.error || result.events_received !== 1) throw new Error("Meta did not acknowledge the conversion.");
  return {provider:'meta',eventsReceived:1,pixelId:pixel,eventId:event.eventId,eventName:event.eventName,
    acceptedAt:new Date().toISOString(),matchFields:Object.keys(userData),testEvent:Boolean(configuration.META_TEST_EVENT_CODE)};
}

export async function sendTikTokConversion(raw: Record<string, unknown>): Promise<void> {
  const configuration = tiktokConversionEnv();
  const pixel = configuration.TIKTOK_PIXEL_ID;
  const token = configuration.TIKTOK_ACCESS_TOKEN;
  const event = asConversion(raw);
  const response = await fetch("https://business-api.tiktok.com/open_api/v1.3/event/track/", {
    method: "POST",
    headers: {
      "Access-Token": token,
      "content-type": "application/json",
      accept: "application/json"
    },
    body: JSON.stringify({
      event_source: "web",
      event_source_id: pixel,
      ...(configuration.TIKTOK_TEST_EVENT_CODE ? { test_event_code: configuration.TIKTOK_TEST_EVENT_CODE } : {}),
      data: [{
        event: event.eventName,
        event_time: event.eventTime,
        event_id: event.eventId,
        page: { url: event.eventSourceUrl },
        user: {
          ...(event.emailSha256 ? { email: [event.emailSha256] } : {}),
          ...(event.ipAddress ? { ip: event.ipAddress } : {}),
          ...(event.userAgent ? { user_agent: event.userAgent } : {}),
          ...(event.ttclid ? { ttclid: event.ttclid } : {}),
          ...(event.ttp ? { ttp: event.ttp } : {})
        },
        properties: {
          currency: event.currency,
          value: event.value,
          contents: [{
            content_id: event.product,
            content_name: event.product,
            content_type: "product",
            quantity: 1,
            price: event.value
          }],
          content_type: "product",
          quantity: 1,
          price: event.value
        }
      }]
    }),
    signal: AbortSignal.timeout(20_000)
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`TikTok conversion failed (${response.status}).`);
  const parsed = JSON.parse(body) as { code?: number; message?: string };
  if (parsed.code !== 0) throw new Error(`TikTok conversion rejected (${parsed.code ?? "missing_code"}).`);
}
