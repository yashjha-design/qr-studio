/* PREVIEW ONLY: fakes a scan-tracking worker with made-up scans so the stats view can be screenshotted. Not part of the app. */
(function () {
  var W = 'https://demo-worker.example', DAY = 86400000, now = Date.now();
  var old = /old=1/.test(location.search);
  var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function pick(list) { var r = rnd(), a = 0; for (var i = 0; i < list.length; i++) { a += list[i][1]; if (r <= a) return list[i][0]; } return list[0][0]; }
  function make(n, spanDays, countries) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var dayBack = Math.floor(Math.pow(rnd(), 1.4) * spanDays);
      var hour = pick([[9, .06], [10, .08], [11, .09], [12, .1], [13, .11], [14, .08], [15, .07], [16, .07], [17, .09], [18, .12], [19, .07], [20, .04], [21, .02]]);
      var d = new Date(now - dayBack * DAY); d.setHours(hour, Math.floor(rnd() * 60), 0, 0);
      if (d.getTime() > now) d = new Date(now - rnd() * 3600000);
      out.push({ at: d.getTime(), country: pick(countries), device: pick([['phone', .86], ['desktop', .1], ['tablet', .04]]) });
    }
    return out.sort(function (a, b) { return b.at - a.at; });
  }
  var links = {
    aB3xY7k: { id: 'aB3xY7k', name: 'Careers poster', url: 'https://example.com/careers/new-jobs', created_at: now - 44 * DAY, scans: make(128, 44, [['IN', .84], ['AE', .07], ['GB', .03], ['US', .03], [null, .03]]) },
    Kp9sT2m: { id: 'Kp9sT2m', name: 'Event standee', url: 'https://example.com/events/register', created_at: now - 12 * DAY, scans: make(46, 12, [['IN', .92], ['SG', .08]]) },
    Zz4nW8q: { id: 'Zz4nW8q', name: 'Team offsite menu', url: 'https://example.com/offsite', created_at: now - 1 * DAY, scans: [] }
  };
  function key(t, tz) { var d = new Date(t + tz * 60000); return d.toISOString().slice(0, 10); }
  function count(list, f) { var m = {}; list.forEach(function (s) { var k = f(s); m[k] = (m[k] || 0) + 1; }); return m; }
  function stats(l, tz) {
    var s = l.scans, since = now - 30 * DAY;
    var days = count(s.filter(function (x) { return x.at >= since; }), function (x) { return key(x.at, tz); });
    var c = count(s, function (x) { return x.country || 'unknown'; }), dv = count(s, function (x) { return x.device; });
    var hr = count(s, function (x) { return new Date(x.at + tz * 60000).getUTCHours(); }), wd = count(s, function (x) { return new Date(x.at + tz * 60000).getUTCDay(); });
    var obj = function (m, k) { return Object.keys(m).map(function (x) { var o = { n: m[x] }; o[k] = /hour|weekday/.test(k) ? +x : x; return o; }); };
    var byN = function (a, b) { return b.n - a.n; };
    var j = { id: l.id, url: l.url, name: l.name, created_at: l.created_at, archived: 0, short_url: W + '/r/' + l.id, total: s.length,
      days: obj(days, 'day').sort(function (a, b) { return a.day < b.day ? -1 : 1; }), countries: obj(c, 'country').sort(byN), devices: obj(dv, 'device').sort(byN) };
    if (!old) Object.assign(j, { tz: tz, first_scan: s.length ? s[s.length - 1].at : null, last_scan: s.length ? s[0].at : null,
      last_7: s.filter(function (x) { return x.at >= now - 7 * DAY; }).length, last_30: s.filter(function (x) { return x.at >= since; }).length,
      country_count: Object.keys(c).filter(function (k) { return k !== 'unknown'; }).length,
      hours: obj(hr, 'hour'), weekdays: obj(wd, 'weekday'), recent: s.slice(0, 25).map(function (x) { return { at: x.at, country: x.country || 'unknown', device: x.device }; }) });
    return j;
  }
  var realFetch = window.fetch;
  window.fetch = function (u, o) {
    if (String(u).indexOf(W) !== 0) return realFetch.apply(this, arguments);
    var url = new URL(u), p = url.pathname, body;
    if (p === '/api/links') body = { links: Object.keys(links).map(function (id) { var l = links[id]; return { id: id, url: l.url, name: l.name, created_at: l.created_at, archived: 0, scans: l.scans.length, last_scan: l.scans[0] ? l.scans[0].at : null, short_url: W + '/r/' + id }; }) };
    else if (p === '/api/trash') body = { links: [], keep_days: 30 };
    else { var m = p.match(/^\/api\/links\/(\w+)$/); if (m && links[m[1]]) body = stats(links[m[1]], parseInt(url.searchParams.get('tz'), 10) || 0); }
    return new Promise(function (res) { setTimeout(function () { res(new Response(JSON.stringify(body || { error: 'Unknown route' }), { status: body ? 200 : 404, headers: { 'Content-Type': 'application/json' } })); }, 250); });
  };
  var st = QRCore.styleFill({ fg: '#1c2a6b', dots: 'rounded', outer: 'rounded', inner: 'rounded' });
  function code(id, name, l) { return { id: 'c' + id, at: l.created_at, type: 'link', data: { url: l.url }, style: st, text: W + '/r/' + id, name: name, track: { id: id, short: W + '/r/' + id, target: l.url }, fmt: 'png' }; }
  var hist = [code('aB3xY7k', 'Careers poster', links.aB3xY7k), code('Kp9sT2m', 'Event standee', links.Kp9sT2m), code('Zz4nW8q', 'Team offsite menu', links.Zz4nW8q),
    { id: 'cwifi', at: now - 20 * DAY, type: 'wifi', data: QRCore.defaults('wifi'), style: st, text: 'WIFI:T:WPA;S:Office;P:demo;;', name: 'Office WiFi', track: null, fmt: 'png' }];
  var c0 = hist[0];
  if (/fresh=1/.test(location.search)) { localStorage.setItem('qrstudio.v1', JSON.stringify({ styles: [], history: hist.slice(0, 1), trash: [], settings: {}, guide: {}, last: null })); return; }
  localStorage.setItem('qrstudio.v1', JSON.stringify({ styles: [], history: hist, trash: [], settings: { workerUrl: W, key: 'demo' },
    last: { type: 'link', data: { link: { url: links.aB3xY7k.url } }, style: st, trackOn: true, track: c0.track, codeId: c0.id, name: 'Careers poster', fmt: 'png', px: 1024, mm: 50 } }));
})();
