import { Configuration, SendApi } from 'hostinger-mail-api-sdk';
import nodemailer from 'nodemailer';
import { HttpError } from './http-error.js';

export async function sendTwilioSms({ identifier, code, config, fetchImpl, allowDevelopmentCode }) {
  const { accountSid = '', authToken = '', fromNumber = '', messagingServiceSid = '' } = config;
  const hasConfiguration = Boolean(accountSid || authToken || fromNumber || messagingServiceSid);
  if (!hasConfiguration && allowDevelopmentCode) return { sent: false, development: true };
  if (!accountSid || !authToken || Boolean(fromNumber) === Boolean(messagingServiceSid)) {
    throw new HttpError(503, 'خدمة إرسال SMS غير مفعّلة. استخدم البريد الإلكتروني للتسجيل أو فعّل Twilio في إعدادات الاستضافة.', 'sms_not_configured');
  }
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid)
      || (fromNumber && !/^\+[1-9]\d{7,14}$/.test(fromNumber))
      || (messagingServiceSid && !/^MG[0-9a-f]{32}$/i.test(messagingServiceSid))) {
    throw new HttpError(503, 'إعدادات Twilio غير صالحة. تحققي من معرّف الحساب والمرسل.', 'sms_configuration_error');
  }

  const form = new URLSearchParams({ To: identifier, Body: `رمز التحقق الخاص بك في أنس هو ${code}. صالح لمدة 10 دقائق.` });
  if (messagingServiceSid) form.set('MessagingServiceSid', messagingServiceSid);
  else form.set('From', fromNumber);
  let response;
  try {
    response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new HttpError(502, 'تعذر الاتصال بخدمة إرسال SMS. حاول مرة أخرى.', 'sms_delivery_failed');
  }
  if (!response.ok) {
    throw new HttpError(502, 'رفضت خدمة SMS إرسال الرمز. تحقق من إعداد Twilio وحاول مرة أخرى.', 'sms_delivery_failed');
  }
  return { sent: true, development: false };
}

export async function sendEmail({ to, subject, text, fetchImpl = globalThis.fetch }) {
  const mailApiToken = String(process.env.HOSTINGER_MAIL_API_TOKEN || '').trim();
  const mailboxResourceId = String(process.env.HOSTINGER_MAILBOX_RESOURCE_ID || '').trim();
  if (mailApiToken && mailboxResourceId) {
    try {
      const configuration = new Configuration({ accessToken: mailApiToken });
      await new SendApi(configuration).sendEmail(mailboxResourceId, {
        to: [to],
        displayName: 'ONS',
        subject,
        text,
      });
      return { sent: true, development: false };
    } catch {
      throw new HttpError(502, 'رفضت خدمة بريد Hostinger إرسال الرسالة. حاول مرة أخرى.', 'email_delivery_failed');
    }
  }
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPassword = String(process.env.SMTP_PASSWORD || '').trim();
  if (smtpHost && smtpUser && smtpPassword) {
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = process.env.SMTP_SECURE === undefined
      ? port === 465
      : process.env.SMTP_SECURE === 'true';
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure,
      auth: { user: smtpUser, pass: smtpPassword },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
    });
    try {
      await transporter.sendMail({
        from: String(process.env.MAIL_FROM || smtpUser),
        to,
        subject,
        text,
      });
      return { sent: true, development: false };
    } catch {
      throw new HttpError(502, 'رفض خادم SMTP إرسال الرسالة. تحقق من إعدادات حساب البريد وحاول مرة أخرى.', 'email_delivery_failed');
    }
  }
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.RESEND_FROM || 'ONS <noreply@alaq.site>').trim();
  if (!apiKey) {
    throw new HttpError(503, 'خدمة إرسال البريد غير مفعّلة على الخادم. استخدم رقم الهاتف أو راجع إعداد مزود البريد.', 'email_not_configured');
  }
  const response = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text,
    }),
  });
  if (!response.ok) {
    throw new HttpError(502, 'رفض مزود البريد إرسال الرسالة. حاول مرة أخرى أو استخدم رقم الهاتف.', 'email_delivery_failed');
  }
  return { sent: true, development: false };
}

export function sendEmailOtp({ identifier, code, purpose, fetchImpl }) {
  return sendEmail({
    to: identifier,
    subject: purpose === 'reset' ? 'رمز استعادة كلمة المرور في أنس' : 'رمز التحقق لتسجيل الدخول إلى أنس',
    text: `رمز التحقق هو ${code}. صالح لمدة 10 دقائق ولا تشارك الرمز مع أي شخص.`,
    fetchImpl,
  });
}
