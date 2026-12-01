import type { Auth } from "firebase-admin/auth";
import { HttpError } from "../http/auth.js";
import { accountEmails, primaryEmailBelongsElsewhere } from "../identity/account-email.js";
import { confirmationTransport } from "./transport.js";
import { emailLocale, type EmailLocale } from "./copy.js";

const subject: Record<EmailLocale, string> = {
  en: "Verify your WonderLang email address",
  fr: "Vérifiez votre adresse e-mail WonderLang",
  de: "Bestätige deine E-Mail-Adresse für WonderLang",
  es: "Verifica tu dirección de correo de WonderLang",
  "es-MX": "Verifica tu correo electrónico de WonderLang",
  "pt-BR": "Confirme seu e-mail do WonderLang",
  "pt-PT": "Confirma o teu endereço de e-mail do WonderLang",
  it: "Verifica il tuo indirizzo e-mail per WonderLang",
  nl: "Bevestig je e-mailadres voor WonderLang",
  sv: "Verifiera din e-postadress för WonderLang",
  pl: "Potwierdź swój adres e-mail w WonderLang",
  uk: "Підтвердьте свою електронну адресу у WonderLang",
  ru: "Подтвердите свой адрес электронной почты в WonderLang",
  id: "Verifikasi alamat email Anda untuk WonderLang",
  ko: "WonderLang 이메일 주소를 인증해 주세요",
  ja: "WonderLang のメールアドレスを確認してください",
  "zh-CN": "请验证您的 WonderLang 电子邮箱地址",
  "zh-TW": "請驗證您的 WonderLang 電子郵件地址",
  ar: "أكّد عنوان بريدك الإلكتروني في WonderLang",
  hy: "Հաստատեք ձեր WonderLang հաշվի էլեկտրոնային հասցեն",
};

export async function requestAccountVerification(auth: Auth, uid: string, locale: string) {
  const account = await auth.getUser(uid);
  if (account.disabled) throw new HttpError(403, "This account is disabled.");
  if (!account.email) {
    const addresses = accountEmails(account);
    if (addresses.length === 1 && await primaryEmailBelongsElsewhere(auth, uid, addresses[0]!)) {
      return { delivery: "existing_account" };
    }
    return { delivery: "verify_address", email: addresses.length === 1 ? addresses[0] : null };
  }
  if (account.emailVerified) return { delivery: "already_verified" };
  if (process.env.ORDER_EMAILS_ENABLED !== "true" || !process.env.ORDER_EMAIL_SMTP_PASSWORD) {
    return { delivery: "firebase" };
  }
  const title = subject[emailLocale(locale)];
  const link = await auth.generateEmailVerificationLink(account.email, { url: "https://wonderlang.app/account/" });
  try {
    const sent = await confirmationTransport().sendMail({
      from: { name: "WonderLang", address: "orders@wonderlang.app" },
      replyTo: "support@wonderlang.app", to: account.email,
      subject: title, text: title + "\n\n" + link + "\n\nsupport@wonderlang.app",
    });
    if (sent.accepted?.length) return { delivery: "sent" };
  } catch {
    // Let the signed-in client retry through Firebase's independent mail service.
  }
  return { delivery: "firebase" };
}
