// A customer's favourite venues shared with their family: one link opens a plain page (no account, no app) where
// each relative votes for or against each venue and leaves a short comment. The customer sees the votes on their
// favourites page. Also here: telling customers when a favourite venue's starting price goes down.
import { randomBytes } from 'node:crypto';
import { escapeHtml } from './seo-pages.js';

const VOTER_COOKIE = 'ons_voter';
const VOTES_PER_LIST = 1000;

export function ensureFamilyFavoritesSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS favorite_shares (
    token TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS favorite_votes (
    token TEXT NOT NULL REFERENCES favorite_shares(token) ON DELETE CASCADE,
    venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    voter_key TEXT NOT NULL,
    voter_name TEXT NOT NULL,
    vote INTEGER NOT NULL CHECK (vote IN (-1, 1)),
    comment TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (token, venue_id, voter_key)
  );
  CREATE TABLE IF NOT EXISTS venue_price_watch (
    venue_id TEXT PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
    min_price REAL NOT NULL
  );`);
}

/** venueList(ids) returns active venues in the customer view (with packages). */
export function createFamilyFavorites({ db, getNow, notify, HttpError, venueList, secureCookies, verifyOrigin, money }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };
  const now = () => getNow().toISOString();
  const startingPrice = (venue) => Math.min(...(venue.packages?.length ? venue.packages.map((item) => Number(item.price)) : [Number(venue.price)]));

  const shareOf = (customerId) => db.prepare('SELECT token FROM favorite_shares WHERE customer_id=?').get(customerId)?.token || '';
  const favoritesOf = (customerId) => db.prepare('SELECT venue_id FROM favorites WHERE customer_id=? ORDER BY created_at').all(customerId).map((row) => row.venue_id);

  function votesOf(token) {
    const byVenue = {};
    for (const row of db.prepare('SELECT venue_id,voter_name,vote,comment,updated_at FROM favorite_votes WHERE token=? ORDER BY updated_at DESC').all(token)) {
      const entry = byVenue[row.venue_id] ||= { up: 0, down: 0, voters: [] };
      if (row.vote > 0) entry.up += 1; else entry.down += 1;
      entry.voters.push({ name: row.voter_name, vote: row.vote, comment: row.comment });
    }
    return byVenue;
  }

  /** The customer's sharing state, for the bootstrap. */
  function forCustomer(customerId, origin) {
    const token = shareOf(customerId);
    return token ? { link: `${origin}/f/${token}`, votes: votesOf(token) } : { link: '', votes: {} };
  }

  async function handle({ method, pathname, user, origin }) {
    if (pathname !== '/api/favorites/share') return undefined;
    failIf(user?.role !== 'customer' || user.is_guest, 403, 'سجّل الدخول لمشاركة مفضلتك.', 'registration_required');
    if (method === 'POST') {
      if (!shareOf(user.id)) db.prepare('INSERT INTO favorite_shares(token,customer_id,created_at) VALUES(?,?,?)').run(randomBytes(12).toString('base64url'), user.id, now());
      return { status: 200, body: { familyShare: forCustomer(user.id, origin) } };
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM favorite_shares WHERE customer_id=?').run(user.id);
      return { status: 200, body: { familyShare: { link: '', votes: {} } } };
    }
    return undefined;
  }

  // ---------- The family page ----------

  const send = (res, status, html, headers = {}) => {
    // The site sends no referrer, so a browser would post this page's forms with "Origin: null" and the origin check
    // would refuse them. same-origin keeps the address (and its token) from other sites.
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html), 'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin', ...headers });
    res.end(html);
    return true;
  };
  const shell = (title, body) => `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>body{margin:0;background:#f6f3ee;color:#2b2420;font-family:system-ui,Tahoma,sans-serif;line-height:1.7}main{max-width:640px;margin:0 auto;padding:24px 16px 56px}
h1{font-size:1.4rem;color:#7a4b2a;margin:.2em 0}.card{background:#fff;border-radius:16px;padding:16px;margin:14px 0;box-shadow:0 4px 18px rgba(0,0,0,.06)}
.card img{width:100%;max-height:220px;object-fit:cover;border-radius:12px}.card h2{font-size:1.15rem;margin:.4em 0 .1em}.meta{color:#6b5d54;font-size:.92rem}
.tally{display:flex;gap:12px;margin:8px 0;font-weight:700}.up{color:#1d7a46}.down{color:#b3261e}form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
input[type=text]{flex:1;min-width:140px;font:inherit;padding:8px 10px;border:1px solid #d9cfc6;border-radius:10px}button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:8px 14px;cursor:pointer}
.yes{background:#1d7a46;color:#fff}.no{background:#fff;color:#b3261e;border:2px solid #b3261e}.voters{margin:6px 0 0;padding:0;list-style:none;font-size:.9rem;color:#4a3f38}
.name{margin:12px 0;display:flex;gap:8px;flex-wrap:wrap}.note{color:#6b5d54;font-size:.9rem}a{color:#7a4b2a}</style></head><body><main>${body}</main></body></html>`;
  const missing = (res) => send(res, 404, shell('القائمة غير موجودة', '<div class="card"><h1>الرابط غير صالح</h1><p>أوقف صاحب القائمة مشاركتها، أو أن الرابط غير صحيح.</p></div>'));

  function voterOf(req) {
    const pair = String(req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${VOTER_COOKIE}=`));
    const value = pair ? decodeURIComponent(pair.slice(VOTER_COOKIE.length + 1)) : '';
    const [key, ...name] = value.split('|');
    return /^[A-Za-z0-9_-]{16,32}$/.test(key || '') ? { key, name: name.join('|').slice(0, 40) } : null;
  }

  async function readForm(req) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      failIf(raw.length > 4096, 413, 'الطلب أكبر من المسموح.', 'payload_too_large');
    }
    return new URLSearchParams(raw);
  }

  async function page(req, res, url, origin) {
    const match = url.pathname.match(/^\/f\/([A-Za-z0-9_-]{8,40})$/);
    if (!match) return false;
    const method = req.method || 'GET';
    if (!['GET', 'HEAD', 'POST'].includes(method)) return false;
    const share = db.prepare('SELECT s.token,s.customer_id,u.name FROM favorite_shares s JOIN users u ON u.id=s.customer_id WHERE s.token=?').get(match[1]);
    if (!share) return missing(res);
    let voter = voterOf(req);
    if (method === 'POST') {
      verifyOrigin(req);
      const form = await readForm(req);
      const name = String(form.get('name') || voter?.name || '').trim().slice(0, 40);
      const venueId = String(form.get('venue') || '');
      const vote = form.get('vote') === 'down' ? -1 : 1;
      const comment = String(form.get('comment') || '').trim().slice(0, 200);
      const headers = {};
      if (name.length >= 2 && favoritesOf(share.customer_id).includes(venueId)
        && db.prepare('SELECT COUNT(*) AS n FROM favorite_votes WHERE token=?').get(share.token).n < VOTES_PER_LIST) {
        voter = { key: voter?.key || randomBytes(12).toString('base64url'), name };
        headers['Set-Cookie'] = `${VOTER_COOKIE}=${encodeURIComponent(`${voter.key}|${name}`)}; Path=/f; Max-Age=${180 * 86_400}; HttpOnly; SameSite=Lax${secureCookies ? '; Secure' : ''}`;
        db.prepare(`INSERT INTO favorite_votes(token,venue_id,voter_key,voter_name,vote,comment,updated_at) VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(token,venue_id,voter_key) DO UPDATE SET voter_name=excluded.voter_name,vote=excluded.vote,comment=excluded.comment,updated_at=excluded.updated_at`)
          .run(share.token, venueId, voter.key, name, vote, comment, now());
        const count = db.prepare('SELECT COUNT(*) AS n FROM favorite_votes WHERE token=? AND venue_id=?').get(share.token, venueId).n;
        if (count === 1) notify(db, share.customer_id, 'صوّت أحد أفراد عائلتك', `${name} صوّت على قاعة في مفضلتك`);
      }
      res.writeHead(303, { Location: `/f/${share.token}${name.length < 2 ? '?name=1' : ''}#v-${encodeURIComponent(venueId)}`, 'Cache-Control': 'no-store', ...headers });
      res.end();
      return true;
    }
    const venues = venueList(favoritesOf(share.customer_id));
    const votes = votesOf(share.token);
    const mine = voter ? new Map(db.prepare('SELECT venue_id,vote FROM favorite_votes WHERE token=? AND voter_key=?').all(share.token, voter.key).map((row) => [row.venue_id, row.vote])) : new Map();
    const firstName = String(share.name || '').split(/\s+/)[0];
    const askName = !voter?.name;
    const cards = venues.map((venue) => {
      const tally = votes[venue.id] || { up: 0, down: 0, voters: [] };
      const my = mine.get(venue.id);
      return `<section class="card" id="v-${escapeHtml(venue.id)}">${venue.image ? `<img src="${escapeHtml(venue.image)}" alt="${escapeHtml(venue.name)}" loading="lazy">` : ''}
        <h2>${escapeHtml(venue.name)}</h2><p class="meta">${escapeHtml(venue.city || '')} · حتى ${Number(venue.capacity)} ضيف · من ${escapeHtml(money(startingPrice(venue), venue.currency || 'OMR'))}${venue.reviews ? ` · ★ ${Number(venue.rating)}` : ''}</p>
        <p><a href="${escapeHtml(`${origin}/venues/${encodeURIComponent(venue.id)}`)}">تفاصيل القاعة</a></p>
        <div class="tally"><span class="up">👍 ${tally.up}</span><span class="down">👎 ${tally.down}</span>${my ? `<span class="note">صوتك: ${my > 0 ? 'أعجبتني' : 'لم تعجبني'}</span>` : ''}</div>
        <form method="post" action="/f/${escapeHtml(share.token)}"><input type="hidden" name="venue" value="${escapeHtml(venue.id)}">
          ${askName ? '<input type="text" name="name" maxlength="40" required placeholder="اسمك">' : ''}
          <input type="text" name="comment" maxlength="200" placeholder="تعليق (اختياري)">
          <button class="yes" name="vote" value="up">أعجبتني</button><button class="no" name="vote" value="down">لا</button></form>
        ${tally.voters.length ? `<ul class="voters">${tally.voters.slice(0, 20).map((item) => `<li>${item.vote > 0 ? '👍' : '👎'} <b>${escapeHtml(item.name)}</b>${item.comment ? `: ${escapeHtml(item.comment)}` : ''}</li>`).join('')}</ul>` : ''}</section>`;
    }).join('');
    return send(res, 200, shell(`مفضلة ${firstName}`, `<h1>ساعد ${escapeHtml(firstName)} في اختيار القاعة</h1>
      <p class="note">صوّت على كل قاعة. يرى ${escapeHtml(firstName)} الأصوات والتعليقات في حسابه على أنس.${url.searchParams.get('name') ? ' <b>اكتب اسمك قبل التصويت.</b>' : ''}</p>
      ${cards || '<div class="card"><p>لا توجد قاعات في القائمة حاليًا.</p></div>'}`));
  }

  // ---------- Price drops ----------

  /** Tells customers who saved a venue when its starting price goes down; the first look only records prices. */
  function run() {
    const rows = db.prepare("SELECT v.id FROM venues v WHERE v.status='active'").all().map((row) => row.id);
    for (const venue of venueList(rows)) {
      const price = startingPrice(venue);
      const watched = db.prepare('SELECT min_price FROM venue_price_watch WHERE venue_id=?').get(venue.id);
      if (!watched) {
        db.prepare('INSERT INTO venue_price_watch(venue_id,min_price) VALUES(?,?)').run(venue.id, price);
        continue;
      }
      if (price === Number(watched.min_price)) continue;
      db.prepare('UPDATE venue_price_watch SET min_price=? WHERE venue_id=?').run(price, venue.id);
      if (price >= Number(watched.min_price) * 0.99) continue;
      for (const row of db.prepare('SELECT customer_id FROM favorites WHERE venue_id=?').all(venue.id)) {
        notify(db, row.customer_id, 'نزل سعر قاعة في مفضلتك', `${venue.name}: من ${money(Number(watched.min_price), venue.currency || 'OMR')} إلى ${money(price, venue.currency || 'OMR')}`, '', { email: true });
      }
    }
  }

  return { handle, page, forCustomer, run };
}
