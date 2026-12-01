import { afterEach, expect, it, vi } from "vitest";
import type { Auth } from "firebase-admin/auth";
import { requestAccountVerification } from "../src/email/account-verification.js";

const {sendMail} = vi.hoisted(() => ({sendMail:vi.fn()}));
vi.mock("../src/email/transport.js", () => ({confirmationTransport:() => ({sendMail})}));
afterEach(() => {vi.unstubAllEnvs(); vi.clearAllMocks();});

it("delivers only to the live account mailbox and never returns the action link", async () => {
  vi.stubEnv("ORDER_EMAILS_ENABLED","true");
  vi.stubEnv("ORDER_EMAIL_SMTP_PASSWORD","test");
  const auth = {getUser:vi.fn().mockResolvedValue({email:"buyer@example.com"}),generateEmailVerificationLink:vi.fn().mockResolvedValue("private-action-link")};
  sendMail.mockResolvedValue({accepted:["buyer@example.com"]});
  const result = await requestAccountVerification(auth as unknown as Auth,"original","fr");
  expect(auth.getUser).toHaveBeenCalledWith("original");
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({to:"buyer@example.com",subject:expect.stringContaining("Vérifiez"),text:expect.stringContaining("private-action-link")}));
  expect(result).toEqual({delivery:"sent"});
  sendMail.mockRejectedValueOnce(new Error("relay unavailable"));
  expect(await requestAccountVerification(auth as unknown as Auth,"original","fr")).toEqual({delivery:"firebase"});
});
it("routes a provider-only customer to mailbox proof and recognizes an existing primary owner", async () => {
  const auth = {getUser:async()=>({providerData:[{email:"buyer@hotmail.com"}]}),getUserByEmail:vi.fn().mockRejectedValueOnce({code:"auth/user-not-found"}).mockResolvedValueOnce({uid:"other"})};
  expect(await requestAccountVerification(auth as unknown as Auth,"original","en")).toEqual({delivery:"verify_address",email:"buyer@hotmail.com"});
  expect(await requestAccountVerification(auth as unknown as Auth,"original","en")).toEqual({delivery:"existing_account"});
  expect(sendMail).not.toHaveBeenCalled();
});
