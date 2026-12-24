import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvironmentForTests } from "../src/config/env.js";
import { sendMetaConversion, sendTikTokConversion } from "../src/ads/conversion-senders.js";

const retrieve = vi.hoisted(()=>vi.fn());
vi.mock("../src/providers/stripe/website-config.js",()=>({websiteStripeClient:()=>({checkout:{sessions:{retrieve}}})}));
const original = { ...process.env };
const payload = {
  eventName: "Purchase",
  eventId: "cs_conversion",
  eventTime: 1_787_659_200,
  eventSourceUrl: "https://wonderlang.net/account/",
  emailSha256: "a".repeat(64),
  ipAddress: "192.0.2.10",
  userAgent: "WonderLang Test Browser",
  fbp: "fb.1.test",
  fbc: "fb.1.click",
  ttclid: "tiktok-click-test",
  ttp: "tiktok-cookie-test",
  value: 59.99,
  currency: "USD",
  product: "premium_lifetime_pass"
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(process.env, {
    META_PIXEL_ID: "meta-pixel-test",
    META_ACCESS_TOKEN: "meta-token-test",
    META_GRAPH_API_VERSION: "v23.0",
    META_TEST_EVENT_CODE: "META_TEST_CODE",
    TIKTOK_PIXEL_ID: "tiktok-pixel-test",
    TIKTOK_ACCESS_TOKEN: "tiktok-token-test",
    TIKTOK_TEST_EVENT_CODE: "TIKTOK_TEST_CODE"
  });
  resetEnvironmentForTests();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  process.env = { ...original };
  resetEnvironmentForTests();
  vi.unstubAllGlobals();
});

describe("advertising conversion delivery", () => {
  it("sends matching stable event IDs and privacy-reduced user data to Meta and TikTok", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('{"events_received":1}', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, message: "OK" }), { status: 200 }));

    const receipt = await sendMetaConversion(payload);
    expect(receipt).toMatchObject({provider:"meta",eventsReceived:1,eventId:payload.eventId,testEvent:true,sentValue:59.99,sentCurrency:"USD",valueSource:"stripe_checkout"});
    expect(JSON.stringify(receipt)).not.toContain(payload.emailSha256);
    expect(JSON.stringify(receipt)).not.toContain(payload.ipAddress);
    await sendTikTokConversion(payload);

    expect(fetch).toHaveBeenCalledTimes(2);
    const [metaUrl, metaOptions] = vi.mocked(fetch).mock.calls[0] ?? [];
    expect(metaUrl).toBe("https://graph.facebook.com/v23.0/meta-pixel-test/events");
    const metaBody = JSON.parse(String(metaOptions?.body));
    expect(metaBody).toMatchObject({
      access_token: "meta-token-test",
      test_event_code: "META_TEST_CODE",
      data: [{
        event_name: "Purchase",
        event_time: payload.eventTime,
        event_id: "cs_conversion",
        action_source: "website",
        event_source_url: payload.eventSourceUrl,
        user_data: {
          em: [payload.emailSha256],
          client_ip_address: payload.ipAddress,
          client_user_agent: payload.userAgent,
          fbp: payload.fbp,
          fbc: payload.fbc
        },
        custom_data: {
          currency: "USD",
          value: 59.99,
          content_ids: ["premium_lifetime_pass"],
          content_type: "product"
        }
      }]
    });

    const [tiktokUrl, tiktokOptions] = vi.mocked(fetch).mock.calls[1] ?? [];
    expect(tiktokUrl).toBe("https://business-api.tiktok.com/open_api/v1.3/event/track/");
    expect(new Headers(tiktokOptions?.headers).get("access-token")).toBe("tiktok-token-test");
    const tiktokBody = JSON.parse(String(tiktokOptions?.body));
    expect(tiktokBody).toMatchObject({
      event_source: "web",
      event_source_id: "tiktok-pixel-test",
      test_event_code: "TIKTOK_TEST_CODE",
      data: [{
        event: "Purchase",
        event_time: payload.eventTime,
        event_id: "cs_conversion",
        page: { url: payload.eventSourceUrl },
        user: {
          email: [payload.emailSha256],
          ip: payload.ipAddress,
          user_agent: payload.userAgent,
          ttclid: payload.ttclid,
          ttp: payload.ttp
        },
        properties: {
          currency: "USD",
          value: 59.99,
          content_type: "product",
          quantity: 1,
          price: 59.99
        }
      }]
    });
    expect(JSON.stringify(metaBody)).not.toContain("@example.com");
    expect(JSON.stringify(tiktokBody)).not.toContain("@example.com");
  });

  it("keeps provider response bodies out of operational errors", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("private Meta diagnostic", { status: 503 }));
    const metaError = await sendMetaConversion(payload).then(() => undefined, (error: unknown) => error as Error);
    expect(metaError?.message).toBe("Meta conversion failed (503).");
    expect(metaError?.message).not.toContain("private Meta diagnostic");

    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ code: 40002, message: "private TikTok diagnostic" }), { status: 200 }));
    const tiktokError = await sendTikTokConversion(payload).then(() => undefined, (error: unknown) => error as Error);
    expect(tiktokError?.message).toBe("TikTok conversion rejected (40002).");
    expect(tiktokError?.message).not.toContain("private TikTok diagnostic");
  });
});

it.each(['CompleteRegistration','InitiateCheckout','Purchase'])('sends variant fields and drops expired app click identifiers for %s',async eventName=>{
 vi.mocked(fetch).mockResolvedValue(Response.json({events_received:1}));
 await sendMetaConversion({...payload,eventName,eventSourceUrl:'https://wonderlang.app/shop/',experimentId:'exp',variant:'B',fbc:'fb.1.1234567890000.old'});
 const e=JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]!.body)).data[0];
 expect(e.user_data.fbc).toBeUndefined();
 expect(e.custom_data).toMatchObject({experiment_id:'exp',ab_variant:'B'});
 if(eventName==='CompleteRegistration')expect(e.custom_data.value).toBeUndefined();
 else expect(e.custom_data).toMatchObject({currency:'USD',value:59.99});
});

it("restores an incomplete Stripe amount and keeps the original event ID",async()=>{
  const id="cs_live_recovery";
  retrieve.mockResolvedValueOnce({id,livemode:true,status:"complete",mode:"payment",payment_status:"paid",currency:"myr",amount_total:10774});
  vi.mocked(fetch).mockResolvedValueOnce(new Response('{"events_received":1}',{status:200}));
  const receipt=await sendMetaConversion({...payload,eventId:id,value:0,recoverStripePrice:true});
  expect(retrieve).toHaveBeenCalledWith(id);
  expect(receipt).toMatchObject({sentValue:107.74,sentCurrency:"MYR",eventId:id});
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body)).data[0]).toMatchObject({event_id:id,custom_data:{value:107.74,currency:"MYR"}});
});
it("does not submit invalid paid purchases, even if the lookup has a price but the session is unpaid",async()=>{
  for (const fields of [{value:0},{value:NaN},{currency:undefined},{currency:""}])
    await expect(sendMetaConversion({...payload,...fields})).rejects.toThrow("Missing paid");
  retrieve.mockResolvedValueOnce({id:"cs_live_bad",livemode:true,status:"complete",mode:"payment",payment_status:"unpaid",currency:"usd",amount_total:100});
  await expect(sendMetaConversion({...payload,eventId:"cs_live_bad",recoverStripePrice:true})).rejects.toThrow("Cannot verify");
  expect(fetch).not.toHaveBeenCalled();
});
