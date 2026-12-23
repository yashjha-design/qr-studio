/* QR Studio core: content builders, QR matrix and SVG drawing.
   Shared by the web app, the Figma plugin and the Canva app.
   Needs the qrcode-generator engine: a global `qrcode`, or set QRCore.engine. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.QRCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var QRCore = { engine: null };

  /* ---------- helpers ---------- */
  function has(v) { return v != null && String(v).trim() !== ''; }
  function cleanPhone(p) { return String(p || '').replace(/[\s\-().]/g, ''); }
  function phoneOk(p) { return /^\+?\d{5,15}$/.test(cleanPhone(p)); }
  function emailOk(e) { return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(e || '').trim()); }
  function normUrl(u) {
    u = String(u || '').trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
    return u;
  }
  function urlOk(u) {
    try {
      var x = new URL(u);
      return (x.protocol === 'http:' || x.protocol === 'https:') && x.hostname.indexOf('.') > 0;
    } catch (e) { return false; }
  }
  function escWifi(s) { return String(s).replace(/([\\;,:"])/g, '\\$1'); }
  function escCard(s) { return String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1'); }
  function icsDate(v) { return String(v).replace(/[-:]/g, '').slice(0, 13) + '00'; }
  function enc(s) { return encodeURIComponent(s); }

  /* ---------- content types ---------- */
  var PHONE_HINT = 'With country code, like +91 98765 43210';
  QRCore.TYPES = [
    { id: 'link', label: 'Link', fields: [
      { k: 'url', label: 'Website link', type: 'url', ph: 'example.com', req: true }
    ] },
    { id: 'text', label: 'Text', fields: [
      { k: 'text', label: 'Text', type: 'textarea', ph: 'Any message', req: true }
    ] },
    { id: 'wifi', label: 'WiFi', fields: [
      { k: 'ssid', label: 'Network name', req: true },
      { k: 'security', label: 'Security', type: 'select', half: true,
        options: [['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP'], ['nopass', 'No password']] },
      { k: 'password', label: 'Password', type: 'password', half: true, show: function (d) { return d.security !== 'nopass'; } },
      { k: 'hidden', label: 'Hidden network', type: 'checkbox' }
    ] },
    { id: 'contact', label: 'Contact', fields: [
      { k: 'first', label: 'First name', half: true, req: true },
      { k: 'last', label: 'Last name', half: true },
      { k: 'phone', label: 'Phone', type: 'tel', half: true },
      { k: 'email', label: 'Email', type: 'email', half: true },
      { k: 'org', label: 'Company', half: true },
      { k: 'title', label: 'Job title', half: true },
      { k: 'website', label: 'Website', type: 'url', ph: 'example.com' },
      { k: 'address', label: 'Address' }
    ] },
    { id: 'email', label: 'Email', fields: [
      { k: 'to', label: 'Send to', type: 'email', ph: 'name@example.com', req: true },
      { k: 'subject', label: 'Subject' },
      { k: 'body', label: 'Message', type: 'textarea' }
    ] },
    { id: 'sms', label: 'SMS', fields: [
      { k: 'phone', label: 'Phone number', type: 'tel', hint: PHONE_HINT, req: true },
      { k: 'message', label: 'Message', type: 'textarea' }
    ] },
    { id: 'call', label: 'Call', fields: [
      { k: 'phone', label: 'Phone number', type: 'tel', hint: PHONE_HINT, req: true }
    ] },
    { id: 'whatsapp', label: 'WhatsApp', fields: [
      { k: 'phone', label: 'WhatsApp number', type: 'tel', hint: PHONE_HINT, req: true },
      { k: 'message', label: 'Message', type: 'textarea' }
    ] },
    { id: 'map', label: 'Map', fields: [
      { k: 'mode', label: 'Find by', type: 'select', options: [['address', 'Address or place'], ['coords', 'Coordinates']] },
      { k: 'address', label: 'Address or place', req: true, show: function (d) { return d.mode !== 'coords'; } },
      { k: 'lat', label: 'Latitude', half: true, ph: '19.0760', req: true, show: function (d) { return d.mode === 'coords'; } },
      { k: 'lng', label: 'Longitude', half: true, ph: '72.8777', req: true, show: function (d) { return d.mode === 'coords'; } }
    ] },
    { id: 'event', label: 'Event', fields: [
      { k: 'title', label: 'Event name', req: true },
      { k: 'start', label: 'Starts', type: 'datetime-local', half: true, req: true },
      { k: 'end', label: 'Ends', type: 'datetime-local', half: true },
      { k: 'location', label: 'Place' },
      { k: 'notes', label: 'Notes', type: 'textarea' }
    ] }
  ];
  QRCore.typeById = function (id) {
    for (var i = 0; i < QRCore.TYPES.length; i++) if (QRCore.TYPES[i].id === id) return QRCore.TYPES[i];
    return null;
  };
  QRCore.defaults = function (id) {
    var d = {};
    QRCore.typeById(id).fields.forEach(function (f) {
      d[f.k] = f.type === 'checkbox' ? false : f.type === 'select' ? f.options[0][0] : '';
    });
    return d;
  };

  /* Build the text a code holds. Returns { text, errors: {field: message}, empty } */
  QRCore.build = function (type, d) {
    d = d || {};
    var e = {}, t = '';
    var def = QRCore.typeById(type);
    var visible = def.fields.filter(function (f) { return !f.show || f.show(d); });
    var empty = visible.filter(function (f) { return f.req; }).every(function (f) { return !has(d[f.k]); });
    visible.forEach(function (f) { if (f.req && !has(d[f.k])) e[f.k] = f.label + ' is needed'; });

    switch (type) {
      case 'link': {
        var u = normUrl(d.url);
        if (has(d.url) && !urlOk(u)) e.url = 'This doesn’t look like a web link';
        t = u; break;
      }
      case 'text': t = String(d.text || ''); break;
      case 'wifi': {
        var sec = d.security || 'WPA';
        if (sec !== 'nopass' && !has(d.password)) e.password = 'Password is needed';
        t = 'WIFI:T:' + sec + ';S:' + escWifi(d.ssid || '') + ';' +
          (sec !== 'nopass' ? 'P:' + escWifi(d.password || '') + ';' : '') +
          (d.hidden ? 'H:true;' : '') + ';';
        break;
      }
      case 'contact': {
        if (has(d.phone) && !phoneOk(d.phone)) e.phone = 'Use digits, with country code';
        if (has(d.email) && !emailOk(d.email)) e.email = 'This doesn’t look like an email';
        var L = ['BEGIN:VCARD', 'VERSION:3.0',
          'N:' + escCard(d.last || '') + ';' + escCard(d.first || '') + ';;;',
          'FN:' + escCard([d.first, d.last].filter(has).join(' '))];
        if (has(d.org)) L.push('ORG:' + escCard(d.org));
        if (has(d.title)) L.push('TITLE:' + escCard(d.title));
        if (has(d.phone)) L.push('TEL;TYPE=CELL:' + cleanPhone(d.phone));
        if (has(d.email)) L.push('EMAIL:' + d.email.trim());
        if (has(d.website)) L.push('URL:' + normUrl(d.website));
        if (has(d.address)) L.push('ADR:;;' + escCard(d.address) + ';;;;');
        L.push('END:VCARD');
        t = L.join('\n'); break;
      }
      case 'email': {
        if (has(d.to) && !emailOk(d.to)) e.to = 'This doesn’t look like an email';
        var q = [];
        if (has(d.subject)) q.push('subject=' + enc(d.subject));
        if (has(d.body)) q.push('body=' + enc(d.body));
        t = 'mailto:' + String(d.to || '').trim() + (q.length ? '?' + q.join('&') : '');
        break;
      }
      case 'sms':
        if (has(d.phone) && !phoneOk(d.phone)) e.phone = 'Use digits, with country code';
        t = 'SMSTO:' + cleanPhone(d.phone) + ':' + String(d.message || ''); break;
      case 'call':
        if (has(d.phone) && !phoneOk(d.phone)) e.phone = 'Use digits, with country code';
        t = 'tel:' + cleanPhone(d.phone); break;
      case 'whatsapp': {
        var w = cleanPhone(d.phone).replace(/^\+/, '');
        if (has(d.phone) && !/^\d{8,15}$/.test(w)) e.phone = 'Add the country code, like +91';
        t = 'https://wa.me/' + w + (has(d.message) ? '?text=' + enc(d.message) : '');
        break;
      }
      case 'map': {
        var query;
        if (d.mode === 'coords') {
          var la = parseFloat(d.lat), lo = parseFloat(d.lng);
          if (has(d.lat) && !(la >= -90 && la <= 90)) e.lat = 'Between -90 and 90';
          if (has(d.lng) && !(lo >= -180 && lo <= 180)) e.lng = 'Between -180 and 180';
          query = String(d.lat).trim() + ',' + String(d.lng).trim();
        } else query = String(d.address || '').trim();
        t = 'https://www.google.com/maps/search/?api=1&query=' + enc(query);
        break;
      }
      case 'event': {
        var end = d.end;
        if (has(d.start) && has(d.end) && d.end <= d.start) e.end = 'Must be after the start';
        if (has(d.start) && !has(end)) {
          var s = new Date(d.start); s.setHours(s.getHours() + 1);
          var p = function (n) { return (n < 10 ? '0' : '') + n; };
          end = s.getFullYear() + '-' + p(s.getMonth() + 1) + '-' + p(s.getDate()) + 'T' + p(s.getHours()) + ':' + p(s.getMinutes());
        }
        var E = ['BEGIN:VEVENT', 'SUMMARY:' + escCard(d.title || '')];
        if (has(d.start)) E.push('DTSTART:' + icsDate(d.start), 'DTEND:' + icsDate(end));
        if (has(d.location)) E.push('LOCATION:' + escCard(d.location));
        if (has(d.notes)) E.push('DESCRIPTION:' + escCard(d.notes));
        E.push('END:VEVENT');
        t = E.join('\n'); break;
      }
    }
    return { text: t, errors: e, empty: empty };
  };

  /* Short words describing saved content, never secrets. */
  QRCore.summary = function (type, d) {
    d = d || {};
    switch (type) {
      case 'link': return String(d.url || '');
      case 'text': return String(d.text || '').slice(0, 80);
      case 'wifi': return d.ssid || '';
      case 'contact': return [d.first, d.last].filter(has).join(' ');
      case 'email': return d.to || '';
      case 'sms': case 'call': case 'whatsapp': return d.phone || '';
      case 'map': return d.mode === 'coords' ? (d.lat + ', ' + d.lng) : (d.address || '');
      case 'event': return d.title || '';
    }
    return '';
  };

  /* ---------- QR matrix ---------- */
  QRCore.matrix = function (text, ecl) {
    var qr = QRCore.engine || (typeof qrcode !== 'undefined' ? qrcode : null);
    if (!qr) throw new Error('QR engine missing');
    qr.stringToBytes = qr.stringToBytesFuncs['UTF-8'];
    var q = qr(0, ecl || 'M');
    q.addData(text, 'Byte');
    try { q.make(); } catch (err) { throw new Error('Too much content for one code. Make it shorter.'); }
    var n = q.getModuleCount();
    return { n: n, dark: function (r, c) { return q.isDark(r, c); }, version: (n - 17) / 4 };
  };

  /* ---------- color ---------- */
  function hexRgb(h) {
    h = String(h || '#000').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  QRCore.luminance = function (hex) {
    var c = hexRgb(hex).map(function (v) {
      v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  QRCore.contrast = function (a, b) {
    var x = QRCore.luminance(a), y = QRCore.luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  QRCore.textOn = function (bg) {
    return QRCore.contrast(bg, '#ffffff') >= QRCore.contrast(bg, '#111318') ? '#ffffff' : '#111318';
  };

  /* ---------- shapes ---------- */
  function f(n) { return Math.round(n * 1000) / 1000; }
  // rounded rect with per-corner radius [tl, tr, br, bl], drawn clockwise
  function rr(x, y, w, h, r) {
    var tl = r[0], tr = r[1], br = r[2], bl = r[3];
    var s = 'M' + f(x + tl) + ' ' + f(y) + 'H' + f(x + w - tr);
    if (tr) s += 'A' + f(tr) + ' ' + f(tr) + ' 0 0 1 ' + f(x + w) + ' ' + f(y + tr);
    s += 'V' + f(y + h - br);
    if (br) s += 'A' + f(br) + ' ' + f(br) + ' 0 0 1 ' + f(x + w - br) + ' ' + f(y + h);
    s += 'H' + f(x + bl);
    if (bl) s += 'A' + f(bl) + ' ' + f(bl) + ' 0 0 1 ' + f(x) + ' ' + f(y + h - bl);
    s += 'V' + f(y + tl);
    if (tl) s += 'A' + f(tl) + ' ' + f(tl) + ' 0 0 1 ' + f(x + tl) + ' ' + f(y);
    return s + 'Z';
  }
  function circle(cx, cy, r) {
    return 'M' + f(cx - r) + ' ' + f(cy) + 'a' + f(r) + ' ' + f(r) + ' 0 1 1 ' + f(2 * r) + ' 0a' + f(r) + ' ' + f(r) + ' 0 1 1 ' + f(-2 * r) + ' 0Z';
  }
  function eyeShape(style, x, y, s, r) {
    if (style === 'circle') return circle(x + s / 2, y + s / 2, s / 2);
    if (style === 'rounded') return rr(x, y, s, s, [r, r, r, r]);
    if (style === 'leaf') return rr(x, y, s, s, [r * 1.6, 0, r * 1.6, 0]);
    return rr(x, y, s, s, [0, 0, 0, 0]);
  }
  QRCore.SHAPES = {
    dots: [['square', 'Square'], ['rounded', 'Rounded'], ['dots', 'Dots'], ['fluid', 'Fluid'], ['diamond', 'Diamond']],
    outer: [['square', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circle'], ['leaf', 'Leaf']],
    inner: [['square', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circle'], ['leaf', 'Leaf']]
  };
  // finder ring (7x7 minus 5x5), use with fill-rule evenodd
  QRCore.eyeRing = function (style, x, y) {
    return eyeShape(style, x, y, 7, 2.2) + eyeShape(style, x + 1, y + 1, 5, 1.3);
  };
  QRCore.eyeBall = function (style, x, y) { return eyeShape(style, x + 2, y + 2, 3, 0.9); };

  // on(r,c) says if a data module is dark; ox/oy offset in modules
  QRCore.dotsPath = function (on, n, style, ox, oy) {
    var out = [], r, c;
    if (style === 'square') {
      for (r = 0; r < n; r++) {
        for (c = 0; c < n; c++) {
          if (!on(r, c)) continue;
          var start = c;
          while (c + 1 < n && on(r, c + 1)) c++;
          out.push('M' + (ox + start) + ' ' + (oy + r) + 'h' + (c - start + 1) + 'v1h' + (start - c - 1) + 'Z');
        }
      }
      return out.join('');
    }
    for (r = 0; r < n; r++) {
      for (c = 0; c < n; c++) {
        if (!on(r, c)) continue;
        var x = ox + c, y = oy + r;
        if (style === 'dots') out.push(circle(x + 0.5, y + 0.5, 0.44));
        else if (style === 'rounded') out.push(rr(x + 0.06, y + 0.06, 0.88, 0.88, [0.3, 0.3, 0.3, 0.3]));
        else if (style === 'diamond') out.push('M' + f(x + 0.5) + ' ' + f(y - 0.02) + 'L' + f(x + 1.02) + ' ' + f(y + 0.5) + 'L' + f(x + 0.5) + ' ' + f(y + 1.02) + 'L' + f(x - 0.02) + ' ' + f(y + 0.5) + 'Z');
        else { // fluid
          var t = on(r - 1, c), b = on(r + 1, c), l = on(r, c - 1), rt = on(r, c + 1), R = 0.5;
          out.push(rr(x, y, 1, 1, [(!t && !l) ? R : 0, (!t && !rt) ? R : 0, (!b && !rt) ? R : 0, (!b && !l) ? R : 0]));
        }
      }
    }
    return out.join('');
  };

  /* ---------- style ---------- */
  QRCore.DEFAULT_STYLE = {
    fill: 'solid', fg: '#111318', fg2: '#2f55e4', angle: 45,
    bg: '#ffffff', transparent: false,
    eyeOn: false, eye: '#2f55e4',
    dots: 'square', outer: 'square', inner: 'square',
    logo: null, logoSize: 0.22, logoPad: true,
    ecl: 'auto', margin: 3,
    frame: 'none', label: 'Scan me', frameColor: '#111318'
  };
  QRCore.styleFill = function (s) {
    var o = {}, k;
    for (k in QRCore.DEFAULT_STYLE) o[k] = QRCore.DEFAULT_STYLE[k];
    for (k in s || {}) if (k in o) o[k] = s[k];
    return o;
  };
  QRCore.eclFor = function (s) { return s.ecl === 'auto' ? (s.logo ? 'H' : 'M') : s.ecl; };

  var uid = 0;
  function xml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* Draw a code as SVG.
     opt.px: output width in px. opt.noLogoImage / opt.noLabel leave those out (for hosts that add them as layers).
     Returns { svg, W, H, n, ecl, logoBox, labelBox } with boxes in viewBox units. */
  QRCore.render = function (text, style, opt) {
    opt = opt || {};
    var s = QRCore.styleFill(style);
    var ecl = QRCore.eclFor(s);
    var m = QRCore.matrix(text, ecl);
    var n = m.n, M = +s.margin, q = n + 2 * M, id = 'q' + (++uid) + Math.random().toString(36).slice(2, 6);

    // logo hole, centred, whole modules
    var hole = null, logoBox = null;
    if (s.logo) {
      var k = Math.round(n * Math.min(0.3, Math.max(0.1, +s.logoSize)));
      if ((n - k) % 2) k++;
      var st = (n - k) / 2;
      hole = { s: st, e: st + k };
    }
    function isEye(r, c) { return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7); }
    function on(r, c) {
      if (r < 0 || c < 0 || r >= n || c >= n) return false;
      if (isEye(r, c)) return false;
      if (hole && r >= hole.s && r < hole.e && c >= hole.s && c < hole.e) return false;
      return m.dark(r, c);
    }

    // frame layout
    var fr = s.frame, B = 1.4, band = 7, gap = 1.6, pillH = 6.4;
    var W = q, H = q, qx = 0, qy = 0;
    if (fr === 'bottom' || fr === 'top') { W = q + 2 * B; H = q + 2 * B + band; qx = B; qy = fr === 'top' ? B + band : B; }
    else if (fr === 'badge') { H = q + gap + pillH + 1; }
    var ox = qx + M, oy = qy + M;

    var defs = '', paint = s.fg;
    if (s.fill === 'linear' || s.fill === 'radial') {
      var cx = ox + n / 2, cy = oy + n / 2;
      if (s.fill === 'linear') {
        var a = (+s.angle || 0) * Math.PI / 180, dx = Math.cos(a) * n / 2, dy = Math.sin(a) * n / 2;
        defs += '<linearGradient id="' + id + 'g" gradientUnits="userSpaceOnUse" x1="' + f(cx - dx) + '" y1="' + f(cy - dy) + '" x2="' + f(cx + dx) + '" y2="' + f(cy + dy) + '">';
      } else {
        defs += '<radialGradient id="' + id + 'g" gradientUnits="userSpaceOnUse" cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(n * 0.62) + '">';
      }
      defs += '<stop offset="0" stop-color="' + xml(s.fg) + '"/><stop offset="1" stop-color="' + xml(s.fg2) + '"/>';
      defs += s.fill === 'linear' ? '</linearGradient>' : '</radialGradient>';
      paint = 'url(#' + id + 'g)';
    }
    var eyePaint = s.eyeOn ? s.eye : paint;

    var body = '';
    var fc = s.frameColor, tc = QRCore.textOn(fc);
    if (fr === 'bottom' || fr === 'top') {
      body += '<path fill="' + xml(fc) + '" fill-rule="evenodd" d="' + rr(0, 0, W, H, [3, 3, 3, 3]) + rr(qx, qy, q, q, [1.8, 1.8, 1.8, 1.8]) + '"/>';
      if (!s.transparent) body += '<path fill="' + xml(s.bg) + '" d="' + rr(qx, qy, q, q, [1.8, 1.8, 1.8, 1.8]) + '"/>';
    } else if (!s.transparent) {
      body += '<path fill="' + xml(s.bg) + '" d="' + rr(qx, qy, q, q, fr === 'badge' ? [1.8, 1.8, 1.8, 1.8] : [0, 0, 0, 0]) + '"/>';
    }

    body += '<path fill="' + paint + '" d="' + QRCore.dotsPath(on, n, s.dots, ox, oy) + '"/>';
    var eyes = [[0, 0], [n - 7, 0], [0, n - 7]], ring = '', ball = '';
    eyes.forEach(function (p) {
      ring += QRCore.eyeRing(s.outer, ox + p[0], oy + p[1]);
      ball += QRCore.eyeBall(s.inner, ox + p[0], oy + p[1]);
    });
    body += '<path fill="' + eyePaint + '" fill-rule="evenodd" d="' + ring + '"/>';
    body += '<path fill="' + eyePaint + '" d="' + ball + '"/>';

    if (hole) {
      var lx = ox + hole.s, ly = oy + hole.s, lk = hole.e - hole.s;
      if (s.logoPad) body += '<path fill="' + xml(s.transparent ? '#ffffff' : s.bg) + '" d="' + rr(lx + 0.25, ly + 0.25, lk - 0.5, lk - 0.5, [1, 1, 1, 1]) + '"/>';
      var ins = s.logoPad ? lk * 0.14 : 0.2;
      logoBox = { x: lx + ins, y: ly + ins, w: lk - 2 * ins, h: lk - 2 * ins };
      if (!opt.noLogoImage) {
        body += '<image href="' + xml(s.logo) + '" x="' + f(logoBox.x) + '" y="' + f(logoBox.y) + '" width="' + f(logoBox.w) + '" height="' + f(logoBox.h) + '" preserveAspectRatio="xMidYMid meet"/>';
      }
    }

    var labelBox = null, label = String(s.label || '').slice(0, 28);
    if (fr !== 'none' && label) {
      var maxW = (fr === 'badge' ? q - 2 : W - 4);
      var fs = Math.min(band * 0.52, maxW / (label.length * 0.62));
      var ly2;
      if (fr === 'badge') {
        var pw = Math.min(q, label.length * fs * 0.62 + 6);
        body += '<path fill="' + xml(fc) + '" d="' + rr((W - pw) / 2, q + gap, pw, pillH, [pillH / 2, pillH / 2, pillH / 2, pillH / 2]) + '"/>';
        ly2 = q + gap + pillH / 2;
      } else ly2 = fr === 'top' ? B + band / 2 + 0.2 : qy + q + (band + B) / 2 - 0.2;
      labelBox = { x: W / 2, y: ly2, fs: fs, color: tc, text: label };
      if (!opt.noLabel) {
        body += '<text x="' + f(W / 2) + '" y="' + f(ly2) + '" fill="' + tc + '" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="' + f(fs) + '" text-anchor="middle" dominant-baseline="central">' + xml(label) + '</text>';
      }
    }

    var px = opt.px || 512;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + f(W) + ' ' + f(H) + '" width="' + Math.round(px) + '" height="' + Math.round(px * H / W) + '" shape-rendering="geometricPrecision">' +
      (defs ? '<defs>' + defs + '</defs>' : '') + body + '</svg>';
    return { svg: svg, W: W, H: H, n: n, ecl: ecl, logoBox: logoBox, labelBox: labelBox };
  };

  /* Problems a scanner may have with this style. Each: { level: 'bad'|'warn', text } */
  QRCore.styleWarnings = function (style) {
    var s = QRCore.styleFill(style), out = [];
    var bg = s.transparent ? '#ffffff' : s.bg;
    var inks = s.fill === 'solid' ? [s.fg] : [s.fg, s.fg2];
    if (s.eyeOn) inks.push(s.eye);
    var worst = Math.min.apply(null, inks.map(function (c) { return QRCore.contrast(c, bg); }));
    if (worst < 2.5) out.push({ level: 'bad', text: 'Low contrast. Many phones won’t read it. Make the code darker or the background lighter.' });
    else if (worst < 4) out.push({ level: 'warn', text: 'Contrast is a bit low. Older phones may struggle.' });
    var lighter = inks.some(function (c) { return QRCore.luminance(c) > QRCore.luminance(bg); });
    if (lighter && worst >= 2.5) out.push({ level: 'warn', text: 'Light code on a dark background. Some scanners can’t read that.' });
    if (s.transparent) out.push({ level: 'warn', text: 'No background. Place it on a light surface.' });
    if (s.logo && QRCore.eclFor(s) !== 'H' && QRCore.eclFor(s) !== 'Q') out.push({ level: 'warn', text: 'A logo needs high error correction. Use Auto or High.' });
    if (+s.margin < 2) out.push({ level: 'warn', text: 'Small quiet zone. Leave space around the code when you print it.' });
    return out;
  };

  return QRCore;
});
