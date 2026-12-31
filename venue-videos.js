// Short venue videos. The owner uploads an MP4 as the raw request body (no base64, so a large file is
// streamed straight to disk); the administration approves it before customers see it, as with
// services. Files are served with byte ranges, which phone video players need to seek and start.
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

export const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
export const VIDEO_LIMIT = 5;

export function ensureVenueVideosSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS venue_videos (
    id TEXT PRIMARY KEY,
    venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    size INTEGER NOT NULL CHECK (size > 0),
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS venue_videos_venue ON venue_videos(venue_id, status, created_at);`);
}

/** viewer(req) is the signed-in user for a media request, or null. */
export function createVenueVideos({ db, getNow, audit, notify, notifyAdmins, HttpError, uploadsDirectory, viewer }) {
  const failIf = (condition, status, message, code = 'invalid_video') => { if (condition) throw new HttpError(status, message, code); };
  const now = () => getNow().toISOString();
  const fields = 'id,venue_id,name,path,size,status,reason,created_at';

  const canManage = (user, venue) => user?.role === 'admin' || (user?.role === 'owner' && venue.owner_id === user.id);

  /** Customers see approved videos; the venue's owner and the admin also see pending and rejected ones. */
  function decorateVenues(venues, user) {
    if (!venues?.length) return;
    const rows = db.prepare(`SELECT ${fields} FROM venue_videos ORDER BY created_at`).all();
    const byVenue = new Map();
    for (const row of rows) (byVenue.get(row.venue_id) || byVenue.set(row.venue_id, []).get(row.venue_id)).push(row);
    for (const venue of venues) {
      const all = byVenue.get(venue.id) || [];
      venue.videos = canManage(user, venue) ? all : all.filter((video) => video.status === 'approved').map(({ id, name, path: file }) => ({ id, name, path: file }));
    }
  }

  const pending = () => db.prepare(`SELECT w.id,w.venue_id,v.name AS venue,w.name,w.path,w.size,w.created_at FROM venue_videos w
    JOIN venues v ON v.id=w.venue_id WHERE w.status='pending' ORDER BY w.created_at`).all();

  async function receive(req, target) {
    const declared = Number(req.headers['content-length'] || 0);
    failIf(declared > MAX_VIDEO_BYTES, 413, 'حجم الفيديو أكبر من 60 ميغابايت.', 'video_too_large');
    const temporary = `${target}.part`;
    const out = createWriteStream(temporary, { flags: 'wx', mode: 0o600 });
    let size = 0;
    let head = Buffer.alloc(0);
    try {
      for await (const chunk of req) {
        size += chunk.length;
        failIf(size > MAX_VIDEO_BYTES, 413, 'حجم الفيديو أكبر من 60 ميغابايت.', 'video_too_large');
        if (head.length < 12) head = Buffer.concat([head, chunk]).subarray(0, 12);
        if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
      }
      await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
      // MP4 and MOV files start with a box whose type, at byte 4, is "ftyp".
      failIf(size < 12 || head.toString('ascii', 4, 8) !== 'ftyp', 400, 'اختر فيديو بصيغة MP4.', 'invalid_video');
      await rename(temporary, target);
      return size;
    } catch (error) {
      out.destroy();
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  /** Handles the video routes; returns the response, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, req, searchParams, readBody }) {
    const upload = pathname.match(/^\/api\/venues\/([A-Za-z0-9_-]+)\/videos(?:\/([A-Za-z0-9_-]+))?$/);
    if (upload) {
      const venue = db.prepare('SELECT id,name,owner_id FROM venues WHERE id=?').get(upload[1]);
      failIf(!venue, 404, 'لم يُعثر على القاعة.', 'not_found');
      failIf(!canManage(user, venue), 403, 'لا تملك صلاحية إدارة فيديوهات هذه القاعة.', 'forbidden');
      if (method === 'POST' && !upload[2]) {
        const count = db.prepare("SELECT COUNT(*) AS n FROM venue_videos WHERE venue_id=? AND status<>'rejected'").get(venue.id).n;
        failIf(count >= VIDEO_LIMIT, 409, `الحد الأقصى ${VIDEO_LIMIT} فيديوهات لكل قاعة.`, 'video_limit');
        const name = String(searchParams.get('name') || 'فيديو القاعة').replace(/[\\/]/g, ' ').trim().slice(0, 120) || 'فيديو القاعة';
        await mkdir(uploadsDirectory, { recursive: true, mode: 0o700 });
        const filename = `${randomBytes(20).toString('hex')}.mp4`;
        const size = await receive(req, path.join(uploadsDirectory, filename));
        const id = `VV-${randomBytes(6).toString('hex')}`;
        const approved = user.role === 'admin';
        db.prepare(`INSERT INTO venue_videos(id,venue_id,name,path,size,status,created_at,reviewed_at) VALUES(?,?,?,?,?,?,?,?)`)
          .run(id, venue.id, name, `/media/${filename}`, size, approved ? 'approved' : 'pending', now(), approved ? now() : null);
        audit(db, user.id, `رفع فيديو لقاعة «${venue.name}»`);
        if (!approved) notifyAdmins(db, 'فيديو قاعة بانتظار المراجعة', `${venue.name} · ${name}`);
        return { status: 201, body: { video: db.prepare(`SELECT ${fields} FROM venue_videos WHERE id=?`).get(id) } };
      }
      if (method === 'DELETE' && upload[2]) {
        const video = db.prepare('SELECT id,path,name FROM venue_videos WHERE id=? AND venue_id=?').get(upload[2], venue.id);
        failIf(!video, 404, 'الفيديو غير موجود.', 'not_found');
        db.prepare('DELETE FROM venue_videos WHERE id=?').run(video.id);
        await unlink(path.join(uploadsDirectory, video.path.slice('/media/'.length))).catch(() => {});
        audit(db, user.id, `حذف فيديو من قاعة «${venue.name}»`);
        return { status: 200, body: { ok: true } };
      }
      return undefined;
    }
    const review = pathname.match(/^\/api\/admin\/venue-videos\/([A-Za-z0-9_-]+)\/(approve|reject)$/);
    if (method === 'POST' && review) {
      failIf(user?.role !== 'admin', 403, 'هذا الإجراء للإدارة فقط.', 'forbidden');
      const video = db.prepare(`SELECT w.*,v.name AS venue,v.owner_id FROM venue_videos w JOIN venues v ON v.id=w.venue_id WHERE w.id=?`).get(review[1]);
      failIf(!video, 404, 'الفيديو غير موجود.', 'not_found');
      failIf(video.status !== 'pending', 409, 'رُوجع هذا الفيديو من قبل.', 'video_reviewed');
      const reason = review[2] === 'reject' ? String((await readBody()).reason || '').trim().slice(0, 300) : '';
      failIf(review[2] === 'reject' && reason.length < 3, 400, 'اكتب سبب الرفض.', 'invalid_reason');
      db.prepare('UPDATE venue_videos SET status=?,reason=?,reviewed_at=? WHERE id=?').run(review[2] === 'approve' ? 'approved' : 'rejected', reason, now(), video.id);
      audit(db, user.id, `${review[2] === 'approve' ? 'اعتماد' : 'رفض'} فيديو قاعة «${video.venue}»`);
      if (video.owner_id) {
        notify(db, video.owner_id, review[2] === 'approve' ? 'اعتُمد فيديو قاعتك' : 'رُفض فيديو قاعتك',
          review[2] === 'approve' ? `${video.venue} · ${video.name} · يظهر الآن للعملاء` : `${video.venue} · ${reason}`,
          '', review[2] === 'approve' ? {} : { email: true, whatsapp: true });
      }
      return { status: 200, body: { pendingVideos: pending() } };
    }
    return undefined;
  }

  /** Serves /media/<hash>.mp4 with byte ranges; videos not yet approved only to their owner and the admin. */
  async function serve(req, res, pathname) {
    const filename = pathname.slice('/media/'.length);
    if (!/^[a-f0-9]{40}\.mp4$/.test(filename)) return false;
    const video = db.prepare('SELECT w.status,v.owner_id FROM venue_videos w JOIN venues v ON v.id=w.venue_id WHERE w.path=?').get(pathname);
    failIf(!video, 404, 'الملف غير موجود.', 'not_found');
    if (video.status !== 'approved') {
      const user = viewer(req);
      failIf(!user || !(user.role === 'admin' || user.id === video.owner_id), 404, 'الملف غير موجود.', 'not_found');
    }
    const file = path.join(uploadsDirectory, filename);
    const info = await stat(file).catch(() => null);
    failIf(!info, 404, 'الملف غير موجود.', 'not_found');
    const headers = {
      'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': video.status === 'approved' ? 'public, max-age=86400' : 'private, no-store',
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    let start = 0;
    let end = info.size - 1;
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(Number(range[2]), info.size - 1);
      } else {
        start = Math.max(0, info.size - Number(range[2]));
      }
      if (start > end || start >= info.size) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${info.size}` });
        res.end();
        return true;
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${info.size}`, 'Content-Length': end - start + 1 });
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': info.size });
    }
    if (req.method === 'HEAD') { res.end(); return true; }
    await new Promise((resolve, reject) => {
      const stream = createReadStream(file, { start, end });
      stream.on('error', reject).on('end', resolve);
      res.on('close', () => { stream.destroy(); resolve(); });
      stream.pipe(res);
    });
    return true;
  }

  return { handle, serve, decorateVenues, pending };
}
