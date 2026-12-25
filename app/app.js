/* QR Studio app. Runs from a file, in a browser, or inside the Figma plugin (window.QR_HOST = 'figma'). */
(function () {
  'use strict';
  var HOST = window.QR_HOST || 'web';
  document.documentElement.classList.add('host-' + HOST);
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function icon(name) { return '<svg class="ic" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }

  /* ---------------- storage (this Mac only) ---------------- */
  var KEY = 'qrstudio.v1';
  var Store = {
    data: { styles: [], history: [], trash: [], settings: {}, guide: {}, last: null },
    load: function () {
      if (HOST === 'figma') {
        return new Promise(function (res) {
          function h(e) {
            var m = e.data && e.data.pluginMessage;
            if (m && m.type === 'store') { window.removeEventListener('message', h); res(m.data || null); }
          }
          window.addEventListener('message', h);
          parent.postMessage({ pluginMessage: { type: 'load-store' } }, '*');
          setTimeout(function () { res(null); }, 1500);
        });
      }
      try { return Promise.resolve(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return Promise.resolve(null); }
    },
    save: function () {
      if (HOST === 'figma') { parent.postMessage({ pluginMessage: { type: 'save-store', data: this.data } }, '*'); return true; }
      try { localStorage.setItem(KEY, JSON.stringify(this.data)); return true; }
      catch (e) {
        // full: drop oldest history and try again
        while (this.data.history.length > 5) {
          this.data.history.pop();
          try { localStorage.setItem(KEY, JSON.stringify(this.data)); toast('Storage was full, so old history was removed.'); return true; } catch (e2) { /* keep trimming */ }
        }
        toast('Storage is full. Remove a saved style or the logo.');
        return false;
      }
    }
  };

  /* ---------------- state ---------------- */
  var S = {
    type: 'link', data: {}, style: QRCore.styleFill(),
    fmt: 'png', px: 1024, mm: 50,
    touched: {}, trackOn: false, track: null, codeId: null, name: ''
  };
  QRCore.TYPES.forEach(function (t) { S.data[t.id] = QRCore.defaults(t.id); });
  var cur = null; // { text, svg info } of the code on screen

  /* ---------------- toast ---------------- */
  var toastTimer;
  function toast(text, actLabel, act) {
    var t = $('#toast'), b = $('#toast-act');
    // an open drawer blocks the page, so the toast moves into it to stay clickable
    var host = document.querySelector('dialog[open]') || document.body;
    if (t.parentNode !== host) host.appendChild(t);
    $('#toast-text').textContent = text;
    b.hidden = !actLabel;
    if (actLabel) { b.textContent = actLabel; b.onclick = function () { t.hidden = true; act(); }; }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, actLabel ? 10000 : 3200);
  }

  /* ---------------- content types ---------------- */
  function buildTypes() {
    $('#types').innerHTML = QRCore.TYPES.map(function (t) {
      return '<label class="type"><input type="radio" name="type" value="' + t.id + '">' + icon(t.id) + '<span>' + t.label + '</span></label>';
    }).join('');
    $('#types').addEventListener('change', function (e) {
      if (e.target.name !== 'type') return;
      S.type = e.target.value; S.touched = {};
      buildForm(); update();
    });
  }

  function buildForm() {
    $$('input[name="type"]').forEach(function (r) { r.checked = r.value === S.type; });
    var def = QRCore.typeById(S.type), d = S.data[S.type];
    $('#form').innerHTML = def.fields.map(function (f) {
      var id = 'f-' + f.k, v = d[f.k];
      if (f.type === 'checkbox') {
        return '<label class="check" data-k="' + f.k + '"><input type="checkbox" id="' + id + '" data-k="' + f.k + '"' + (v ? ' checked' : '') + '><span>' + esc(f.label) + '</span></label>';
      }
      var ctl;
      if (f.type === 'textarea') ctl = '<textarea class="input" id="' + id + '" data-k="' + f.k + '" rows="3" placeholder="' + esc(f.ph || '') + '">' + esc(v) + '</textarea>';
      else if (f.type === 'select') ctl = '<select class="input" id="' + id + '" data-k="' + f.k + '">' + f.options.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
      else {
        var type = f.type === 'url' ? 'text' : (f.type || 'text');
        var mode = f.type === 'url' ? ' inputmode="url" spellcheck="false" autocapitalize="off"' : f.type === 'tel' ? ' inputmode="tel"' : f.type === 'email' ? ' spellcheck="false" autocapitalize="off"' : '';
        ctl = '<input class="input" id="' + id + '" data-k="' + f.k + '" type="' + type + '" value="' + esc(v) + '" placeholder="' + esc(f.ph || '') + '"' + mode + '>';
      }
      return '<div class="field' + (f.half ? ' half' : '') + '" data-k="' + f.k + '"><label class="lbl" for="' + id + '">' + esc(f.label) + (f.req ? '' : ' <span class="hint">(optional)</span>') + '</label>' + ctl +
        (f.hint ? '<span class="hint">' + esc(f.hint) + '</span>' : '') + '<p class="err" data-err="' + f.k + '"></p></div>';
    }).join('');
    applyFieldVisibility();
  }
  function applyFieldVisibility() {
    var def = QRCore.typeById(S.type), d = S.data[S.type];
    def.fields.forEach(function (f) {
      var el = $('#form [data-k="' + f.k + '"]');
      if (el) el.hidden = f.show ? !f.show(d) : false;
    });
  }
  function onField(e) {
    var k = e.target.dataset.k; if (!k) return;
    S.data[S.type][k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (e.type === 'change') S.touched[k] = true;
    if (S.type === 'link' && k === 'url' && S.track) { /* link changed, tracked link no longer matches */ }
    applyFieldVisibility(); update();
  }
  function showErrors(errors) {
    $$('#form .field').forEach(function (el) {
      var k = el.dataset.k, msg = S.touched[k] ? errors[k] : '';
      el.classList.toggle('has-err', !!msg);
      var p = $('[data-err="' + k + '"]', el); if (p) p.textContent = msg || '';
      var input = $('[data-k="' + k + '"].input', el);
      if (input) { input.setAttribute('aria-invalid', msg ? 'true' : 'false'); if (msg) input.setAttribute('aria-describedby', 'e-' + k); }
      if (p) p.id = 'e-' + k;
    });
  }

  /* ---------------- scan tracking box (link type) ---------------- */
  function hasWorker() { var s = Store.data.settings; return !!(s.workerUrl && s.key); }
  function updateTrackBox(built) {
    var box = $('#track-box');
    if (S.type !== 'link') { box.hidden = true; return; }
    box.hidden = false;
    var ok = built && !built.empty && !Object.keys(built.errors).length;
    var html = '<label class="check"><input type="checkbox" id="trk"' + (S.trackOn ? ' checked' : '') + '><span>Editable link <span class="hint">· change the page later, count scans</span></span></label>';
    if (S.trackOn) {
      if (!hasWorker()) {
        html += '<p>Turn on free scan tracking first. It takes about 5 minutes, once, with no coding.</p><div class="track-line"><button class="btn small primary" type="button" data-guide="tracking">Open the free guide</button><button class="btn small" type="button" data-open="dlg-track">I have a worker</button></div>';
      } else if (S.track && ok && S.track.target === built.text) {
        html += '<div class="track-line">Code opens <a href="' + esc(S.track.short) + '" target="_blank" rel="noopener">' + esc(S.track.short) + '</a></div>' +
          '<div class="track-line"><span><span class="count" id="trk-count">' + (S.track.scans == null ? '…' : S.track.scans) + '</span> scans</span>' +
          '<button class="btn small" type="button" id="trk-stats">' + icon('chart') + 'Stats</button>' +
          '<button class="btn small" type="button" id="trk-refresh">' + icon('refresh') + 'Refresh</button>' +
          '<button class="btn small" type="button" id="trk-hist" aria-expanded="' + !!S.histOpen + '">' + icon('clock') + 'Link history</button></div>' +
          (S.histOpen ? histHtml() : '');
      } else if (S.track) {
        html += '<p>The link changed. Send the printed code here, or make a separate code.</p>' +
          '<div class="track-line"><button class="btn small primary" type="button" id="trk-change"' + (ok ? '' : ' disabled') + '>Update printed code</button>' +
          '<button class="btn small" type="button" id="trk-make"' + (ok ? '' : ' disabled') + '>Make separate code</button></div>';
      } else {
        html += '<div><button class="btn small primary" type="button" id="trk-make"' + (ok ? '' : ' disabled') + '>Make editable link</button></div>';
      }
    }
    // only touch the DOM when something changed, so a click in progress is not lost
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
  function onTrackBox(e) {
    var t = e.target.closest('button, input'); if (!t) return;
    if (t.id === 'trk' && e.type === 'change') { S.trackOn = t.checked; update(); }
    else if (t.id === 'trk-make' && e.type === 'click') makeTracked(t);
    else if (t.id === 'trk-change' && e.type === 'click') {
      var b = QRCore.build('link', S.data.link);
      t.disabled = true; t.textContent = 'Updating…';
      api('/api/links/' + encodeURIComponent(S.track.id), { method: 'PATCH', body: { url: b.text } }).then(function (j) {
        linkChanged(j.id, j.url); toast('Printed code now opens the new page'); if (S.histOpen) loadLinkHistory();
      }, function (err) { toast(err.message); t.disabled = false; t.textContent = 'Update printed code'; });
    }
    else if (t.id === 'trk-refresh' && e.type === 'click') refreshTracked(true);
    else if (t.id === 'trk-stats' && e.type === 'click') openStats(S.track, codeName());
    else if (t.id === 'trk-hist' && e.type === 'click') { S.histOpen = !S.histOpen; if (S.histOpen) loadLinkHistory(); else update(); }
    else if (t.dataset.histUrl && e.type === 'click') useOldLink(t);
    else if (t.dataset.guide != null && e.type === 'click') openGuide(t.dataset.guide);
    else if (t.dataset.open && e.type === 'click') openDialog(t.dataset.open);
  }
  function api(path, opts) {
    var st = Store.data.settings;
    opts = opts || {};
    return fetch(st.workerUrl.replace(/\/+$/, '') + path, {
      method: opts.method || 'GET',
      headers: { 'Authorization': 'Bearer ' + st.key, 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('The worker answered ' + r.status));
        return j;
      });
    }, function () { throw new Error('Can’t reach the worker. Check the address.'); });
  }
  function makeTracked(btn) {
    var b = QRCore.build('link', S.data.link), wasEditing = !!S.track;
    btn.disabled = true; btn.textContent = 'Making…';
    api('/api/links', { method: 'POST', body: { url: b.text, name: codeName() } }).then(function (j) {
      S.track = { id: j.id, short: j.short_url, target: b.text, scans: 0 };
      if (wasEditing) { S.codeId = null; S.name = ''; $('#code-name').value = ''; }
      update(); saveCode(); toast('Editable link ready. Saved in My codes.');
    }, function (err) { toast(err.message); btn.disabled = false; btn.textContent = 'Make editable link'; });
  }
  var histItems = null, histFor = null;
  function histHtml() {
    if (histFor !== (S.track && S.track.id) || !histItems) return '<div class="lhist"><p class="muted">Loading…</p></div>';
    if (!histItems.length) return '<div class="lhist"><p class="muted">No changes yet.</p></div>';
    var fmt = function (t) { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
    return '<ol class="lhist">' + histItems.map(function (h, i) {
      var range = fmt(h.set_at) + ' to ' + (i === 0 ? 'now' : fmt(histItems[i - 1].set_at));
      return '<li><div class="meta"><b>' + esc(h.url) + '</b><small>' + range + '</small></div>' +
        (i === 0 ? '<span class="tag on">Now</span>' : '<button class="btn small" type="button" data-hist-url="' + esc(h.url) + '">Use again</button>') + '</li>';
    }).join('') + '</ol>';
  }
  function loadLinkHistory() {
    if (!S.track) return;
    var id = S.track.id; histFor = id; histItems = null; update();
    api('/api/links/' + encodeURIComponent(id) + '/history').then(function (j) {
      if (histFor !== id) return;
      // the same page twice in a row is one entry
      histItems = j.history.filter(function (h, i, a) { return i === a.length - 1 || h.url !== a[i + 1].url; });
      update();
    }, function (err) { histItems = []; update(); toast(err.message); });
  }
  function useOldLink(btn) {
    var url = btn.dataset.histUrl;
    btn.disabled = true; btn.textContent = 'Switching…';
    api('/api/links/' + encodeURIComponent(S.track.id), { method: 'PATCH', body: { url: url } }).then(function (j) {
      linkChanged(j.id, j.url); toast('Printed code now opens ' + j.url.replace(/^https?:\/\//, '')); loadLinkHistory();
    }, function (err) { toast(err.message); btn.disabled = false; btn.textContent = 'Use again'; });
  }
  function refreshTracked(loud) {
    if (!S.track || !hasWorker()) return;
    api('/api/links/' + encodeURIComponent(S.track.id)).then(function (j) {
      S.track.scans = j.total; var c = $('#trk-count'); if (c) c.textContent = j.total;
      if (loud) toast(j.total + ' scans so far');
    }, function (err) { if (loud) toast(err.message); });
  }

  /* ---------------- scan stats (one editable link) ---------------- */
  // Shows everything the worker saves for each scan: time, country and device type.
  var statsFor = null, statsData = null, statsAllRecent = false;
  var DEVICE_NAMES = { phone: 'Phone', desktop: 'Desktop', tablet: 'Tablet', unknown: 'Unknown' };
  var regionNames = null;
  try { regionNames = new Intl.DisplayNames(undefined, { type: 'region' }); } catch (e) { /* older browser */ }
  function countryName(c) {
    if (!c || c === 'unknown' || c === 'XX') return 'Unknown';
    if (c === 'T1') return 'Tor network';
    try { return (regionNames && regionNames.of(c)) || c; } catch (e) { return c; }
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function pct(n, total) { if (!total) return '0%'; var p = n / total * 100; return (p > 0 && p < 1 ? '<1' : Math.round(p)) + '%'; }
  function fmtNum(n) { return Number(n || 0).toLocaleString(); }
  function shortDate(t) { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
  function longDate(t) { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }
  function clock(t) { return new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
  function ago(t) {
    var s = (Date.now() - t) / 1000, rtf;
    try { rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }); } catch (e) { return longDate(t); }
    if (s < 60) return 'Just now';
    if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
    if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
    if (s < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day');
    return longDate(t);
  }
  function whenLabel(t) {
    var d = new Date(t), today = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
    if (dayKey(d) === dayKey(today)) return 'Today, ' + clock(t);
    if (dayKey(d) === dayKey(y)) return 'Yesterday, ' + clock(t);
    return shortDate(t) + ', ' + clock(t);
  }
  function hourLabel(h) {
    var d = new Date(2026, 0, 1, h);
    return d.toLocaleTimeString(undefined, { hour: 'numeric' });
  }
  function weekdayName(i, style) { return new Date(2026, 0, 4 + i).toLocaleDateString(undefined, { weekday: style || 'short' }); } // Jan 4 2026 is a Sunday

  function openStats(track, name) {
    if (!track) return;
    if (!hasWorker()) { toast('Connect scan tracking to see stats.'); openDialog('dlg-track'); return; }
    statsFor = { id: track.id, short: track.short, target: track.target, name: name }; statsData = null; statsAllRecent = false;
    $('#t-stats').textContent = name || 'Scan stats';
    $('#st-dest').textContent = track.target ? 'Opens ' + track.target.replace(/^https?:\/\//, '') : '';
    renderStats();
    var d = $('#dlg-stats'); if (!d.open) d.showModal();
    loadStats();
  }
  function loadStats() {
    if (!statsFor) return;
    var id = statsFor.id, btn = $('#st-refresh');
    btn.disabled = true;
    api('/api/links/' + encodeURIComponent(id) + '?tz=' + (-new Date().getTimezoneOffset())).then(function (j) {
      if (!statsFor || statsFor.id !== id) return;
      statsData = j; btn.disabled = false; markGuide('stats');
      if (j.url) { statsFor.target = j.url; $('#st-dest').textContent = 'Opens ' + j.url.replace(/^https?:\/\//, ''); }
      if (S.track && S.track.id === id) { S.track.scans = j.total; var c = $('#trk-count'); if (c) c.textContent = j.total; }
      if (serverLinks[id]) { serverLinks[id].scans = j.total; if ($('#dlg-history').open) renderCodes(); }
      renderStats();
    }, function (err) {
      if (!statsFor || statsFor.id !== id) return;
      btn.disabled = false; statsData = { error: err.message }; renderStats();
    });
  }

  function barsHtml(items, opt) {
    // items: [{ n, label, tip, now }]
    var max = Math.max.apply(null, items.map(function (x) { return x.n; }).concat([0]));
    return '<div class="bars' + (opt && opt.cls ? ' ' + opt.cls : '') + '">' + items.map(function (x) {
      var h = max ? Math.max(x.n ? 4 : 0, Math.round(x.n / max * 100)) : 0;
      return '<span class="bar' + (x.now ? ' now' : '') + (x.n && x.n === max ? ' peak' : '') + '" tabindex="-1" data-tip="' + esc(x.tip) + '">' +
        '<i style="height:' + h + '%"></i></span>';
    }).join('') + '</div>';
  }
  function meterRows(rows, total) {
    // rows: [{ label, code, n }]
    var max = Math.max.apply(null, rows.map(function (r) { return r.n; }).concat([1]));
    return '<ul class="meters">' + rows.map(function (r) {
      return '<li><span class="m-label">' + (r.code ? '<span class="cc">' + esc(r.code) + '</span>' : '') + esc(r.label) + '</span>' +
        '<span class="m-track"><i style="width:' + Math.max(2, Math.round(r.n / max * 100)) + '%"></i></span>' +
        '<span class="m-num"><b class="count">' + fmtNum(r.n) + '</b><small>' + pct(r.n, total) + '</small></span></li>';
    }).join('') + '</ul>';
  }
  function card(title, sub, body, cls) {
    return '<section class="st-card' + (cls ? ' ' + cls : '') + '"><header><h3>' + esc(title) + '</h3>' + (sub ? '<small>' + sub + '</small>' : '') + '</header>' + body + '</section>';
  }

  function renderStats() {
    var body = $('#st-body'), j = statsData;
    if (!j) { body.innerHTML = '<div class="st-loading">' + icon('clock') + 'Loading scans…</div>'; return; }
    if (j.error) {
      body.innerHTML = '<div class="st-empty">' + icon('alert') + '<b>Couldn’t load the stats</b><span>' + esc(j.error) + '</span></div>';
      return;
    }
    var total = j.total || 0, days = j.days || [], since30 = 0;
    // fill in every day of the last 30, including days with no scans
    var byDay = {}; days.forEach(function (d) { byDay[d.day] = d.n; });
    var series = [], d0 = new Date(); d0.setHours(12, 0, 0, 0);
    for (var i = 29; i >= 0; i--) {
      var d = new Date(d0); d.setDate(d.getDate() - i);
      var k = dayKey(d), n = byDay[k] || 0; since30 += n;
      series.push({ key: k, date: d, n: n });
    }
    var last30 = j.last_30 != null ? j.last_30 : since30;
    var last7 = j.last_7 != null ? j.last_7 : series.slice(-7).reduce(function (a, x) { return a + x.n; }, 0);
    var lastScan = j.last_scan || (j.recent && j.recent[0] && j.recent[0].at) || (serverLinks[j.id] && serverLinks[j.id].last_scan) || null;
    var newer = j.hours != null && j.recent != null; // the worker before Dec 2026 sends days, countries and devices only

    var kpis = '<dl class="kpis">' +
      '<div class="kpi main"><dt>All scans</dt><dd>' + fmtNum(total) + '</dd>' + (j.first_scan ? '<small>Since ' + esc(longDate(j.first_scan)) + '</small>' : '<small>Since the code was made</small>') + '</div>' +
      '<div class="kpi"><dt>Last 30 days</dt><dd>' + fmtNum(last30) + '</dd></div>' +
      '<div class="kpi"><dt>Last 7 days</dt><dd>' + fmtNum(last7) + '</dd></div>' +
      '<div class="kpi"><dt>Last scan</dt><dd class="txt">' + (lastScan ? esc(ago(lastScan)) : (total ? '–' : 'None yet')) + '</dd>' + (lastScan ? '<small>' + esc(whenLabel(lastScan)) + '</small>' : '') + '</div>' +
      '</dl>';

    if (!total) {
      body.innerHTML = kpis + '<div class="st-empty">' + icon('chart') + '<b>No scans yet</b><span>Print or share the code. Each scan shows up here with its time, country and device.</span></div>' + privacyNote(j);
      return;
    }

    // by day
    var peak = series.reduce(function (a, x) { return x.n > a.n ? x : a; }, { n: 0 });
    var dayBars = barsHtml(series.map(function (x, i) {
      return { n: x.n, now: i === series.length - 1, tip: (i === series.length - 1 ? 'Today' : shortDate(x.date)) + ' · ' + plural(x.n, 'scan') };
    }), { cls: 'days' });
    var dayAxis = '<div class="axis"><span>' + esc(shortDate(series[0].date)) + '</span><span>' + esc(shortDate(series[15].date)) + '</span><span>Today</span></div>';
    var daySub = last30 ? 'Busiest: ' + esc(shortDate(peak.date)) + ', ' + plural(peak.n, 'scan') : 'No scans in the last 30 days';
    var html = kpis + card('Scans by day', daySub, '<div class="chart" role="img" aria-label="' + esc(plural(last30, 'scan') + ' in the last 30 days. ' + daySub) + '">' + dayBars + dayAxis + '</div>', 'wide');

    // devices + countries
    var devs = (j.devices || []).map(function (x) { return { label: DEVICE_NAMES[x.device] || (x.device ? x.device.charAt(0).toUpperCase() + x.device.slice(1) : 'Unknown'), n: x.n }; });
    var phone = (j.devices || []).filter(function (x) { return x.device === 'phone'; })[0];
    var devSub = phone ? pct(phone.n, total) + ' on a phone' : '';
    var ctry = (j.countries || []).map(function (x) { return { label: countryName(x.country), code: x.country && x.country !== 'unknown' ? x.country : '', n: x.n }; });
    var listed = ctry.reduce(function (a, x) { return a + x.n; }, 0);
    if (total > listed) ctry.push({ label: 'Other countries', n: total - listed });
    var nC = j.country_count != null ? j.country_count : ctry.filter(function (x) { return x.code; }).length;
    html += '<div class="st-pair">' +
      card('Devices', devSub, meterRows(devs, total)) +
      card('Countries', nC ? plural(nC, 'country', 'countries') : '', meterRows(ctry, total)) + '</div>';

    if (newer) {
      // time of day + weekday, in the viewer's time zone
      var hours = []; for (var h = 0; h < 24; h++) hours.push(0);
      j.hours.forEach(function (x) { hours[x.hour] = x.n; });
      var topH = hours.indexOf(Math.max.apply(null, hours));
      var hourBars = barsHtml(hours.map(function (n, h) { return { n: n, tip: hourLabel(h) + '–' + hourLabel((h + 1) % 24) + ' · ' + plural(n, 'scan') }; }), { cls: 'hours' });
      var hourAxis = '<div class="axis"><span>' + esc(hourLabel(0)) + '</span><span>' + esc(hourLabel(6)) + '</span><span>' + esc(hourLabel(12)) + '</span><span>' + esc(hourLabel(18)) + '</span><span>' + esc(hourLabel(0)) + '</span></div>';
      var wk = [0, 0, 0, 0, 0, 0, 0]; j.weekdays.forEach(function (x) { wk[x.weekday] = x.n; });
      var order = [1, 2, 3, 4, 5, 6, 0]; // Monday first
      var topW = wk.indexOf(Math.max.apply(null, wk));
      var wkBars = barsHtml(order.map(function (w) { return { n: wk[w], tip: weekdayName(w, 'long') + ' · ' + plural(wk[w], 'scan') }; }), { cls: 'week' });
      var wkAxis = '<div class="axis seven">' + order.map(function (w) { return '<span>' + esc(weekdayName(w, 'narrow')) + '</span>'; }).join('') + '</div>';
      html += '<div class="st-pair">' +
        card('Time of day', 'Most scans ' + esc(hourLabel(topH)) + '–' + esc(hourLabel((topH + 1) % 24)), '<div class="chart" role="img" aria-label="Scans by hour of the day. Most scans between ' + esc(hourLabel(topH)) + ' and ' + esc(hourLabel((topH + 1) % 24)) + '.">' + hourBars + hourAxis + '</div>') +
        card('Day of the week', 'Busiest on ' + esc(weekdayName(topW, 'long')), '<div class="chart" role="img" aria-label="Scans by day of the week. Busiest on ' + esc(weekdayName(topW, 'long')) + '.">' + wkBars + wkAxis + '</div>') +
        '</div>';

      // latest scans
      var rec = j.recent || [], shown = statsAllRecent ? rec : rec.slice(0, 8);
      var rows = shown.map(function (x) {
        return '<li><span class="r-when">' + esc(whenLabel(x.at)) + '</span>' +
          '<span class="r-where">' + (x.country && x.country !== 'unknown' ? '<span class="cc">' + esc(x.country) + '</span>' : '') + esc(countryName(x.country)) + '</span>' +
          '<span class="r-dev">' + esc(DEVICE_NAMES[x.device] || x.device || 'Unknown') + '</span></li>';
      }).join('');
      var more = rec.length > 8 ? '<button class="btn link-btn" type="button" id="st-more">' + (statsAllRecent ? 'Show fewer' : 'Show latest ' + rec.length) + '</button>' : '';
      html += card('Latest scans', rec.length < total ? 'Newest ' + rec.length + ' of ' + fmtNum(total) : '', '<ul class="recent">' + rows + '</ul>' + more, 'wide');
    } else {
      html += '<div class="st-note">' + icon('alert') + '<span>Time of day, day of the week and the latest scans show here once your worker is updated. Run <code>npm run deploy</code> in the worker folder. <button class="btn link-btn inline" type="button" data-guide="tracking">See the guide</button></span></div>';
    }
    body.innerHTML = html + privacyNote(j);
  }
  function privacyNote(j) {
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* skip */ }
    return '<p class="st-foot">Saved with each scan: time, country and device type. Never saved: IP address, cookies.' + (tz ? ' Times are in your time zone (' + esc(tz.replace(/_/g, ' ')) + ').' : '') + ' <button class="btn link-btn inline" type="button" data-guide="stats">Free setup guide</button></p>';
  }

  /* ---------------- style controls ---------------- */
  var NUM = { angle: 1, logoSize: 1, margin: 1 };
  function syncStyleUI() {
    var s = S.style;
    $$('[data-s]').forEach(function (el) {
      var k = el.dataset.s;
      if (el.type === 'radio') el.checked = el.value === String(s[k]);
      else if (el.type === 'checkbox') el.checked = !!s[k];
      else el.value = s[k];
    });
    $$('[data-hex]').forEach(function (el) { el.textContent = s[el.dataset.hex]; });
    $('[data-out="angle"]').textContent = s.angle + '°';
    $('[data-out="logoSize"]').textContent = Math.round(s.logoSize * 100) + '%';
    $('[data-out="margin"]').textContent = s.margin;
    $$('.grad-only').forEach(function (el) { el.hidden = s.fill === 'solid'; });
    $$('.grad-linear').forEach(function (el) { el.hidden = s.fill !== 'linear'; });
    $$('.eye-only').forEach(function (el) { el.hidden = !s.eyeOn; });
    $$('.frame-only').forEach(function (el) { el.hidden = s.frame === 'none'; });
    $('#fg-label').textContent = s.fill === 'solid' ? 'Code' : 'From';
    var drop = $('#logo-drop');
    drop.classList.toggle('has', !!s.logo);
    if (s.logo) $('#logo-img').src = s.logo; else $('#logo-img').removeAttribute('src');
    $('#logo-remove').hidden = !s.logo;
    $$('[data-s="logoSize"], [data-s="logoPad"]').forEach(function (el) { el.disabled = !s.logo; });
  }
  function onStyle(e) {
    var el = e.target, k = el.dataset.s; if (!k) return;
    var v = el.type === 'checkbox' ? el.checked : el.value;
    if (NUM[k]) v = parseFloat(v);
    if (k === 'label') v = v.slice(0, 28);
    S.style[k] = v;
    syncStyleUI(); update();
  }

  var SAMPLE = ['10110', '11011', '01101', '11010', '10111'];
  function sampleOn(r, c) { return r >= 0 && c >= 0 && r < 5 && c < 5 && SAMPLE[r][c] === '1'; }
  function buildPickers() {
    function tiles(el, list, name, svgFor) {
      el.innerHTML = list.map(function (o) {
        return '<label class="tile"><input type="radio" name="' + name + '" value="' + o[0] + '" data-s="' + name + '">' + svgFor(o[0]) + '<span>' + o[1] + '</span></label>';
      }).join('');
    }
    tiles($('#pick-dots'), QRCore.SHAPES.dots, 'dots', function (v) {
      return '<svg viewBox="-0.5 -0.5 6 6" aria-hidden="true"><path d="' + QRCore.dotsPath(sampleOn, 5, v, 0, 0) + '"/></svg>';
    });
    tiles($('#pick-outer'), QRCore.SHAPES.outer, 'outer', function (v) {
      return '<svg viewBox="-0.5 -0.5 8 8" aria-hidden="true"><path fill-rule="evenodd" d="' + QRCore.eyeRing(v, 0, 0) + '"/><path d="' + QRCore.eyeBall(v, 0, 0) + '"/></svg>';
    });
    tiles($('#pick-inner'), QRCore.SHAPES.inner, 'inner', function (v) {
      return '<svg viewBox="-0.5 -0.5 8 8" aria-hidden="true"><path fill-rule="evenodd" opacity=".25" d="' + QRCore.eyeRing('square', 0, 0) + '"/><path d="' + QRCore.eyeBall(v, 0, 0) + '"/></svg>';
    });
  }

  var PRESETS = [
    { name: 'Ink', fill: 'solid', fg: '#111318', bg: '#ffffff' },
    { name: 'Cobalt', fill: 'solid', fg: '#2f55e4', bg: '#ffffff' },
    { name: 'Forest', fill: 'solid', fg: '#0d5b44', bg: '#ffffff' },
    { name: 'Plum', fill: 'solid', fg: '#5a2a85', bg: '#ffffff' },
    { name: 'Ember', fill: 'linear', fg: '#c2261e', fg2: '#b45309', angle: 45, bg: '#ffffff' },
    { name: 'Ocean', fill: 'linear', fg: '#123c8c', fg2: '#0a6f6b', angle: 90, bg: '#ffffff' },
    { name: 'Dusk', fill: 'radial', fg: '#6b2fd6', fg2: '#1b1d48', bg: '#ffffff' },
    { name: 'On sand', fill: 'solid', fg: '#2b2118', bg: '#f3e9d8' }
  ];
  function buildPresets() {
    $('#presets').innerHTML = PRESETS.map(function (p, i) {
      var paint = p.fill === 'solid' ? p.fg : p.fill === 'linear' ? 'linear-gradient(' + (p.angle + 90) + 'deg,' + p.fg + ',' + p.fg2 + ')' : 'radial-gradient(' + p.fg + ',' + p.fg2 + ')';
      return '<button type="button" class="swatch" data-preset="' + i + '" aria-label="' + p.name + ' colors" title="' + p.name + '" style="background:' + paint + ';box-shadow:inset 0 0 0 3px ' + p.bg + ', 0 0 0 1px rgba(17,19,24,.12)"></button>';
    }).join('');
    $('#presets').addEventListener('click', function (e) {
      var b = e.target.closest('[data-preset]'); if (!b) return;
      var p = PRESETS[+b.dataset.preset];
      ['fill', 'fg', 'fg2', 'angle', 'bg'].forEach(function (k) { if (p[k] != null) S.style[k] = p[k]; });
      S.style.transparent = false; S.style.eyeOn = false;
      syncStyleUI(); update();
    });
  }

  function loadLogo(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) { toast('Use a PNG, JPG, SVG or WebP image.'); return; }
    if (file.size > 8 * 1024 * 1024) { toast('That image is over 8 MB. Try a smaller one.'); return; }
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 512, w = img.naturalWidth || max, h = img.naturalHeight || max, k = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        S.style.logo = cv.toDataURL('image/png');
        syncStyleUI(); update();
      };
      img.onerror = function () { toast('This image could not be opened.'); };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  /* ---------------- render ---------------- */
  function currentBuild() {
    var b = QRCore.build(S.type, S.data[S.type]);
    var text = b.text;
    if (S.type === 'link' && S.trackOn && S.track && S.track.target === b.text) text = S.track.short;
    return { b: b, text: text };
  }
  function idle(msg) {
    var r = QRCore.render('https://example.com/qr-studio', S.style, { px: 600 });
    $('#stage').innerHTML = r.svg + '<p class="idle-msg">' + esc(msg) + '</p>';
    $('#stage').classList.add('idle');
    cur = null;
    setStatus([{ cls: 'wait', ic: 'clock', text: 'The scan check runs once the code is ready.' }]);
    $('#download').disabled = true; $('#insert').disabled = true;
  }
  var persistTimer;
  function update() {
    var c = currentBuild(), b = c.b;
    showErrors(b.errors);
    updateTrackBox(b);
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      Store.data.last = { type: S.type, data: S.data, style: S.style, trackOn: S.trackOn, track: S.track, codeId: S.codeId, name: S.name, fmt: S.fmt, px: S.px, mm: S.mm };
      Store.save();
    }, 500);
    var nErr = Object.keys(b.errors).length;
    if (b.empty) return idle('Fill in the ' + QRCore.typeById(S.type).fields.filter(function (f) { return f.req; })[0].label.toLowerCase() + ' to make your code');
    if (nErr) return idle('Check the fields marked in red');
    if (S.type === 'link' && S.trackOn && hasWorker() && !(S.track && S.track.target === b.text)) return idle('Click Make editable link to finish your code');
    try {
      var r = QRCore.render(c.text, S.style, { px: 600 });
      $('#stage').innerHTML = r.svg;
      $('#stage').classList.remove('idle');
      cur = { text: c.text, r: r };
      $('#download').disabled = false; $('#insert').disabled = false;
      scheduleCheck();
    } catch (err) { idle(err.message); }
  }

  /* ---------------- scan check ---------------- */
  function toCanvas(text, px, whiteBg, opt) {
    opt = opt || {};
    var r = QRCore.render(text, S.style, { px: px });
    var w = Math.round(px), h = Math.round(px * r.H / r.W);
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' }));
      var img = new Image();
      img.onload = function () {
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d');
        if (whiteBg) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
        if (opt.blur) ctx.filter = 'blur(' + (px / r.W * opt.blur) + 'px)'; // like a phone camera
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        res({ canvas: cv, r: r });
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Could not draw the code')); };
      img.src = url;
    });
  }
  function decodes(text, px, blur) {
    return toCanvas(text, px, true, { blur: blur }).then(function (o) {
      var ctx = o.canvas.getContext('2d'), d = ctx.getImageData(0, 0, o.canvas.width, o.canvas.height);
      var res = jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' });
      return !!res && res.data === text;
    }).catch(function () { return false; });
  }
  var checkTimer, checkSeq = 0;
  function scheduleCheck() {
    clearTimeout(checkTimer);
    setStatus([{ cls: 'wait', ic: 'clock', text: 'Checking that it scans…' }]);
    checkTimer = setTimeout(runCheck, 320);
  }
  function runCheck() {
    var seq = ++checkSeq, c = cur; if (!c) return;
    var warns = QRCore.styleWarnings(S.style);
    // The decoder is stricter than phone cameras about gaps between dots,
    // so a size counts as readable if a sharp or a slightly blurred copy reads.
    function anyOf(tries) {
      return tries.reduce(function (p, t) {
        return p.then(function (ok) { return ok || decodes(c.text, t[0], t[1]); });
      }, Promise.resolve(false));
    }
    anyOf([[400, 0], [400, 0.35], [560, 0], [560, 0.35], [720, 0], [720, 0.35], [560, 0.5]]).then(function (big) {
      return (big ? anyOf([[240, 0], [240, 0.25], [200, 0], [280, 0]]) : Promise.resolve(false)).then(function (small) {
        if (seq !== checkSeq) return;
        var list = [], risky = warns.some(function (w) { return w.level === 'bad'; });
        if (big && small && !risky) list.push({ cls: 'ok', ic: 'check', text: 'Scans well', sub: c.r.n + ' × ' + c.r.n + ' grid · error correction ' + ({ L: 'low', M: 'medium', Q: 'quartile', H: 'high' })[c.r.ecl] + '.' });
        else if (big && small) list.push({ cls: 'warn', ic: 'alert', text: 'Our check reads it, but phone cameras may not.' });
        else if (big) list.push({ cls: 'warn', ic: 'alert', text: 'Scans only when printed large', sub: 'Keep it at least 3 cm wide, or use a simpler pattern.' });
        else list.push({ cls: 'bad', ic: 'alert', text: 'Doesn’t scan', sub: 'Try more contrast, a smaller logo or the Square pattern.' });
        warns.forEach(function (w) { list.push({ cls: w.level, ic: 'alert', text: w.text }); });
        setStatus(list);
      });
    });
  }
  function setStatus(list) {
    $('#check').innerHTML = list.map(function (s) {
      return '<div class="status ' + s.cls + '">' + icon(s.ic) + '<div>' + esc(s.text) + (s.sub ? '<small>' + esc(s.sub) + '</small>' : '') + '</div></div>';
    }).join('');
  }

  /* ---------------- export ---------------- */
  var SIZES = { png: [512, 1024, 2048, 4000], svg: [512, 1024, 2048, 4000], pdf: [25, 50, 100, 200] };
  var LIMITS = { png: [64, 4000], svg: [64, 20000], pdf: [10, 1000] };
  function syncExportUI() {
    var f = S.fmt, isPdf = f === 'pdf';
    $$('input[name="fmt"]').forEach(function (r) { r.checked = r.value === f; });
    $('#size-lbl').textContent = isPdf ? 'Print width' : 'Width';
    $('#size-unit').textContent = isPdf ? 'mm' : 'px';
    var v = isPdf ? S.mm : S.px, lim = LIMITS[f];
    var inp = $('#size'); inp.min = lim[0]; inp.max = lim[1]; inp.value = v;
    $('#size-presets').innerHTML = SIZES[f].map(function (n) {
      return '<button type="button" class="chip" data-size="' + n + '" aria-pressed="' + (n === v) + '">' + n + (isPdf ? ' mm' : '') + '</button>';
    }).join('');
    $('#download span').textContent = 'Download ' + f.toUpperCase();
    checkSize();
  }
  function checkSize() {
    var f = S.fmt, lim = LIMITS[f], v = f === 'pdf' ? S.mm : S.px, err = $('#size-err');
    var bad = !(v >= lim[0] && v <= lim[1]);
    err.hidden = !bad;
    err.textContent = bad ? 'Use ' + lim[0] + ' to ' + lim[1] + (f === 'pdf' ? ' mm' : ' px') + '.' : '';
    return !bad;
  }
  function saveBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function fileName(ext) {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    var slug = codeName().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    return 'qr-' + (slug || S.type) + '-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.' + ext;
  }
  function makePdf(jpeg, iw, ih, pw, ph) {
    var te = new TextEncoder(), parts = [], len = 0, offs = [];
    function push(x) { var b = typeof x === 'string' ? te.encode(x) : x; parts.push(b); len += b.length; }
    function obj(n, body) { offs[n] = len; push(n + ' 0 obj\n'); body(); push('\nendobj\n'); }
    pw = pw.toFixed(2); ph = ph.toFixed(2);
    push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    obj(1, function () { push('<< /Type /Catalog /Pages 2 0 R >>'); });
    obj(2, function () { push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'); });
    obj(3, function () { push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'); });
    obj(4, function () {
      push('<< /Type /XObject /Subtype /Image /Width ' + iw + ' /Height ' + ih + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
      push(jpeg); push('\nendstream');
    });
    var content = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im0 Do Q';
    obj(5, function () { push('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'); });
    var xref = len, x = 'xref\n0 6\n0000000000 65535 f \n';
    for (var i = 1; i <= 5; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    push(x + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function download() {
    if (!cur) return;
    if (!checkSize()) { $('#size').focus(); return; }
    var f = S.fmt, text = cur.text, btn = $('#download');
    btn.disabled = true;
    var done = function () { btn.disabled = false; saveCode(f); toast('Downloaded. Saved in My codes.'); };
    var fail = function (e) { btn.disabled = false; toast(e.message || 'Download failed'); };
    if (f === 'svg') {
      var r = QRCore.render(text, S.style, { px: S.px });
      saveBlob(new Blob([r.svg], { type: 'image/svg+xml' }), fileName('svg')); done();
    } else if (f === 'png') {
      toCanvas(text, S.px, false).then(function (o) {
        o.canvas.toBlob(function (b) { if (!b) return fail(new Error('This size is too big for your browser.')); saveBlob(b, fileName('png')); done(); }, 'image/png');
      }, fail);
    } else {
      var px = Math.min(4000, Math.max(300, Math.round(S.mm / 25.4 * 300)));
      toCanvas(text, px, true).then(function (o) {
        var data = o.canvas.toDataURL('image/jpeg', 0.95), bin = atob(data.split(',')[1]), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var pw = S.mm * 72 / 25.4, ph = pw * o.r.H / o.r.W;
        saveBlob(makePdf(bytes, o.canvas.width, o.canvas.height, pw, ph), fileName('pdf')); done();
      }, fail);
    }
  }
  function insertFigma() {
    if (!cur) return;
    var r = QRCore.render(cur.text, S.style, { px: 400, noLogoImage: true, noLabel: true });
    parent.postMessage({ pluginMessage: {
      type: 'insert', svg: r.svg, W: r.W, H: r.H, px: 400,
      logo: S.style.logo ? { dataUrl: S.style.logo, box: r.logoBox } : null,
      label: r.labelBox, name: 'QR code · ' + QRCore.typeById(S.type).label
    } }, '*');
    saveCode('figma');
  }

  /* ---------------- saved styles ---------------- */
  function thumb(text, style, px) {
    try { return QRCore.render(text, style, { px: px }).svg.replace('<svg ', '<svg class="thumb" aria-hidden="true" '); }
    catch (e) { return ''; }
  }
  function renderStyles() {
    $('#styles').innerHTML = Store.data.styles.map(function (s) {
      return '<button type="button" class="sstyle" data-apply="' + s.id + '" title="Use ' + esc(s.name) + '">' + thumb('QR', s.style, 30) + '<span>' + esc(s.name) + '</span>' +
        '<span class="del" role="button" tabindex="0" data-del="' + s.id + '" aria-label="Delete ' + esc(s.name) + '">' + icon('x') + '</span></button>';
    }).join('');
  }
  function onStyles(e) {
    var del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      var i = Store.data.styles.findIndex(function (s) { return s.id === del.dataset.del; });
      if (i < 0) return;
      var gone = Store.data.styles.splice(i, 1)[0];
      Store.save(); renderStyles();
      toast('Deleted “' + gone.name + '”', 'Undo', function () { Store.data.styles.splice(i, 0, gone); Store.save(); renderStyles(); });
      return;
    }
    var ap = e.target.closest('[data-apply]');
    if (ap) {
      var s = Store.data.styles.find(function (x) { return x.id === ap.dataset.apply; });
      if (!s) return;
      S.style = QRCore.styleFill(clone(s.style)); syncStyleUI(); update(); toast('Using “' + s.name + '”');
    }
  }
  function saveStyle() {
    var name = $('#save-name').value.trim() || ('Style ' + (Store.data.styles.length + 1));
    Store.data.styles.unshift({ id: newId(), name: name, style: clone(S.style) });
    if (Store.save()) { renderStyles(); toast('Style saved'); }
    else Store.data.styles.shift();
    $('#save-row').hidden = true; $('#save-style').hidden = false;
  }

  /* ---------------- my codes ---------------- */
  // Every code you download is kept here. Downloading again while editing updates the same entry.
  function defaultName() {
    var s = QRCore.summary(S.type, S.data[S.type]).replace(/^https?:\/\/(www\.)?/, '');
    return QRCore.typeById(S.type).label + (s ? ' · ' + s.slice(0, 40) : '');
  }
  function codeName() { return (S.name || '').trim() || defaultName(); }
  function findCode(id) { return Store.data.history.find(function (h) { return h.id === id; }); }
  function saveCode(fmt) {
    if (!cur) return;
    var x = S.codeId && findCode(S.codeId);
    var fields = { at: Date.now(), type: S.type, data: clone(S.data[S.type]), style: clone(S.style), text: cur.text, name: codeName(), track: S.trackOn && S.track ? clone(S.track) : null };
    if (fmt) fields.fmt = fmt;
    if (x) Object.assign(x, fields);
    else {
      x = Object.assign({ id: newId(), fmt: fmt || '' }, fields);
      Store.data.history.unshift(x);
      Store.data.history = Store.data.history.slice(0, 60);
    }
    S.codeId = x.id;
    Store.save(); syncEditBanner();
  }
  function newCode() {
    S.histOpen = false;
    S.codeId = null; S.name = ''; S.track = null; S.touched = {};
    S.data[S.type] = QRCore.defaults(S.type);
    $('#code-name').value = '';
    buildForm(); syncEditBanner(); update();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function syncEditBanner() {
    var x = S.codeId && findCode(S.codeId), b = $('#edit-banner');
    b.hidden = !x;
    if (!x) return;
    $('#edit-title').textContent = 'Editing “' + x.name + '”';
    $('#edit-sub').textContent = x.track
      ? 'Editable link. Change the link and printed copies open the new page.'
      : 'Printed copies won’t change. Download again to use your edits.';
  }
  function editCode(x) {
    S.histOpen = false;
    S.codeId = x.id; S.name = x.name || '';
    S.type = x.type; S.data[x.type] = Object.assign(QRCore.defaults(x.type), clone(x.data || {}));
    S.style = QRCore.styleFill(clone(x.style || {})); S.trackOn = !!x.track; S.track = x.track ? clone(x.track) : null; S.touched = {};
    $('#code-name').value = S.name;
    buildForm(); syncStyleUI(); syncEditBanner(); update(); $('#dlg-history').close();
    if (S.track) refreshTracked(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  var serverLinks = {}; // id -> { url, scans, name, short_url, archived }
  var serverTrash = {}; // id -> { url, name, deleted_at, scans, short_url }
  var KEEP_DAYS = 30, DAY = 86400000;
  var view = 'codes', confirmDel = null; // view: codes | archived | deleted
  function linkName(l) { return l.name || ('Link · ' + l.url.replace(/^https?:\/\/(www\.)?/, '')); }
  function codesList() {
    // local codes, plus editable links made on another device
    var list = Store.data.history.slice(), known = {};
    list.forEach(function (x) { if (x.track) known[x.track.id] = 1; });
    Store.data.trash.forEach(function (x) { if (x.track) known[x.track.id] = 1; });
    Object.keys(serverLinks).forEach(function (id) {
      if (known[id]) return;
      var l = serverLinks[id];
      list.push({ id: 'srv-' + id, remote: true, at: l.created_at, type: 'link', data: { url: l.url }, style: {}, text: l.short_url,
        name: linkName(l), track: { id: id, short: l.short_url, target: l.url }, fmt: '' });
    });
    return list;
  }
  function trashList() {
    var list = Store.data.trash.slice(), known = {};
    list.forEach(function (x) { if (x.track) known[x.track.id] = 1; });
    Object.keys(serverTrash).forEach(function (id) {
      if (known[id]) return;
      var l = serverTrash[id];
      list.push({ id: 'srv-' + id, remote: true, at: l.created_at, deletedAt: l.deleted_at, type: 'link', data: { url: l.url }, style: {}, text: l.short_url,
        name: linkName(l), track: { id: id, short: l.short_url, target: l.url }, fmt: '' });
    });
    return list.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
  }
  function daysLeft(x) { return Math.max(0, Math.ceil((x.deletedAt + KEEP_DAYS * DAY - Date.now()) / DAY)); }
  function purgeTrash() {
    var before = Store.data.trash.length;
    Store.data.trash = Store.data.trash.filter(function (x) { return daysLeft(x) > 0; });
    if (Store.data.trash.length !== before) Store.save();
  }
  function isArchived(x) {
    var l = x.track && serverLinks[x.track.id];
    return l ? !!l.archived : !!x.archived;
  }
  function renderCodes() {
    var q = ($('#codes-search').value || '').trim().toLowerCase();
    var all = codesList(), trash = trashList(), nArch = all.filter(isArchived).length, nDel = trash.length;
    if (view === 'archived' && !nArch) view = 'codes';
    if (view === 'deleted' && !nDel) view = 'codes';
    var src = view === 'deleted' ? trash : all.filter(function (x) { return isArchived(x) === (view === 'archived'); });
    var list = src.filter(function (x) {
      if (!q) return true;
      var dest = x.track && serverLinks[x.track.id] ? serverLinks[x.track.id].url : QRCore.summary(x.type, x.data);
      return (x.name + ' ' + dest).toLowerCase().indexOf(q) >= 0;
    });
    $('#hist-clear').hidden = view !== 'codes' || !Store.data.history.length || !$('#clear-confirm').hidden;
    $('#archived-toggle').hidden = view !== 'codes' || !nArch;
    $('#archived-toggle').textContent = 'Archived (' + nArch + ')';
    $('#deleted-toggle').hidden = view !== 'codes' || !nDel;
    $('#deleted-toggle').textContent = 'Recently deleted (' + nDel + ')';
    $('#back-toggle').hidden = view === 'codes';
    $('#t-history').textContent = { codes: 'My codes', archived: 'Archived codes', deleted: 'Recently deleted' }[view];
    $('#view-note').hidden = view !== 'deleted';
    if (!list.length) {
      $('#hist').innerHTML = '<li class="empty">' + (q ? 'No code matches “' + esc(q) + '”.' : 'No codes yet. Codes you download show up here.') + '</li>';
      return;
    }
    $('#hist').innerHTML = list.map(function (x) {
      var when = new Date(x.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      var srv = x.track && (serverLinks[x.track.id] || serverTrash[x.track.id]);
      var dest = srv ? srv.url : (x.track ? x.track.target : QRCore.summary(x.type, x.data));
      var tag = x.track ? '<span class="tag on">Editable link</span>' : '<span class="tag">' + esc(QRCore.typeById(x.type).label) + '</span>';
      var scans = srv ? ' · <span class="nw"><b class="count">' + srv.scans + '</b> ' + (srv.scans === 1 ? 'scan' : 'scans') + '</span>' : '';
      var name = x.name || defaultNameFor(x), showDest = dest && (x.track || name.indexOf(dest) < 0);
      var info = tag + ' ' + esc(when) + scans, acts;
      if (view === 'deleted') {
        var left = daysLeft(x);
        info = tag + ' <span class="nw left">' + (left <= 1 ? 'Gone tomorrow' : left + ' days left') + '</span>' + (x.track ? ' · <span class="nw">not working now</span>' : '');
        acts = '<button class="btn small" type="button" data-restore>Restore</button>';
      } else if (view === 'archived') {
        acts = '<button class="btn small" type="button" data-unarchive>Move back</button>';
      } else {
        acts = (x.track && srv ? '<button class="icon-btn" type="button" data-stats title="Scan stats" aria-label="Scan stats for ' + esc(name) + '">' + icon('chart') + '</button>' : '') +
          '<button class="btn small" type="button" data-edit-code>Edit</button><button class="icon-btn" type="button" data-del-code aria-label="Delete ' + esc(name) + '">' + icon('trash') + '</button>';
      }
      return '<li class="code" data-code="' + esc(x.id) + '">' + thumb(x.text, x.style, 56) +
        '<div class="meta"><b class="name">' + esc(name) + '</b>' +
        (showDest ? '<small class="dest">' + (x.track ? 'Opens ' : '') + esc(dest) + '</small>' : '') +
        '<small class="info">' + info + '</small></div>' +
        '<div class="acts">' + acts + '</div>' +
        (confirmDel === x.id ? confirmBox(x, name) : '') + '</li>';
    }).join('');
    var c = $('#hist .confirm [data-del-no]'); if (c) c.focus();
  }
  function confirmBox(x, name) {
    if (x.track) {
      return '<div class="confirm danger" role="alertdialog" aria-label="Delete or archive">' + icon('alert') +
        '<div class="confirm-text"><b>Remove “' + esc(name) + '”?</b>' +
        '<span><b>Archive</b> hides it here. Printed copies keep working.</span>' +
        '<span><b>Delete</b> stops printed copies. You can restore it for 30 days.</span></div>' +
        '<div class="btn-row"><button class="btn small" type="button" data-del-no>Cancel</button>' +
        '<button class="btn small" type="button" data-archive>Archive</button>' +
        '<button class="btn small danger" type="button" data-del-yes>Delete and stop link</button></div></div>';
    }
    return '<div class="confirm" role="alertdialog" aria-label="Confirm delete">' + icon('alert') +
      '<div class="confirm-text"><b>Delete “' + esc(name) + '”?</b><span>It moves to Recently deleted for 30 days. Printed copies still work.</span></div>' +
      '<div class="btn-row"><button class="btn small" type="button" data-del-no>Cancel</button><button class="btn small danger" type="button" data-del-yes>Delete</button></div></div>';
  }
  function defaultNameFor(x) { return QRCore.typeById(x.type).label + ' · ' + QRCore.summary(x.type, x.data); }
  function loadServerLinks() {
    if (!hasWorker()) return Promise.resolve();
    return Promise.all([api('/api/links'), api('/api/trash')]).then(function (r) {
      serverLinks = {}; serverTrash = {};
      r[0].links.forEach(function (l) { serverLinks[l.id] = l; });
      r[1].links.forEach(function (l) { serverTrash[l.id] = l; });
      // keep local copies in step with the server
      Store.data.history.forEach(function (h) {
        var l = h.track && serverLinks[h.track.id];
        if (l && l.url !== h.track.target) { h.track.target = l.url; if (h.data) h.data.url = l.url; }
      });
      // a link restored or gone for good elsewhere leaves this Mac's trash too
      Store.data.trash = Store.data.trash.filter(function (x) {
        if (!x.track) return true;
        if (serverLinks[x.track.id]) { delete x.deletedAt; Store.data.history.unshift(x); return false; }
        return !!serverTrash[x.track.id];
      });
      Store.save();
    }, function () { /* offline: show local codes only */ });
  }
  function openCodes() {
    $('#codes-search').value = ''; view = 'codes'; confirmDel = null;
    purgeTrash(); renderCodes();
    loadServerLinks().then(renderCodes);
  }
  function setArchived(x, on) {
    var done = function () {
      Store.data.history.forEach(function (h) { if (h.id === x.id || (x.track && h.track && h.track.id === x.track.id)) h.archived = on; });
      if (x.track && serverLinks[x.track.id]) serverLinks[x.track.id].archived = on ? 1 : 0;
      Store.save(); confirmDel = null; renderCodes();
    };
    if (!x.track) { done(); return Promise.resolve(); }
    return api('/api/links/' + encodeURIComponent(x.track.id), { method: 'PATCH', body: { archived: on } }).then(done);
  }
  // move a code to Recently deleted (and stop its link on the server)
  function trashCode(x) {
    var go = function () {
      Store.data.history = Store.data.history.filter(function (h) { return h.id !== x.id && !(x.track && h.track && h.track.id === x.track.id); });
      var t = Object.assign({}, x, { deletedAt: Date.now() });
      if (t.remote) { t = Object.assign(t, { id: newId(), remote: false, style: QRCore.styleFill() }); }
      Store.data.trash.unshift(t);
      if (x.track) { var l = serverLinks[x.track.id]; delete serverLinks[x.track.id]; if (l) serverTrash[x.track.id] = Object.assign({}, l, { deleted_at: t.deletedAt }); }
      if (S.codeId === x.id || (x.track && S.track && S.track.id === x.track.id)) { S.codeId = null; if (x.track) S.track = null; syncEditBanner(); update(); }
      Store.save(); confirmDel = null; renderCodes();
      return t;
    };
    if (!x.track) return Promise.resolve(go());
    if (!hasWorker()) return Promise.reject(new Error('Connect scan tracking to delete an editable link.'));
    return api('/api/links/' + encodeURIComponent(x.track.id), { method: 'DELETE' }).then(go);
  }
  function restoreCode(t) {
    var go = function () {
      Store.data.trash = Store.data.trash.filter(function (x) { return x.id !== t.id && !(t.track && x.track && x.track.id === t.track.id); });
      if (t.track) { var l = serverTrash[t.track.id]; delete serverTrash[t.track.id]; if (l) serverLinks[t.track.id] = Object.assign({}, l, { archived: 0 }); }
      if (!t.remote) { var c = Object.assign({}, t); delete c.deletedAt; c.archived = false; Store.data.history.unshift(c); }
      Store.save(); renderCodes();
    };
    if (!t.track) { go(); return Promise.resolve(); }
    if (!hasWorker()) return Promise.reject(new Error('Connect scan tracking to restore an editable link.'));
    return api('/api/links/' + encodeURIComponent(t.track.id) + '/restore', { method: 'POST' }).then(go);
  }
  function onCodes(e) {
    var li = e.target.closest('[data-code]'); if (!li) return;
    var id = li.dataset.code, x = (view === 'deleted' ? trashList() : codesList()).find(function (c) { return c.id === id; });
    if (!x) return;
    var btn = e.target.closest('button');
    if (e.target.closest('[data-edit-code]')) {
      if (x.remote) { x = Object.assign({}, x, { id: null }); }
      editCode(x);
      if (!x.id) { S.codeId = null; S.name = x.name; $('#code-name').value = x.name; saveCodeRemote(x); }
    } else if (e.target.closest('[data-stats]')) {
      var sl = serverLinks[x.track.id];
      openStats({ id: x.track.id, short: x.track.short, target: sl ? sl.url : x.track.target }, x.name || defaultNameFor(x));
    } else if (e.target.closest('[data-del-code]')) {
      confirmDel = confirmDel === x.id ? null : x.id; renderCodes();
    } else if (e.target.closest('[data-del-no]')) {
      confirmDel = null; renderCodes();
    } else if (e.target.closest('[data-archive]')) {
      btn.disabled = true;
      setArchived(x, true).then(function () {
        toast('Archived. Printed copies keep working.', 'Undo', function () { setArchived(x, false).catch(function (er) { toast(er.message); }); });
      }, function (er) { btn.disabled = false; toast(er.message); });
    } else if (e.target.closest('[data-unarchive]')) {
      btn.disabled = true;
      setArchived(x, false).then(function () { toast('Moved back to My codes'); }, function (er) { btn.disabled = false; toast(er.message); });
    } else if (e.target.closest('[data-restore]')) {
      btn.disabled = true; btn.textContent = 'Restoring…';
      restoreCode(x).then(function () {
        toast(x.track ? 'Restored. Printed copies work again.' : 'Restored to My codes');
      }, function (er) { btn.disabled = false; btn.textContent = 'Restore'; toast(er.message); });
    } else if (e.target.closest('[data-del-yes]')) {
      btn.disabled = true; btn.textContent = 'Deleting…';
      trashCode(x).then(function (t) {
        toast(x.track ? 'Deleted. Printed copies stopped working.' : 'Moved to Recently deleted', 'Undo', function () {
          restoreCode(t).then(function () { toast(x.track ? 'Restored. Printed copies work again.' : 'Restored'); }, function (er) { toast(er.message); });
        });
      }, function (er) { btn.disabled = false; btn.textContent = x.track ? 'Delete and stop link' : 'Delete'; toast(er.message); });
    }
  }
  // a tracked link from another device becomes a local code once you edit it
  function saveCodeRemote(x) {
    var c = { id: newId(), at: x.at, type: 'link', data: clone(x.data), style: QRCore.styleFill(), text: x.text, name: x.name, track: clone(x.track), fmt: '' };
    Store.data.history.unshift(c); S.codeId = c.id; Store.save(); syncEditBanner();
  }

  // keep this Mac's copies in step with a link's new destination
  function linkChanged(id, url) {
    markGuide('change');
    if (S.track && S.track.id === id) {
      S.track.target = url; S.data.link.url = url;
      if (S.type === 'link') buildForm();
      update();
    }
    Store.data.history.forEach(function (h) {
      if (h.track && h.track.id === id) { h.track.target = url; if (h.data) h.data.url = url; }
    });
    if (serverLinks[id]) serverLinks[id].url = url;
    Store.save();
    if (S.codeId) saveCode();
  }

  /* ---------------- tracking setup ---------------- */
  function renderTrackDialog() {
    var st = Store.data.settings;
    $('#tw-url').value = st.workerUrl || ''; $('#tw-key').value = st.key || '';
    $('#tw-status').textContent = hasWorker() ? 'Connected' : '';
  }
  function saveWorker() {
    var u = $('#tw-url').value.trim(), k = $('#tw-key').value.trim(), ok = true;
    $('[data-err="tw-url"]').textContent = ''; $('[data-err="tw-key"]').textContent = '';
    try { var x = new URL(u); if (x.protocol !== 'https:') throw 0; } catch (e) { $('[data-err="tw-url"]').textContent = 'Use the https:// address of your worker'; ok = false; }
    if (!k) { $('[data-err="tw-key"]').textContent = 'Admin key is needed'; ok = false; }
    if (!ok) return;
    Store.data.settings = { workerUrl: u.replace(/\/+$/, ''), key: k };
    $('#tw-status').textContent = 'Testing…';
    api('/api/links').then(function (j) {
      Store.save(); $('#tw-status').textContent = 'Connected. ' + j.links.length + ' editable links.'; update();
    }, function (err) { $('#tw-status').textContent = err.message; });
  }

  /* ---------------- free setup guide (in the Scan tracking panel) ---------------- */
  // Steps tick themselves off as the person uses each feature.
  function guideDone() {
    var h = Store.data.history, g = Store.data.guide || {};
    return {
      make: h.length > 0,
      style: Store.data.styles.length > 0,
      logo: !!S.style.logo || h.some(function (x) { return x.style && x.style.logo; }),
      tracking: hasWorker(),
      editable: h.some(function (x) { return !!x.track; }),
      change: !!g.change,
      stats: !!g.stats
    };
  }
  function markGuide(step) {
    Store.data.guide = Store.data.guide || {};
    if (Store.data.guide[step]) return;
    Store.data.guide[step] = Date.now(); Store.save();
  }
  function renderGuide(openStep) {
    var done = guideDone(), items = $$('#guide-steps > li'), n = 0, firstOpen = null;
    items.forEach(function (li, i) {
      var ok = !!done[li.dataset.step];
      if (ok) n++; else if (!firstOpen) firstOpen = li;
      li.classList.toggle('done', ok);
      $('.g-state', li).innerHTML = ok ? icon('check') + '<span>Done</span>' : '';
      $('.g-num', li).innerHTML = ok ? icon('check') : String(i + 1);
    });
    $('#guide-count').textContent = n === items.length ? 'All ' + n + ' done. You have every feature, free.' : n + ' of ' + items.length + ' done';
    $('#guide-bar').style.width = Math.round(n / items.length * 100) + '%';
    var target = openStep ? $('#guide-steps > li[data-step="' + openStep + '"]') : firstOpen;
    var anyOpen = items.some(function (li) { return $('details', li).open; });
    if (target && !anyOpen) $('details', target).open = true;
    return target;
  }
  function openGuide(step) {
    if (!$('#dlg-track').open) openDialog('dlg-track');
    var target = renderGuide(step || (hasWorker() ? null : 'tracking'));
    if (step && target) {
      $$('#guide-steps details').forEach(function (x) { x.open = false; });
      $('details', target).open = true;
    }
    setTimeout(function () { (target || $('#guide')).scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
  }

  /* ---------------- dialogs ---------------- */
  function openDialog(id) {
    var d = document.getElementById(id); if (!d) return;
    if (id === 'dlg-history') openCodes();
    if (id === 'dlg-track') { renderTrackDialog(); renderGuide(); }
    d.showModal();
  }

  /* ---------------- wire up ---------------- */
  function wire() {
    $('#form').addEventListener('input', onField);
    $('#form').addEventListener('change', onField);
    $('#form').addEventListener('focusout', function (e) {
      var k = e.target.dataset && e.target.dataset.k;
      if (k) { S.touched[k] = true; showErrors(currentBuild().b.errors); }
    });
    $('#track-box').addEventListener('change', onTrackBox);
    $('#track-box').addEventListener('click', onTrackBox);
    $('.style').addEventListener('input', onStyle);
    $('.style').addEventListener('change', onStyle);
    $('#logo-file').addEventListener('change', function (e) { loadLogo(e.target.files[0]); e.target.value = ''; });
    var drop = $('#logo-drop');
    ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function () { drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { e.preventDefault(); loadLogo(e.dataTransfer.files[0]); });
    $('#logo-remove').addEventListener('click', function () { S.style.logo = null; syncStyleUI(); update(); });
    $('#reset-style').addEventListener('click', function () {
      var old = clone(S.style);
      S.style = QRCore.styleFill(); syncStyleUI(); update();
      toast('Style reset', 'Undo', function () { S.style = QRCore.styleFill(old); syncStyleUI(); update(); });
    });
    $('#save-style').addEventListener('click', function () { $('#save-row').hidden = false; $('#save-style').hidden = true; $('#save-name').value = ''; $('#save-name').focus(); });
    $('#save-cancel').addEventListener('click', function () { $('#save-row').hidden = true; $('#save-style').hidden = false; });
    $('#save-ok').addEventListener('click', saveStyle);
    $('#save-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') saveStyle(); if (e.key === 'Escape') $('#save-cancel').click(); });
    $('#styles').addEventListener('click', onStyles);
    $('#styles').addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.del) { e.preventDefault(); onStyles(e); } });

    $$('input[name="fmt"]').forEach(function (r) { r.addEventListener('change', function () { S.fmt = r.value; syncExportUI(); }); });
    $('#size').addEventListener('input', function (e) {
      var v = Math.round(+e.target.value);
      if (S.fmt === 'pdf') S.mm = v; else S.px = v;
      $$('#size-presets .chip').forEach(function (c) { c.setAttribute('aria-pressed', String(+c.dataset.size === v)); });
      checkSize();
    });
    $('#size-presets').addEventListener('click', function (e) {
      var c = e.target.closest('[data-size]'); if (!c) return;
      if (S.fmt === 'pdf') S.mm = +c.dataset.size; else S.px = +c.dataset.size;
      syncExportUI();
    });
    $('#download').addEventListener('click', download);
    $('#insert').addEventListener('click', insertFigma);

    document.addEventListener('click', function (e) {
      var o = e.target.closest('[data-open]'); if (o && !o.closest('#track-box')) openDialog(o.dataset.open);
      var gd = e.target.closest('[data-guide]'); if (gd && !gd.closest('#track-box')) openGuide(gd.dataset.guide);
      var cp = e.target.closest('[data-copy]');
      if (cp) {
        var txt = cp.parentNode.querySelector('code').textContent;
        var copied = function () { cp.textContent = 'Copied'; setTimeout(function () { cp.textContent = 'Copy'; }, 1600); };
        var manual = function () { toast('Select the commands and copy them by hand.'); };
        try { navigator.clipboard.writeText(txt).then(copied, manual); } catch (er) { manual(); }
      }
      var c = e.target.closest('[data-close]'); if (c) c.closest('dialog').close();
      if (e.target.tagName === 'DIALOG') e.target.close();
    });
    $('#hist').addEventListener('click', onCodes);
    $('#codes-search').addEventListener('input', renderCodes);
    $('#archived-toggle').addEventListener('click', function () { view = 'archived'; confirmDel = null; renderCodes(); });
    $('#deleted-toggle').addEventListener('click', function () { view = 'deleted'; confirmDel = null; renderCodes(); });
    $('#back-toggle').addEventListener('click', function () { view = 'codes'; confirmDel = null; renderCodes(); });
    $('#hist-clear').addEventListener('click', function () {
      $('#clear-confirm').hidden = false; $('#hist-clear').hidden = true; $('#clear-no').focus();
    });
    $('#clear-no').addEventListener('click', function () { $('#clear-confirm').hidden = true; $('#hist-clear').hidden = false; });
    $('#clear-yes').addEventListener('click', function () {
      var old = Store.data.history; Store.data.history = []; Store.save(); S.codeId = null; syncEditBanner();
      $('#clear-confirm').hidden = true; renderCodes();
      toast('List cleared on this Mac', 'Undo', function () { Store.data.history = old; Store.save(); renderCodes(); });
    });
    $('#dlg-history').addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (confirmDel) { e.preventDefault(); confirmDel = null; renderCodes(); }
      else if (!$('#clear-confirm').hidden) { e.preventDefault(); $('#clear-no').click(); }
    });
    $('#dlg-history').addEventListener('close', function () { confirmDel = null; $('#clear-confirm').hidden = true; });
    $$('dialog').forEach(function (d) {
      d.addEventListener('close', function () { var t = $('#toast'); if (d.contains(t)) document.body.appendChild(t); });
    });
    $('#st-refresh').addEventListener('click', loadStats);
    $('#st-body').addEventListener('click', function (e) {
      if (e.target.closest('#st-more')) { statsAllRecent = !statsAllRecent; renderStats(); }
    });
    $('#dlg-stats').addEventListener('close', function () { statsFor = null; statsData = null; });
    $('#tw-save').addEventListener('click', saveWorker);
    $('#new-code').addEventListener('click', newCode);
    $('#code-name').addEventListener('input', function (e) { S.name = e.target.value.slice(0, 60); });
    $('#code-name').addEventListener('change', function () {
      if (!S.codeId) return;
      saveCode();
      if (S.track && hasWorker()) api('/api/links/' + encodeURIComponent(S.track.id), { method: 'PATCH', body: { name: codeName() } }).catch(function () {});
    });
    $('#dlg-track').addEventListener('close', function () { update(); });

    if (HOST === 'figma') {
      window.addEventListener('message', function (e) {
        var m = e.data && e.data.pluginMessage;
        if (m && m.type === 'inserted') toast('Added to your page');
      });
    }
  }

  /* ---------------- start ---------------- */
  buildTypes(); buildPickers(); buildPresets(); wire();
  Store.load().then(function (saved) {
    if (saved) {
      Store.data.styles = saved.styles || [];
      Store.data.history = saved.history || [];
      Store.data.trash = saved.trash || [];
      Store.data.settings = saved.settings || {};
      Store.data.guide = saved.guide || {};
      var l = saved.last;
      if (l) {
        if (QRCore.typeById(l.type)) S.type = l.type;
        QRCore.TYPES.forEach(function (t) { if (l.data && l.data[t.id]) S.data[t.id] = Object.assign(QRCore.defaults(t.id), l.data[t.id]); });
        S.style = QRCore.styleFill(l.style); S.trackOn = !!l.trackOn; S.track = l.track || null;
        if (l.codeId && Store.data.history.some(function (h) { return h.id === l.codeId; })) { S.codeId = l.codeId; S.name = l.name || ''; }
        if (l.fmt) S.fmt = l.fmt; if (l.px) S.px = l.px; if (l.mm) S.mm = l.mm;
      }
    }
    $('#code-name').value = S.name; buildForm(); syncStyleUI(); renderStyles(); syncExportUI(); syncEditBanner(); update();
    if (S.track && S.trackOn) refreshTracked(false);
  });
})();
