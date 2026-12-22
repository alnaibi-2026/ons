import { createSign } from 'node:crypto';

/**
 * Phone notifications sent straight to Firebase Cloud Messaging (HTTP v1), with no third party in between.
 * The service account comes from the hosting's FIREBASE_SERVICE_ACCOUNT setting: the JSON key file's text,
 * or the same text in base64.
 */
export function readServiceAccount(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  const attempts = [value];
  if (!value.startsWith('{')) {
    try {
      attempts.push(Buffer.from(value, 'base64').toString('utf8').trim());
    } catch {}
  }
  for (const text of attempts) {
    try {
      const account = JSON.parse(text);
      const privateKey = String(account.private_key || '').replace(/\\n/g, '\n');
      if (account.client_email && account.project_id && privateKey.includes('PRIVATE KEY')) {
        return { clientEmail: String(account.client_email), projectId: String(account.project_id), privateKey };
      }
    } catch {}
  }
  return null;
}

const base64url = (value) => Buffer.from(value).toString('base64url');

/** Errors that mean the phone's token is gone for good, so it is removed instead of tried again. */
const STALE_TOKEN = /UNREGISTERED|SENDER_ID_MISMATCH|registration token is not a valid|Requested entity was not found|INVALID_ARGUMENT.*token/i;

export function createFirebasePush({ serviceAccount, fetchImpl = fetch, now = () => Date.now(), log = () => {} } = {}) {
  const account = readServiceAccount(serviceAccount);
  if (serviceAccount && !account) log('Firebase push disabled: FIREBASE_SERVICE_ACCOUNT is not a valid service account key file.');
  let cached = null;

  async function accessToken() {
    if (cached && cached.expires > now() + 60_000) return cached.token;
    const issued = Math.floor(now() / 1000);
    const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({
      iss: account.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: issued,
      exp: issued + 3600,
    }))}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(account.privateKey).toString('base64url');
    const response = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.access_token) {
      throw new Error('رفضت Google مفتاح Firebase: تأكد من ملف FIREBASE_SERVICE_ACCOUNT في إعدادات الاستضافة.');
    }
    cached = { token: result.access_token, expires: now() + Number(result.expires_in || 3600) * 1000 };
    return cached.token;
  }

  async function sendOne(token, bearer, title, body, link) {
    const response = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${account.projectId}/messages:send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
      body: JSON.stringify({
        message: {
          token,
          notification: { title, body },
          data: link ? { link } : {},
          android: { priority: 'HIGH', notification: { sound: 'default', default_vibrate_timings: true } },
          apns: { payload: { aps: { sound: 'default' } } },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return { token, ok: true };
    const result = await response.json().catch(() => ({}));
    const text = JSON.stringify(result.error || result);
    return { token, ok: false, stale: response.status === 404 || STALE_TOKEN.test(text), error: String(result.error?.message || `HTTP ${response.status}`).slice(0, 200) };
  }

  return {
    enabled: Boolean(account),
    projectId: account?.projectId || '',
    /** Sends to every token, a few at a time; returns one result per token. */
    async send(tokens, title, body, { link = '' } = {}) {
      if (!account || !tokens.length) return [];
      const bearer = await accessToken();
      const results = [];
      for (let index = 0; index < tokens.length; index += 20) {
        results.push(...await Promise.all(tokens.slice(index, index + 20).map((token) => sendOne(token, bearer, title, body, link)
          .catch((error) => ({ token, ok: false, stale: false, error: String(error.message).slice(0, 200) })))));
      }
      return results;
    },
  };
}
