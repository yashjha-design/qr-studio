/* QR Studio scan tracking. Cloudflare Worker + D1 (both on the free plan).
   GET  /r/:id               count a scan, then send the visitor to the saved link
   POST /api/links           { url, name? } -> { id, short_url }        (admin key)
   GET  /api/links           list links with scan counts                (admin key)
   GET  /api/links/:id?tz=   totals, last 30 days, countries, devices,  (admin key)
                             time of day, weekday, latest 25 scans
   PATCH /api/links/:id      { url?, name? } change where it goes       (admin key)
   PATCH  /api/links/:id     { archived } hide from the list, keeps working (admin key)
   DELETE /api/links/:id     stop a link; printed codes stop working     (admin key)
   POST /api/links/:id/restore  undo a delete, within 30 days          (admin key)
   GET  /api/links/:id/history  every page the link has opened         (admin key)
   GET  /api/trash           recently deleted links (last 30 days)      (admin key)
   No IP addresses or cookies are stored. */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400'
};
const KEEP_DELETED_MS = 30 * 86400000; // Recently deleted keeps links for 30 days
const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}
function fail(status, error) { return json({ error }, status); }

function makeId(len = 7) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return s;
}

async function sameText(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b))
  ]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

async function authorized(req, env) {
  const h = req.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  return !!token && !!env.ADMIN_TOKEN && sameText(token, env.ADMIN_TOKEN);
}

function device(ua) {
  ua = ua || '';
  if (/iPad|Tablet/i.test(ua)) return 'tablet';
  if (/iPhone|Android.+Mobile|Mobile/i.test(ua)) return 'phone';
  if (/bot|crawl|spider|preview/i.test(ua)) return 'bot';
  return ua ? 'desktop' : 'unknown';
}

function validUrl(u) {
  try {
    const x = new URL(u);
    return (x.protocol === 'http:' || x.protocol === 'https:') && u.length <= 2048;
  } catch { return false; }
}

function notFound() {
  return new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>Not found</title><body style="font-family:system-ui;padding:40px;color:#111318">This QR link does not exist.</body>',
    { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    // scan redirect
    const r = path.match(/^\/r\/([A-Za-z0-9]{4,16})$/);
    if (r && (req.method === 'GET' || req.method === 'HEAD')) {
      const link = await env.DB.prepare('SELECT url FROM links WHERE id = ? AND deleted_at IS NULL').bind(r[1]).first();
      if (!link) return notFound();
      const dev = device(req.headers.get('User-Agent'));
      if (req.method === 'GET' && dev !== 'bot') {
        ctx.waitUntil(env.DB.prepare('INSERT INTO scans (link_id, at, country, device) VALUES (?, ?, ?, ?)')
          .bind(r[1], Date.now(), (req.cf && req.cf.country) || null, dev).run());
      }
      return new Response(null, { status: 302, headers: { Location: link.url, 'Cache-Control': 'no-store' } });
    }

    if (path.startsWith('/api/')) {
      if (!env.ADMIN_TOKEN) return fail(500, 'ADMIN_TOKEN is not set on the worker');
      if (!(await authorized(req, env))) return fail(401, 'Wrong admin key');

      if (path === '/api/links' && req.method === 'POST') {
        let body;
        try { body = await req.json(); } catch { return fail(400, 'Send JSON'); }
        const target = String(body.url || '').trim();
        if (!validUrl(target)) return fail(400, 'Use an http or https link');
        const name = body.name ? String(body.name).slice(0, 80) : null;
        for (let i = 0; i < 5; i++) {
          const id = makeId();
          try {
            const now = Date.now();
            await env.DB.prepare('INSERT INTO links (id, url, name, created_at) VALUES (?, ?, ?, ?)').bind(id, target, name, now).run();
            await env.DB.prepare('INSERT INTO link_history (link_id, url, set_at) VALUES (?, ?, ?)').bind(id, target, now).run();
            return json({ id, url: target, short_url: `${url.origin}/r/${id}` }, 201);
          } catch (e) {
            if (!String(e).includes('UNIQUE')) throw e;
          }
        }
        return fail(500, 'Could not make a link. Try again.');
      }

      if (path === '/api/links' && req.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT l.id, l.url, l.name, l.created_at, l.archived, COUNT(s.id) AS scans, MAX(s.at) AS last_scan
           FROM links l LEFT JOIN scans s ON s.link_id = l.id
           WHERE l.deleted_at IS NULL
           GROUP BY l.id ORDER BY l.created_at DESC LIMIT 200`).all();
        return json({ links: results.map(l => ({ ...l, short_url: `${url.origin}/r/${l.id}` })) });
      }

      const one = path.match(/^\/api\/links\/([A-Za-z0-9]{4,16})$/);

      // change where a link goes; printed codes keep working
      if (one && req.method === 'PATCH') {
        let body;
        try { body = await req.json(); } catch { return fail(400, 'Send JSON'); }
        const cur = await env.DB.prepare('SELECT url FROM links WHERE id = ? AND deleted_at IS NULL').bind(one[1]).first();
        if (!cur) return fail(404, 'No such link');
        const sets = [], args = [];
        let newUrl = null;
        if (body.url != null) {
          const target = String(body.url).trim();
          if (!validUrl(target)) return fail(400, 'Use an http or https link');
          sets.push('url = ?'); args.push(target);
          if (target !== cur.url) newUrl = target;
        }
        if (body.name != null) { sets.push('name = ?'); args.push(String(body.name).slice(0, 80)); }
        if (body.archived != null) { sets.push('archived = ?'); args.push(body.archived ? 1 : 0); }
        if (!sets.length) return fail(400, 'Send url, name or archived');
        const res = await env.DB.prepare(`UPDATE links SET ${sets.join(', ')} WHERE id = ? AND deleted_at IS NULL`).bind(...args, one[1]).run();
        if (!res.meta.changes) return fail(404, 'No such link');
        if (newUrl) await env.DB.prepare('INSERT INTO link_history (link_id, url, set_at) VALUES (?, ?, ?)').bind(one[1], newUrl, Date.now()).run();
        const link = await env.DB.prepare('SELECT id, url, name, archived FROM links WHERE id = ?').bind(one[1]).first();
        return json({ ...link, short_url: `${url.origin}/r/${one[1]}` });
      }

      if (one && req.method === 'DELETE') {
        // soft delete: the link stops at once, and can be restored
        const del = await env.DB.prepare('UPDATE links SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(Date.now(), one[1]).run();
        if (!del.meta.changes) return fail(404, 'No such link');
        return json({ deleted: one[1] });
      }

      const back = path.match(/^\/api\/links\/([A-Za-z0-9]{4,16})\/restore$/);
      if (back && req.method === 'POST') {
        const res = await env.DB.prepare('UPDATE links SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL AND deleted_at >= ?').bind(back[1], Date.now() - KEEP_DELETED_MS).run();
        if (!res.meta.changes) return fail(404, 'Nothing to restore. Deleted links are kept 30 days.');
        return json({ restored: back[1] });
      }

      const hist = path.match(/^\/api\/links\/([A-Za-z0-9]{4,16})\/history$/);
      if (hist && req.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT url, set_at FROM link_history WHERE link_id = ? ORDER BY set_at DESC, id DESC LIMIT 100').bind(hist[1]).all();
        return json({ history: results });
      }

      if (path === '/api/trash' && req.method === 'GET') {
        // remove links past the 30 days for good
        const cutoff = Date.now() - KEEP_DELETED_MS;
        const { results: old } = await env.DB.prepare('SELECT id FROM links WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(cutoff).all();
        for (const o of old) {
          await env.DB.batch([
            env.DB.prepare('DELETE FROM scans WHERE link_id = ?').bind(o.id),
            env.DB.prepare('DELETE FROM link_history WHERE link_id = ?').bind(o.id),
            env.DB.prepare('DELETE FROM links WHERE id = ?').bind(o.id)
          ]);
        }
        const { results } = await env.DB.prepare(
          `SELECT l.id, l.url, l.name, l.created_at, l.deleted_at, COUNT(s.id) AS scans
           FROM links l LEFT JOIN scans s ON s.link_id = l.id
           WHERE l.deleted_at IS NOT NULL GROUP BY l.id ORDER BY l.deleted_at DESC LIMIT 200`).all();
        return json({ links: results.map(l => ({ ...l, short_url: `${url.origin}/r/${l.id}` })), keep_days: 30 });
      }

      if (one && req.method === 'GET') {
        const id = one[1];
        const link = await env.DB.prepare('SELECT id, url, name, created_at, archived FROM links WHERE id = ? AND deleted_at IS NULL').bind(id).first();
        if (!link) return fail(404, 'No such link');
        // ?tz= is the viewer's offset from UTC in minutes (India is 330), so days and hours match their clock
        const tz = Math.max(-840, Math.min(840, parseInt(url.searchParams.get('tz'), 10) || 0));
        const shift = tz * 60, now = Date.now();
        const since = now - 30 * 86400000, week = now - 7 * 86400000;
        const [total, days, countries, devices, hours, weekdays, recent] = await env.DB.batch([
          env.DB.prepare('SELECT COUNT(*) AS n, MIN(at) AS first_scan, MAX(at) AS last_scan, SUM(at >= ?) AS last_7, SUM(at >= ?) AS last_30, COUNT(DISTINCT country) AS country_count FROM scans WHERE link_id = ?').bind(week, since, id),
          env.DB.prepare(`SELECT strftime('%Y-%m-%d', at / 1000 + ?, 'unixepoch') AS day, COUNT(*) AS n FROM scans WHERE link_id = ? AND at >= ? GROUP BY day ORDER BY day`).bind(shift, id, since),
          env.DB.prepare('SELECT COALESCE(country, \'unknown\') AS country, COUNT(*) AS n FROM scans WHERE link_id = ? GROUP BY country ORDER BY n DESC LIMIT 20').bind(id),
          env.DB.prepare('SELECT device, COUNT(*) AS n FROM scans WHERE link_id = ? GROUP BY device ORDER BY n DESC').bind(id),
          env.DB.prepare(`SELECT CAST(strftime('%H', at / 1000 + ?, 'unixepoch') AS INTEGER) AS hour, COUNT(*) AS n FROM scans WHERE link_id = ? GROUP BY hour ORDER BY hour`).bind(shift, id),
          env.DB.prepare(`SELECT CAST(strftime('%w', at / 1000 + ?, 'unixepoch') AS INTEGER) AS weekday, COUNT(*) AS n FROM scans WHERE link_id = ? GROUP BY weekday ORDER BY weekday`).bind(shift, id),
          env.DB.prepare('SELECT at, COALESCE(country, \'unknown\') AS country, device FROM scans WHERE link_id = ? ORDER BY at DESC LIMIT 25').bind(id)
        ]);
        const t = total.results[0];
        return json({
          ...link, short_url: `${url.origin}/r/${id}`, tz,
          total: t.n, first_scan: t.first_scan, last_scan: t.last_scan, last_7: t.last_7 || 0, last_30: t.last_30 || 0, country_count: t.country_count,
          days: days.results, countries: countries.results, devices: devices.results,
          hours: hours.results, weekdays: weekdays.results, recent: recent.results
        });
      }
      return fail(404, 'Unknown route');
    }

    if (path === '/') return new Response('QR Studio scan tracking is running.', { headers: { 'Content-Type': 'text/plain' } });
    return notFound();
  }
};
