/* Plex Sleek for phones: browse the Plex library and cast to a Chromecast.
 * Casting uses Google's Default Media Receiver (no receiver registration) with a Plex HLS stream that the server
 * copies when the Chromecast can play the file and converts otherwise.
 * Targets current Chrome on Android (the Cast web sender only runs there and in desktop Chrome). */
(function () {
  'use strict';

  var VERSION = (window.BUILD_INFO && window.BUILD_INFO.version) || 'dev';
  var CID = localStorage.getItem('ps.cid');
  if (!CID) { CID = 'plexsleek-cast-' + Math.random().toString(36).slice(2); localStorage.setItem('ps.cid', CID); }
  var HEADERS = { Accept: 'application/json', 'X-Plex-Product': 'Plex Sleek', 'X-Plex-Client-Identifier': CID,
    'X-Plex-Platform': 'Chrome', 'X-Plex-Device': 'Android', 'X-Plex-Device-Name': 'Plex Sleek (celular)', 'X-Plex-Version': VERSION };
  // An optional config.js (the same file the TV builds use) signs in with its token instead of the plex.tv page.
  var CFG = window.PLEX_LITE_CONFIG || {};
  var USER_TOKEN = localStorage.getItem('ps.userToken') || CFG.token || '';
  var SRV = null; // { base, token, name, id }
  try { SRV = JSON.parse(localStorage.getItem('ps.server') || 'null'); } catch (e) { SRV = null; }

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  // one icon set (inline SVG, Material shapes): text glyphs turn into colour emoji or boxes on some phones
  var ICON = {
    play: 'M8 5v14l11-7z',
    pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    stop: 'M6 6h12v12H6z',
    trash: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    prev: 'M6 6h2v12H6zm3.5 6l8.5 6V6z',
    next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
    info: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
    search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
    close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    left: 'M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z',
    right: 'M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
    down: 'M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z',
    back10: 'M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z',
    fwd30: 'M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z',
    gear: 'M19.14 12.94a7.5 7.5 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.3 7.3 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.59.24-1.13.56-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.84a.5.5 0 0 0 .12.64l2.03 1.58a7.5 7.5 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.12.22.38.3.6.22l2.39-.96c.5.38 1.04.7 1.63.94l.36 2.54c.04.24.25.42.5.42h3.84c.25 0 .46-.18.5-.42l.36-2.54c.59-.24 1.13-.56 1.63-.94l2.39.96c.22.08.48 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z'
  };
  var ICON_TEXT = { back10: '10', fwd30: '30' };
  function icon(name) {
    var txt = ICON_TEXT[name] ? '<text x="12" y="16.2" text-anchor="middle" font-size="6.5" font-weight="700" fill="currentColor">' + ICON_TEXT[name] + '</text>' : '';
    return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="' + ICON[name] + '"/>' + txt + '</svg>';
  }
  function iconBtn(name, label, cls) {
    var b = el('button', 'icon' + (cls ? ' ' + cls : '')); b.innerHTML = icon(name);
    if (label) b.setAttribute('aria-label', label);
    return b;
  }
  // <button data-icon="name"> in index.html and in markup built as text
  function fillIcons(node) {
    Array.prototype.forEach.call((node || document).querySelectorAll('[data-icon]'), function (b) { b.innerHTML = icon(b.getAttribute('data-icon')); });
  }
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.classList.add('hidden'); }, 3500);
  }
  function qs(o) {
    return Object.keys(o).filter(function (k) { return o[k] !== undefined && o[k] !== null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(o[k]); }).join('&');
  }
  function fmt(ms) {
    var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    s %= 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
  }

  // ---------- shared with the TV app: texts (lang-es.js) and Plex logic (plexcore.js) ----------
  var I18N = window.I18N || {};
  function hasText(key) { return !!(I18N.es && I18N.es[key] !== undefined); }
  function t(key, vars) {
    var s = I18N.es && I18N.es[key] !== undefined ? I18N.es[key] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m; });
    return s;
  }
  var PC = PlexCore.make({ api: function (path, params) { return api(path, params); }, t: t, hasText: hasText,
    caps: function () { return { hdr: false, dv: false }; }, owned: function () { return !!(SRV && SRV.owned); },
    send: function (method, path, params) {
      return fetch(url(path, params), { method: method }).then(function (r) { if (!r.ok) throw new Error('servidor ' + r.status); });
    },
    profile: function () { return ptv('https://plex.tv/api/v2/user/profile', 'GET', USER_TOKEN || (SRV && SRV.token)); } });
  // Preferences (same meaning as the TV's Ajustes): max quality, Plex Pass audio enhancements, autoplay
  var PREFS = {};
  try { PREFS = JSON.parse(localStorage.getItem('ps.prefs') || '{}') || {}; } catch (e) { PREFS = {}; }
  if (PREFS.maxQ === undefined) PREFS.maxQ = 0;
  if (PREFS.autoplay === undefined) PREFS.autoplay = 1;
  var AUTOPLAY_S = [0, 5, 10];
  function savePrefs() { localStorage.setItem('ps.prefs', JSON.stringify(PREFS)); }
  var FX = { ok: null };
  function checkFx() {
    if (FX.ok !== null || !SRV) return Promise.resolve(FX.ok);
    FX.ok = false;
    return PC.fxSupported().then(function (ok) { FX.ok = ok; return ok; }).catch(function () { FX.ok = null; return false; });
  }
  function audioFx(it) {
    var a = PC.selected(PC.partOf(it), 2);
    return !!FX.ok && (!!PREFS.boostDialog || (!!PREFS.normalizeLoudness && !!(a && a.canNormalizeLoudness)));
  }

  // ---------- plex.tv ----------
  function ptv(path, method, token) {
    var h = Object.assign({}, HEADERS);
    if (token) h['X-Plex-Token'] = token;
    return fetch(path, { method: method || 'GET', headers: h }).then(function (r) {
      if (!r.ok) throw new Error('plex.tv ' + r.status);
      return r.json();
    });
  }

  // Sign in with Plex's own page (app.plex.tv/auth), which returns here with the PIN approved.
  function startLogin() {
    ptv('https://plex.tv/api/v2/pins?strong=true', 'POST').then(function (pin) {
      sessionStorage.setItem('ps.pin', JSON.stringify({ id: pin.id, code: pin.code }));
      var back = location.href.split('#')[0];
      location.href = 'https://app.plex.tv/auth#?' + qs({ clientID: CID, code: pin.code, forwardUrl: back,
        'context[device][product]': 'Plex Sleek' });
    }).catch(function (e) { toast('No se pudo iniciar sesión: ' + e.message); });
  }
  function finishLogin() {
    var pin = null;
    try { pin = JSON.parse(sessionStorage.getItem('ps.pin') || 'null'); } catch (e) { pin = null; }
    if (!pin) return Promise.resolve(false);
    sessionStorage.removeItem('ps.pin');
    return ptv('https://plex.tv/api/v2/pins/' + pin.id).then(function (p) {
      if (!p.authToken) return false;
      USER_TOKEN = p.authToken; localStorage.setItem('ps.userToken', USER_TOKEN);
      return true;
    }).catch(function () { return false; });
  }

  // Chromecast and an https page both need an https server address: the plex.direct connections, home ones first.
  // Each one keeps whether it is the home (local) or the public address.
  function serverCands(res) {
    var conns = res.connections || [], out = [];
    function add(u, local) { if (u && !out.some(function (c) { return c.uri === u; })) out.push({ uri: u, local: local }); }
    conns.forEach(function (c) { if (c.local && !c.relay && c.protocol === 'https') add(c.uri, true); });
    conns.forEach(function (c) { if (!c.local && !c.relay && c.protocol === 'https') add(c.uri, false); });
    if (location.protocol === 'http:') conns.forEach(function (c) { if (c.local && !c.relay) add('http://' + c.address + ':' + c.port, true); });
    return out;
  }
  // Every address at once; a home one wins whenever it answers, the public one is taken only when no home address
  // answered within 1.5 s of it (out of the house the home ones never answer).
  function pickConn(cands, token) {
    return new Promise(function (resolve, reject) {
      var left = cands.length, remote = null, wait = null, done = false;
      function finish(c) { if (!done) { done = true; clearTimeout(wait); resolve(c); } }
      function failed() { if (--left <= 0 && !done) { if (remote) finish(remote); else { done = true; reject(new Error('no responde')); } } }
      if (!left) return reject(new Error('sin direcciones'));
      cands.forEach(function (c) {
        withTimeout(fetch(c.uri + '/identity?X-Plex-Token=' + encodeURIComponent(token || ''), { headers: { Accept: 'application/json' } }), 5000).then(function (r) {
          if (!r.ok) throw new Error(r.status);
          if (c.local) return finish(c);
          if (!remote) { remote = c; wait = setTimeout(function () { finish(remote); }, 1500); }
          failed();
        }).catch(failed);
      });
    });
  }
  function findServer() {
    return ptv('https://clients.plex.tv/api/v2/resources?includeHttps=1', 'GET', USER_TOKEN).then(function (list) {
      var servers = list.filter(function (r) { return /server/.test(r.provides || '') && r.presence; });
      servers.sort(function (a, b) { return (b.owned ? 1 : 0) - (a.owned ? 1 : 0); });
      // Servers advertise addresses that never answer (Docker bridge IPs), so every address of a server is tried at
      // once and the first one to answer wins; servers are tried one after another, the user's own first.
      // with the token the server answers with CORS for this page; without it, only for app.plex.tv
      function probe(res) {
        var cands = serverCands(res);
        return pickConn(cands, res.accessToken).then(function (c) {
          return { base: c.uri, local: c.local, conns: cands, token: res.accessToken, name: res.name, id: res.clientIdentifier, owned: !!res.owned };
        });
      }
      function next(i) {
        if (i >= servers.length) throw new Error('ningún servidor responde');
        return probe(servers[i]).catch(function () { return next(i + 1); });
      }
      return next(0);
    }).then(function (srv) { SRV = srv; localStorage.setItem('ps.server', JSON.stringify(srv)); return srv; });
  }

  // ---------- server API ----------
  function url(path, params) {
    var p = Object.assign({ 'X-Plex-Token': SRV.token, 'X-Plex-Client-Identifier': CID, 'X-Plex-Product': 'Plex Sleek',
      'X-Plex-Platform': 'Chrome', 'X-Plex-Device': 'Android', 'X-Plex-Version': VERSION }, params || {});
    return SRV.base + path + (path.indexOf('?') >= 0 ? '&' : '?') + qs(p);
  }
  // The saved address stops answering when the phone changes network (the home one, out of the house; the public
  // one, on a network that blocks it): when a request can't reach the server at all, the addresses are looked up
  // again once and the request is retried on the one that answers now.
  var REFIND = null;
  function api(path, params, retried) {
    var base = SRV && SRV.base;
    return withTimeout(fetch(url(path, params), { headers: { Accept: 'application/json' } }), 20000).then(function (r) {
      if (!r.ok) throw new Error('servidor ' + r.status);
      return r.json();
    }, function (e) {
      if (retried || !USER_TOKEN) throw e;
      if (!REFIND) REFIND = findServer().then(function (srv) {
        if (srv.base !== base) remoteLog('diagnostico', 'el servidor contestó en otra dirección (cambio de red)');
        return srv;
      }).finally(function () { setTimeout(function () { REFIND = null; }, 30000); });
      return REFIND.then(function () { return api(path, params, true); });
    }).then(function (j) { return j.MediaContainer || {}; });
  }
  function fire(path, params) { fetch(url(path, params), { headers: { Accept: 'application/json' } }).catch(function () {}); }
  function img(path, w, h) {
    if (!path) return '';
    return url('/photo/:/transcode', { url: path, width: w, height: h, minSize: 1, upscale: 1 });
  }

  // ---------- subtitles ----------
  // The subtitle chosen in Plex for the item (the same choice every Plex app sees) is burned into the converted video:
  // the one way that works on every Chromecast and phone. Changing it here saves it in Plex too.
  function subStreams(it) {
    var part = (((it.Media || [])[0] || {}).Part || [])[0] || {};
    return (part.Stream || []).filter(function (x) { return x.streamType === 3; });
  }
  function subChosen(it) { return subStreams(it).filter(function (x) { return x.selected; })[0] || null; }
  // audio (type 2) or subtitle (type 3) track: saved in Plex, so every Plex app (the TV's too) starts with it
  function setStream(it, type, id) {
    var part = PC.partOf(it), q = { allParts: 1 };
    PC.streams(part, type).forEach(function (x) { x.selected = x.id === id; });
    q[type === 2 ? 'audioStreamID' : 'subtitleStreamID'] = id || 0;
    return fetch(url('/library/parts/' + part.id, q), { method: 'PUT' }).then(function (r) {
      if (!r.ok) throw new Error('servidor ' + r.status);
    });
  }
  // Subtitles: every track, saying which come in the video file (interno) and which are a separate file (externo).
  // In each language the separate files go first: they show as text without converting the video, and when an
  // internal one is chosen the phone shows the separate file of the same language instead (textSub).
  function subsSorted(list) {
    var order = {};
    list.forEach(function (x, i) { if (!(x.languageCode in order)) order[x.languageCode] = i; });
    return list.slice().sort(function (a, b) {
      return (order[a.languageCode] - order[b.languageCode]) || ((b.key ? 1 : 0) - (a.key ? 1 : 0)) || (list.indexOf(a) - list.indexOf(b));
    });
  }
  // "Español · ext 2": int (in the video file) or ext (separate file), numbered within the same language and kind so
  // three Spanish files can be told apart
  function subLabel(x, list) {
    var n = 0;
    (list || [x]).some(function (y) {
      if (y.languageCode === x.languageCode && !!y.key === !!x.key) n++;
      return y === x;
    });
    return PC.streamLabel(x) + (x.forced ? ' (forzados)' : '') + ' · ' + (x.key ? 'ext' : 'int') + ' ' + n;
  }
  // Online subtitles, as in Plex Web's search: language (the account's subtitle language to start) and title (the file's
  // name unless another is typed; searches half a second after typing stops) on top, then the results with their
  // score (★ = perfect match); one already downloaded can't be picked. done(stream) once the picked one is on the
  // server and selected (it.Media already has it).
  function subSearch(it, done) {
    var pop = popup('sheet', t('subsearch.open')), box = pop.box, seq = 0, timer = null;
    var bar = el('div', 'ss-bar'), lang = el('select'), title = el('input'), list = el('div', 'send-list');
    title.type = 'search'; title.placeholder = PC.subFileName(it) || it.title; title.setAttribute('aria-label', t('subsearch.titleAsk'));
    lang.setAttribute('aria-label', t('subsearch.pickLang'));
    PC.subLangs().forEach(function (l) { var o = el('option', null, PC.subLangName(l)); o.value = l; lang.appendChild(o); });
    bar.appendChild(lang); bar.appendChild(title);
    box.appendChild(bar); box.appendChild(list);
    function line(text) { list.textContent = ''; list.appendChild(el('div', 'sh-line', text)); }
    function run() {
      var my = ++seq, l = lang.value;
      line('Buscando…');
      PC.subSearch(it, { language: l, title: title.value.trim() }).then(function (res) {
        if (my !== seq) return;
        if (!res.length) return line(t('subsearch.none', { lang: PC.subLangName(l) }));
        list.textContent = '';
        res.forEach(function (s) {
          var r = PC.subResult(s), b = el('button', 'send-opt' + (r.downloaded ? ' off' : ''));
          var top = el('div', 'so-n');
          top.appendChild(el('span', 'ss-name', (r.downloaded ? '✓ ' : '') + r.label));
          if (r.score) top.appendChild(el('span', 'ss-score', (r.perfect ? '★ ' : '') + r.score));
          b.appendChild(top);
          b.appendChild(el('div', 'so-s', [r.sub, r.downloaded ? t('subsearch.downloaded') : ''].filter(Boolean).join(' · ')));
          b.disabled = r.downloaded;
          b.onclick = function () {
            pop.close();
            toast(t('subsearch.fetching'));
            PC.subFetch(it, s).then(function (x) {
              it.Media = x.item.Media;
              toast('Subtítulo listo: ' + PC.streamLabel(x.stream));
              done(x.stream);
            }, function (e) { toast('No se pudo bajar: ' + e.message); });
          };
          list.appendChild(b);
        });
      }, function (e) { if (my === seq) line(t('subsearch.failed', { msg: e.message })); });
    }
    var touched = false; // a language picked before the account's answered stays
    lang.onchange = function () { touched = true; clearTimeout(timer); run(); };
    title.oninput = function () { clearTimeout(timer); timer = setTimeout(run, 500); };
    line('Buscando…');
    PC.subDefaultLang('es').then(function (l) { if (touched) return; lang.value = l; run(); });
  }
  // Plex Web's "Delete Subtitle": a track that is a separate file, after asking (the file goes from the server's disk)
  function subDeleteAsk(it, x, done) {
    var name = subLabel(x, subsSorted(subStreams(it))), pop = popup('sheet', t('subsearch.delTitle')), box = pop.box;
    box.appendChild(el('div', 'sh-line', t('subsearch.delAsk', { name: name })));
    var row = el('div', 'actions'), yes = el('button', 'btn danger', t('subsearch.delYes')), no = el('button', 'btn', t('subsearch.delNo'));
    row.appendChild(no); row.appendChild(yes); box.appendChild(row);
    no.onclick = pop.close;
    yes.onclick = function () {
      yes.disabled = true;
      PC.subDelete(x).then(function () {
        pop.close();
        toast(t('subsearch.deleted', { name: name }));
        var part = PC.partOf(it);
        part.Stream = (part.Stream || []).filter(function (y) { return y.id !== x.id; });
        done(x);
      }, function (e) { yes.disabled = false; toast('No se pudo borrar: ' + e.message); });
    };
  }
  function subDeletePick(it, done) {
    var files = subsSorted(PC.subFiles(it)), pop = popup('sheet', t('subsearch.delTitle')), list = el('div', 'send-list');
    files.forEach(function (x) {
      var b = el('button', 'send-opt');
      b.appendChild(el('div', 'so-n', subLabel(x, subsSorted(subStreams(it)))));
      b.onclick = function () { pop.close(); subDeleteAsk(it, x, done); };
      list.appendChild(b);
    });
    pop.box.appendChild(list);
  }
  function trackPicker(it, type) {
    var list = PC.streams(PC.partOf(it), type);
    if (type === 3) list = subsSorted(list);
    if (type === 2 && list.length < 2) return null; // subtitles always: the online search is there even with none
    var row = el('label', 'subs'), sel = el('select');
    row.appendChild(el('span', null, type === 2 ? 'Audio' : 'Subtítulos'));
    if (type === 3) { var none = el('option', null, 'Sin subtítulos'); none.value = '0'; sel.appendChild(none); }
    var chosen = PC.selected(PC.partOf(it), type) || (type === 2 ? list[0] : null);
    list.forEach(function (x) {
      var o = el('option', null, type === 3 ? subLabel(x, list) : PC.streamLabel(x) + (x.forced ? ' (forzados)' : ''));
      o.value = String(x.id); if (x === chosen) o.selected = true;
      sel.appendChild(o);
    });
    if (type === 3) { var find = el('option', null, t('subsearch.open') + '…'); find.value = 'search'; sel.appendChild(find); }
    var prev = sel.value;
    sel.onchange = function () {
      if (sel.value === 'search') {
        sel.value = prev;
        subSearch(it, redraw);
        return;
      }
      prev = sel.value;
      setStream(it, type, +sel.value).then(drawDel, function (e) { toast('No se pudo guardar: ' + e.message); });
      drawDel();
    };
    function redraw() { var nr = trackPicker(it, 3); if (nr && row.parentNode) row.parentNode.replaceChild(nr, row); }
    row.appendChild(sel);
    // the chosen subtitle is a separate file: it can be deleted, as in Plex Web
    var del = type === 3 ? iconBtn('trash', t('subsearch.delTitle'), 'sub-del') : null;
    function drawDel() {
      if (!del) return;
      var x = list.filter(function (y) { return String(y.id) === sel.value; })[0];
      del.classList.toggle('hidden', !(x && x.key));
    }
    if (del) {
      del.onclick = function (e) {
        e.preventDefault();
        var x = list.filter(function (y) { return String(y.id) === sel.value; })[0];
        if (x && x.key) subDeleteAsk(it, x, redraw);
      };
      row.appendChild(del);
      drawDel();
    }
    return row;
  }
  // the file's audio isn't the first track: only the server can switch it (a browser or Chromecast plays the first)
  function needsServerAudio(it) {
    var part = PC.partOf(it), a = PC.selected(part, 2), all = PC.streams(part, 2);
    return !!(a && all.length > 1 && a !== all[0]);
  }

  // A popup over a dimmed page: closed with its X or a tap outside it
  function popup(id, title) {
    closePop(id);
    var bg = el('div', 'pop-bg'), box = el('div'), x = iconBtn('close', 'Cerrar', 'pop-x');
    box.id = id; x.setAttribute('aria-label', 'Cerrar');
    box.appendChild(x); box.appendChild(el('h3', null, title));
    bg.appendChild(box); document.body.appendChild(bg);
    function close() { bg.remove(); }
    x.onclick = close;
    bg.onclick = function (e) { if (e.target === bg) close(); };
    return { box: box, close: close };
  }
  function closePop(id) { var b = $(id); if (b) (b.parentNode && b.parentNode.className === 'pop-bg' ? b.parentNode : b).remove(); }
  // A bottom sheet with lines of text (Info e historial, cómo se reproduce)
  function sheet(title, lines) {
    var box = popup('sheet', title).box;
    var body = el('div', 'sh-body'); box.appendChild(body);
    function fill(ls) { body.textContent = ''; ls.forEach(function (l) { body.appendChild(el('div', 'sh-line' + (/^\s/.test(l) ? ' sub' : ''), l)); }); }
    if (lines && lines.then) { fill(['Cargando…']); lines.then(fill, function (e) { fill([e.message]); }); } else fill(lines || []);
  }

  // ---------- views ----------
  var view = $('view');
  function setTitle(t, canGoBack) {
    $('title').textContent = t;
    $('back').classList.toggle('hidden', !canGoBack);
  }
  function clear() { view.textContent = ''; window.scrollTo(0, 0); }
  function message(text, btnLabel, onBtn) {
    clear();
    var box = el('div', 'center', text);
    if (btnLabel) {
      var b = el('button', 'btn primary', btnLabel);
      b.onclick = onBtn;
      box.appendChild(el('br')); box.appendChild(b);
    }
    view.appendChild(box);
  }
  function itemSub(it) {
    if (it.type === 'episode') return 'T' + it.parentIndex + ' · E' + it.index + ' · ' + it.title;
    if (it.type === 'season') return it.leafCount ? it.leafCount + ' capítulos' : '';
    return it.year ? String(it.year) : '';
  }
  function card(it, wide) {
    var c = el('button', 'card' + (wide ? ' wide' : ''));
    var i = el('div', 'img');
    var art = wide ? (it.type === 'episode' ? (it.thumb || it.grandparentArt) : (it.art || it.thumb)) : (it.grandparentThumb && it.type === 'episode' ? it.grandparentThumb : it.thumb);
    if (art) i.style.backgroundImage = 'url("' + img(art, wide ? 440 : 240, wide ? 248 : 360) + '")';
    if (it.viewOffset && it.duration) { i.appendChild(el('div', 'ptrack')); var p = el('div', 'prog'); p.style.width = (it.viewOffset / it.duration * 100) + '%'; i.appendChild(p); }
    var unseen = it.type === 'show' || it.type === 'season' ? (it.leafCount || 0) - (it.viewedLeafCount || 0) : 0;
    if (unseen > 0) i.appendChild(el('div', 'badge', String(unseen)));
    c.appendChild(i);
    c.appendChild(el('div', 't', it.type === 'episode' ? it.grandparentTitle : it.title));
    c.appendChild(el('div', 's', itemSub(it)));
    c.onclick = function () { go('#/item/' + it.ratingKey); };
    return c;
  }

  function home() {
    setTitle(SRV ? SRV.name : 'Plex Sleek', false);
    clear();
    var mySeq = route.seq;
    // the same rows as the TV's home (plexcore.js): Seguir viendo, the libraries, then the server's own rows
    PC.home('es').then(function (h) {
      if (mySeq !== route.seq) return;
      function row(title, items, wide) {
        if (!items.length) return;
        view.appendChild(el('h2', null, title));
        var r = el('div', 'row');
        items.forEach(function (it) { r.appendChild(card(it, wide)); });
        view.appendChild(r);
      }
      row(t('home.continue'), h.deck, true);
      view.appendChild(el('h2', null, t('home.libraries')));
      var g = el('div', 'libs');
      h.libs.forEach(function (d) {
        var b = el('button', 'lib', d.title);
        b.onclick = function () { go('#/lib/' + d.key + '/' + encodeURIComponent(d.title)); };
        g.appendChild(b);
      });
      view.appendChild(g);
      h.hubs.forEach(function (hub) {
        row(hub.title, (hub.Metadata || []).filter(function (x) { return /^(movie|show|season|episode)$/.test(x.type); }), hub.type === 'episode');
      });
    }).catch(function (e) { message('No se pudo leer el servidor: ' + e.message, 'Buscar servidor de nuevo', function () { localStorage.removeItem('ps.server'); boot(); }); });
  }

  function library(key, name) {
    setTitle(name, true);
    clear();
    var grid = el('div', 'grid'), start = 0, total = Infinity, loading = false, mySeq = route.seq;
    view.appendChild(grid);
    function more() {
      if (loading || start >= total || mySeq !== route.seq) return;
      loading = true;
      api('/library/sections/' + key + '/all', { sort: 'titleSort', 'X-Plex-Container-Start': start, 'X-Plex-Container-Size': 60 }).then(function (mc) {
        if (mySeq !== route.seq) return;
        total = mc.totalSize !== undefined ? mc.totalSize : (mc.size || 0) + start;
        (mc.Metadata || []).forEach(function (it) { grid.appendChild(card(it)); });
        if (!start && !(mc.Metadata || []).length) message('No hay nada acá.');
        start += (mc.Metadata || []).length || 60;
        loading = false;
        if (document.body.scrollHeight < innerHeight * 2) more();
      }).catch(function (e) { loading = false; if (!start && mySeq === route.seq) message('No se pudo cargar: ' + e.message); });
    }
    route.onScroll = function () { if (innerHeight + scrollY > document.body.scrollHeight - 800) more(); };
    more();
  }

  function search() {
    setTitle('Buscar', true);
    clear();
    var input = el('input'); input.id = 'search'; input.type = 'search'; input.placeholder = 'Película o serie';
    var res = el('div', 'grid');
    view.appendChild(input); view.appendChild(res);
    var timer = null, mySeq = route.seq;
    input.oninput = function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var q = input.value.trim();
        if (!q) { res.textContent = ''; return; }
        api('/hubs/search', { query: q, limit: 20 }).then(function (mc) {
          if (mySeq !== route.seq || input.value.trim() !== q) return;
          res.textContent = '';
          (mc.Hub || []).forEach(function (h) {
            (h.Metadata || []).forEach(function (it) {
              if (/^(movie|show|episode|season)$/.test(it.type)) res.appendChild(card(it));
            });
          });
        }).catch(function () {});
      }, 300);
    };
    input.focus();
  }

  function item(rk) {
    clear();
    setTitle('', true);
    api('/library/metadata/' + rk).then(function (mc) {
      var it = (mc.Metadata || [])[0];
      if (!it) throw new Error('no encontrado');
      if (it.type === 'show') return show(it);
      if (it.type === 'season') return season(it);
      return detail(it);
    }).catch(function (e) { message('No se pudo abrir: ' + e.message); });
  }

  // the main buttons of an item: they change when a TV or the Chromecast starts or stops playing it (the TV's state
  // often arrives a moment after the page opens), so they are rebuilt whenever that changes
  var CUR_ACTS = null;
  function actsKey(it) {
    var onTv = tvMode() && String(TVC.st.rk) === String(it.ratingKey), onCast = !!(NOW && String(NOW.it.ratingKey) === String(it.ratingKey));
    var dest = tvTarget();
    return [onTv ? TVC.room : '', onCast ? 1 : 0, dest ? dest.room + (dest.online ? 1 : 0) : ''].join('|');
  }
  function fillActs(acts, it) {
    acts.textContent = '';
    CUR_ACTS = { el: acts, it: it, key: actsKey(it) };
    // watching here comes first; sending it elsewhere (Chromecast, a TV with Plex Sleek) is one button with a picker
    // already playing on a TV or the Chromecast: control it there instead of starting it again here
    var onTv = tvMode() && String(TVC.st.rk) === String(it.ratingKey), onCast = NOW && String(NOW.it.ratingKey) === String(it.ratingKey);
    if (onTv || onCast) {
      var ctl = el('button', 'btn primary', 'Controlar ' + (onTv ? 'en ' + TVC.name : 'el Chromecast'));
      ctl.onclick = function () { openCtl(onTv ? 'tv' : 'cast'); };
      acts.appendChild(ctl);
    } else {
      var dest = tvTarget();
      var play = el('button', 'btn primary', (it.viewOffset ? 'Seguir desde ' + fmt(it.viewOffset) : 'Ver') + (dest ? ' en ' + dest.name : ''));
      play.onclick = function () { var d = tvTarget(); if (d) sendToTv(d, it, PC.resumeAt(it), false); else playHere(it, PC.resumeAt(it)); };
      acts.appendChild(play);
    }
    if (it.viewOffset && !onTv && !onCast) {
      var fromStart = el('button', 'btn', 'Desde el principio');
      fromStart.onclick = function () { var d = tvTarget(); if (d) sendToTv(d, it, 0, true); else playHere(it, 0); };
      acts.appendChild(fromStart);
    }
    if (!onTv && !onCast && tvTarget()) {
      var here = el('button', 'btn', 'Ver acá');
      here.onclick = function () { playHere(it, PC.resumeAt(it)); };
      acts.appendChild(here);
    }
    if (it.type === 'episode') {
      var toShow = el('button', 'btn', 'Ver la serie');
      toShow.onclick = function () { go('#/item/' + it.grandparentRatingKey); };
      acts.appendChild(toShow);
    }
  }
  function refreshActs() {
    var c = CUR_ACTS;
    if (!c || !c.el.isConnected || CUR_ITEM !== c.it) return;
    if (actsKey(c.it) !== c.key) fillActs(c.el, c.it);
  }

  function detail(it) {
    CUR_ITEM = it; // what the cast button in the header sends
    setTitle(it.type === 'episode' ? it.grandparentTitle : it.title, true);
    var hero = el('div', 'hero');
    var art = it.type === 'episode' ? (it.thumb || it.grandparentArt) : it.art;
    if (art) hero.style.backgroundImage = 'url("' + img(art, 960, 540) + '")';
    view.appendChild(hero);
    var d = el('div', 'detail');
    d.appendChild(el('h3', null, it.type === 'episode' ? it.title : it.title));
    var meta = [];
    if (it.type === 'episode') meta.push('T' + it.parentIndex + ' · E' + it.index);
    if (it.year) meta.push(it.year);
    if (it.duration) meta.push(Math.round(it.duration / 60000) + ' min');
    if (it.contentRating) meta.push(it.contentRating);
    d.appendChild(el('div', 'meta', meta.join(' · ')));
    var acts = el('div', 'actions');
    fillActs(acts, it);
    d.appendChild(acts);
    [trackPicker(it, 2), trackPicker(it, 3)].forEach(function (r) { if (r) d.appendChild(r); });
    var more = el('div', 'actions');
    // half-way through (also when seen before): both, to finish it or to forget the progress
    var seen = el('button', 'btn', 'Marcar como visto'), unseen = el('button', 'btn', 'Marcar como no visto');
    function drawSeen() {
      seen.classList.toggle('hidden', !(it.viewOffset || !it.viewCount));
      unseen.classList.toggle('hidden', !(it.viewOffset || it.viewCount));
    }
    function mark(watched) {
      fetch(url(watched ? '/:/scrobble' : '/:/unscrobble', { key: it.ratingKey, identifier: 'com.plexapp.plugins.library' })).then(function (r) {
        if (!r.ok) throw new Error('servidor ' + r.status);
        it.viewCount = watched ? (it.viewCount || 0) + 1 : 0; it.viewOffset = 0;
        drawSeen();
        if (acts.isConnected) fillActs(acts, it); // no more "Seguir desde"
        toast(watched ? 'Marcado como visto' : 'Marcado como no visto');
      }).catch(function (e) { toast('No se pudo: ' + e.message); });
    }
    seen.onclick = function () { mark(true); };
    unseen.onclick = function () { mark(false); };
    drawSeen();
    var info = el('button', 'btn', t('menu.info'));
    info.onclick = function () { sheet(t('menu.info'), PC.infoLines(it)); };
    more.appendChild(seen); more.appendChild(unseen); more.appendChild(info);
    d.appendChild(more);
    d.appendChild(el('div', 'sum', it.summary || ''));
    view.appendChild(d);
  }

  function show(it, seasonKey) {
    setTitle(it.title, true);
    var hero = el('div', 'hero');
    if (it.art) hero.style.backgroundImage = 'url("' + img(it.art, 960, 540) + '")';
    view.appendChild(hero);
    var d = el('div', 'detail');
    d.appendChild(el('h3', null, it.title));
    d.appendChild(el('div', 'meta', [it.year, it.childCount ? it.childCount + ' temporadas' : ''].filter(Boolean).join(' · ')));
    d.appendChild(el('div', 'sum', it.summary || ''));
    view.appendChild(d);
    var tabs = el('div', 'seasons'), eps = el('div', 'eps');
    view.appendChild(el('h2', null, 'Temporadas'));
    view.appendChild(tabs); view.appendChild(eps);
    api('/library/metadata/' + it.ratingKey + '/children').then(function (mc) {
      var seasons = mc.Metadata || [];
      var pick = seasons.filter(function (s) { return s.ratingKey === seasonKey; })[0] ||
        seasons.filter(function (s) { return s.viewedLeafCount < s.leafCount; })[0] || seasons[0];
      seasons.forEach(function (s) {
        var b = el('button', 'btn', s.title);
        b.onclick = function () {
          Array.prototype.forEach.call(tabs.children, function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          tabs.scrollLeft = b.offsetLeft - (tabs.clientWidth - b.offsetWidth) / 2;
          episodes(s.ratingKey, eps);
        };
        tabs.appendChild(b);
        if (s === pick) b.click();
      });
    }).catch(function () {});
  }
  function season(it) {
    api('/library/metadata/' + it.parentRatingKey).then(function (mc) { show((mc.Metadata || [])[0], it.ratingKey); });
  }
  function episodes(seasonKey, box) {
    box.textContent = '';
    var mySeq = route.seq;
    api('/library/metadata/' + seasonKey + '/children').then(function (mc) {
      if (mySeq !== route.seq) return;
      (mc.Metadata || []).forEach(function (ep) {
        var row = el('button', 'ep');
        var i = el('div', 'img');
        if (ep.thumb) i.style.backgroundImage = 'url("' + img(ep.thumb, 264, 148) + '")';
        if (ep.viewOffset && ep.duration) { i.appendChild(el('div', 'ptrack')); var p = el('div', 'prog'); p.style.width = (ep.viewOffset / ep.duration * 100) + '%'; i.appendChild(p); }
        var txt = el('div', 'txt');
        txt.appendChild(el('div', 't', (ep.viewCount ? '✓ ' : '') + ep.index + '. ' + ep.title));
        txt.appendChild(el('div', 's', ep.duration ? Math.round(ep.duration / 60000) + ' min' : ''));
        row.appendChild(i); row.appendChild(txt);
        row.onclick = function () { go('#/item/' + ep.ratingKey); };
        box.appendChild(row);
      });
    }).catch(function () {});
  }

  // ---------- router ----------
  var route = { seq: 0, onScroll: null };
  function go(hash) { location.hash = hash; }
  var CUR_ITEM = null;
  function render() {
    CUR_ITEM = null; closePop('sheet');
    setTimeout(function () { lobbyTick(); signinTick(); }, 0);
    route.seq++; route.onScroll = null;
    checkFx();
    var h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'lib') return library(h[1], decodeURIComponent(h[2] || ''));
    if (h[0] === 'item') return item(h[1]);
    if (h[0] === 'search') return search();
    if (h[0] === 'account') return account();
    home();
  }
  window.addEventListener('hashchange', function () { takePair(); if (SRV) render(); });
  window.addEventListener('scroll', function () { if (route.onScroll) route.onScroll(); }, { passive: true });
  fillIcons();
  $('back').onclick = function () { history.back(); };
  $('search-btn').onclick = function () { go('#/search'); };
  // account: which server it is using, look for it again, or sign out (forgets the token and the server on this phone)
  function signOut() {
    if (CAST.ctl && NOW) { try { CAST.ctl.stop(); } catch (e) {} }
    stopNow(); closeHere(); lobbyClose();
    if (SIGNIN.ws) { try { SIGNIN.ws.close(); } catch (e) {} SIGNIN.ws = null; }
    var nb = $('newtv'); if (nb) nb.remove();
    localStorage.removeItem('ps.userToken'); localStorage.removeItem('ps.server');
    USER_TOKEN = ''; SRV = null;
    history.replaceState(null, '', location.pathname); boot();
  }
  $('acct-btn').onclick = function () { if (USER_TOKEN && SRV) go('#/account'); };
  function account() {
    setTitle('Ajustes', true);
    clear();
    var box = el('div', 'center', SRV ? 'Servidor: ' + SRV.name : 'Sin servidor elegido');
    var again = el('button', 'btn', 'Buscar servidor de nuevo');
    again.onclick = function () { localStorage.removeItem('ps.server'); SRV = null; history.replaceState(null, '', location.pathname); boot(); };
    var out = el('button', 'btn', 'Cerrar sesión');
    out.onclick = function () { if (confirm('¿Cerrar sesión de Plex en este celular?')) signOut(); };
    box.appendChild(el('br')); box.appendChild(again); box.appendChild(el('br')); box.appendChild(el('br')); box.appendChild(out);
    view.appendChild(box);
    // Ajustes, the same ones the TV has for playback
    var set = el('div', 'center');
    set.appendChild(el('h2', null, 'Reproducción'));
    function pick(label, options, value, onChange) {
      var row = el('label', 'subs'), sel = el('select');
      row.appendChild(el('span', null, label));
      options.forEach(function (o, i) { var op = el('option', null, o); op.value = String(i); if (i === value) op.selected = true; sel.appendChild(op); });
      sel.onchange = function () { onChange(+sel.value); savePrefs(); };
      row.appendChild(sel); set.appendChild(row);
    }
    pick('Calidad máxima', PC.QUALITIES.map(function (q) { return q.label; }), PREFS.maxQ, function (v) { PREFS.maxQ = v; });
    pick(t('settings.autoplay'), AUTOPLAY_S.map(function (n) { return n ? t('settings.autoplayIn', { n: n }) : t('settings.off'); }), PREFS.autoplay, function (v) { PREFS.autoplay = v; });
    checkFx().then(function (ok) {
      if (!ok) return;
      pick(t('menu.boost'), ['No', 'Sí'], PREFS.boostDialog ? 1 : 0, function (v) { PREFS.boostDialog = !!v; });
      pick(t('menu.loudness'), ['No', 'Sí'], PREFS.normalizeLoudness ? 1 : 0, function (v) { PREFS.normalizeLoudness = !!v; });
    });
    view.appendChild(set);
    // TVs paired with this phone (Plex Sleek on the TV: Ajustes -> Control desde el celular, then scan its code)
    var tvs = el('div', 'center');
    tvs.appendChild(el('h2', null, 'Teles'));
    if (!TVS.length) tvs.appendChild(el('div', 'meta', 'Para manejar una tele con Plex Sleek: en la tele andá a Ajustes > Control desde el celular y escaneá el código.'));
    var link = el('button', 'btn', '+ Vincular una tele nueva'); link.onclick = scanPair; tvs.appendChild(link);
    TVS.forEach(function (t) {
      var row = el('div', 'tvrow');
      var lab = el('span'); lab.appendChild(el('div', null, t.name + (t.online ? ' · conectada' : ' · app cerrada')));
      if (t.model) lab.appendChild(el('div', 'meta', t.model));
      row.appendChild(lab);
      var f = el('button', 'btn', 'Olvidar');
      f.onclick = function () { tvForget(t); account(); };
      row.appendChild(f); tvs.appendChild(row);
    });
    view.appendChild(tvs);
    var dg = el('div', 'center');
    var dbtn = el('button', 'btn', 'Diagnóstico del vínculo automático'); dbtn.onclick = diagnose;
    dg.appendChild(dbtn); view.appendChild(dg);
    // the page as an app of its own on the phone (icon, no browser bar): Chrome's prompt when it offers one
    if (!INSTALLED()) {
      var ins = el('div', 'center');
      ins.appendChild(el('h2', null, 'App'));
      var ibtn = el('button', 'btn', 'Instalar Plex Sleek como app');
      ibtn.onclick = function () {
        if (!INSTALL) return toast('En Chrome: menú ⋮ > Agregar a la pantalla principal > Instalar.');
        INSTALL.prompt();
        INSTALL.userChoice.then(function (c) { if (c.outcome === 'accepted') { INSTALL = null; toast('Listo: Plex Sleek queda entre tus apps.'); account(); } });
      };
      ins.appendChild(ibtn); view.appendChild(ins);
    }
  }
  // why a new TV of the house doesn't show up: what this phone sees of the lobby
  function diagnose() {
    var pop = popup('sheet', 'Diagnóstico'), box = pop.box;
    var body = el('div', 'sh-body'); box.appendChild(body);
    function line(l) { body.appendChild(el('div', 'sh-line' + (/^\s/.test(l) ? ' sub' : ''), l)); }
    function fill() {
      body.textContent = '';
      var st = !LOB.ws ? 'no conectado' : ['conectando', 'abierto', 'cerrando', 'cerrado'][LOB.ws.readyState] || '?';
      line('Cripto del navegador: ' + (window.Link && Link.ok ? 'sí' : 'NO'));
      line('Servidor: ' + (SRV ? SRV.name + ' (' + String(SRV.id || 'sin id').slice(0, 8) + ')' : 'ninguno'));
      line('Sesión de Plex propia: ' + (USER_TOKEN ? 'sí' : 'no'));
      line('Lobby: ' + st + (LOB.key ? ' · clave ' + LOB.key.slice(0, 8) : ''));
      line('Teles en este celular: ' + (TVS.length ? '' : 'ninguna'));
      TVS.forEach(function (t) { line('  ' + t.name + (t.tag ? ' · ' + t.tag.slice(0, 6) : '')); });
      var ig = lobbyIgnoreList();
      line('Descartadas con la X: ' + (ig.length ? ig.map(function (x) { return String(x.k).slice(0, 12); }).join(', ') : 'ninguna'));
      line('Relay: consultando…');
      var at = body.lastChild;
      var url = RELAY.replace(/^ws/, 'http') + '/lobby-info' + (LOB.key ? '?k=' + LOB.key : '');
      fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
        at.textContent = 'Relay: IP ' + (j.ip || '?') + (j.peers !== undefined ? ' · ' + j.peers + ' conexiones en este lobby (este celular cuenta como una)' : '');
      }).catch(function (e) { at.textContent = 'Relay: no responde (' + e.message + ')'; })
        .then(function () { remoteLog('diagnostico', body.innerText.replace(/\s*\n\s*/g, ' ; ').slice(0, 380)); });
      line('Eventos:');
      if (!LOB.log.length) line('  ninguno todavía');
      LOB.log.slice().reverse().forEach(function (x) { line('  ' + x.t + ' ' + x.m + (x.n > 1 ? ' (x' + x.n + ')' : '')); });
    }
    fill();
    var again = el('button', 'btn', 'Buscar de nuevo');
    again.onclick = function () { lobbyClose(); lobbyTick(); setTimeout(fill, 2500); };
    var forget = el('button', 'btn', 'Olvidar descartadas');
    forget.onclick = function () { localStorage.removeItem('ps.tvIgnore'); lobLog('descartadas borradas'); lobbySend({ t: 'hi' }); setTimeout(fill, 1500); };
    var copy = el('button', 'btn', 'Copiar');
    copy.onclick = function () {
      var done = function () { toast('Copiado'); }, fail = function () { toast('No se pudo copiar: hacé una captura'); };
      try { navigator.clipboard.writeText(body.innerText).then(done, fail); } catch (e) { fail(); }
    };
    box.appendChild(again); box.appendChild(forget); box.appendChild(copy);
  }

  // ---------- cast ----------
  var CAST = { ctx: null, player: null, ctl: null };
  // Plex Sleek's own Chromecast receiver (mobile/receiver/, published at .../receiver/): the app id the Google Cast
  // developer console gives for it. Empty: the Chromecast's plain player.
  var CAST_APP_ID = '';
  var NOW = null; // { it, session, offset, base, timer }

  window.__onGCastApiAvailable = function (ok) {
    if (!ok) return;
    CAST.ctx = cast.framework.CastContext.getInstance();
    CAST.ctx.setOptions({ receiverApplicationId: CAST_APP_ID || chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
    CAST.player = new cast.framework.RemotePlayer();
    CAST.ctl = new cast.framework.RemotePlayerController(CAST.player);
    CAST.ctl.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, onRemoteChange);
  };

  // ---------- Chromecast inside the Android app ----------
  // The web Cast library only runs in Chrome. The app (platforms/android) has Google's native Cast library behind
  // window.PlexSleekCast; here it gets dressed as the same objects the web library has (CastContext, RemotePlayer,
  // RemotePlayerController, chrome.cast.media.*), so the cast code above runs unchanged. Chromecasts the app finds
  // are listed by name in "Teles y Chromecast" (NCAST.routes).
  var NCAST = null;
  function installNativeCast(N) {
    var player = { isConnected: false, isMediaLoaded: false, mediaInfo: null, playerState: 'IDLE', currentTime: 0, duration: 0, isPaused: false, title: '' };
    var fns = [], msg = [], pending = {}, reqN = 0, session = null, idle = '', starting = null;
    NCAST = { routes: [], want: null };
    function fire(field) { fns.forEach(function (fn) { try { fn({ field: field, value: player[field] }); } catch (e) {} }); }
    function set(next) {
      var changed = [];
      for (var k in next) if (JSON.stringify(player[k]) !== JSON.stringify(next[k])) { player[k] = next[k]; changed.push(k); }
      // playerState last: the cast code reads the position and the loaded media when the state changes
      changed.sort(function (a, b) { return (a === 'playerState') - (b === 'playerState'); }).forEach(fire);
    }
    function mkSession(device) {
      return {
        getCastDevice: function () { return { friendlyName: device }; },
        getMediaSession: function () { return { idleReason: idle || null }; },
        addMessageListener: function (ns, fn) { msg.push(fn); },
        loadMedia: function (req) {
          var mi = req.media, md = mi.metadata || {};
          var j = { url: mi.contentId, type: mi.contentType, hls: !!mi.hlsSegmentFormat, dur: mi.duration, start: req.currentTime, custom: mi.customData || null,
            meta: { kind: md.kind, title: md.title, series: md.seriesTitle, season: md.season, episode: md.episode, year: md.releaseDate,
              images: (md.images || []).map(function (i) { return i.url; }) } };
          return new Promise(function (res, rej) { var id = ++reqN; pending[id] = { res: res, rej: rej }; N.load(JSON.stringify(j), id); });
        }
      };
    }
    window.__nativeCast = { on: function (m) {
      if (m.t === 'routes') {
        NCAST.routes = m.routes || [];
        if (NCAST.onRoutes) NCAST.onRoutes();
      } else if (m.t === 'session') {
        session = mkSession(m.device);
        if (starting) { starting.res(); starting = null; }
        set({ isConnected: true });
      } else if (m.t === 'failed') {
        if (starting) { starting.rej({ code: 'session_error', description: 'no se pudo conectar (' + m.why + ')' }); starting = null; }
      } else if (m.t === 'ended') {
        session = null;
        set({ isConnected: false, isMediaLoaded: false, mediaInfo: null, playerState: 'IDLE' });
      } else if (m.t === 'status') {
        idle = m.idle || '';
        if (idle === 'ERROR') msg.forEach(function (fn) { fn('urn:x-cast:com.google.cast.media', JSON.stringify({ type: 'ERROR' })); });
        set({ isMediaLoaded: !!m.loaded, mediaInfo: m.contentId ? { contentId: m.contentId } : null, currentTime: m.pos || 0,
          duration: m.dur || 0, isPaused: m.state === 'PAUSED', title: m.title || '', playerState: m.state || 'IDLE' });
      } else if (m.t === 'load') {
        var p = pending[m.id]; delete pending[m.id];
        if (p) { if (m.ok) p.res(); else p.rej({ code: m.code }); }
      }
    } };
    function Media(id, type) { this.contentId = id; this.contentType = type; }
    function Tv() { this.kind = 'tv'; }
    function Movie() { this.kind = 'movie'; }
    window.chrome = window.chrome || {};
    window.chrome.cast = {
      AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' },
      Image: function (u) { this.url = u; },
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845', MediaInfo: Media, TvShowMediaMetadata: Tv, MovieMediaMetadata: Movie,
        LoadRequest: function (mi) { this.media = mi; this.autoplay = true; this.currentTime = null; },
        StreamType: { BUFFERED: 'BUFFERED' }, HlsSegmentFormat: { TS: 'ts' }, HlsVideoSegmentFormat: { MPEG2_TS: 'mpeg2_ts' },
        PlayerState: { IDLE: 'IDLE', PLAYING: 'PLAYING', PAUSED: 'PAUSED', BUFFERING: 'BUFFERING' }
      }
    };
    var ctx = {
      setOptions: function (o) { if (o && o.receiverApplicationId && N.setReceiver) N.setReceiver(o.receiverApplicationId); },
      getCurrentSession: function () { return session; },
      // the Chromecast chosen in the picker (NCAST.want); with only one in the house, that one
      requestSession: function () {
        var id = NCAST.want || (NCAST.routes.length === 1 ? NCAST.routes[0].id : null);
        NCAST.want = null;
        if (!id) return Promise.reject({ code: 'cancel' });
        return new Promise(function (res, rej) { starting = { res: res, rej: rej }; N.select(id); });
      },
      endCurrentSession: function (stop) { N.end(!!stop); }
    };
    window.cast = { framework: {
      CastContext: { getInstance: function () { return ctx; } },
      RemotePlayer: function () { return player; },
      RemotePlayerController: function () {
        return {
          addEventListener: function (type, fn) { fns.push(fn); },
          seek: function () { N.seek(player.currentTime * 1000); },
          playOrPause: function () { if (player.isPaused) N.play(); else N.pause(); },
          stop: function () { N.stop(); }
        };
      },
      RemotePlayerEventType: { ANY_CHANGE: 'anyChanged' }
    } };
    window.__onGCastApiAvailable(true);
    N.refresh();
  }
  // in the app: its own Cast; anywhere else, Google's web library (it calls __onGCastApiAvailable when ready)
  if (window.PlexSleekCast && window.PlexSleekCast.available()) installNativeCast(window.PlexSleekCast);
  else {
    var castSc = document.createElement('script');
    castSc.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
    document.head.appendChild(castSc);
  }

  // How to send a file, best first. "direct": the file itself, when it is MP4 with codecs Chromecasts take.
  // "copy": the server repackages it as HLS and keeps the video (HEVC, HDR) untouched, converting only the audio if
  // needed. "convert": the server's web profile, which turns everything into H.264 + AAC/MP3 that every Chromecast
  // plays. Each is tried in turn when the Chromecast refuses the previous one or it doesn't start playing.
  function castModes(it) {
    var m = (it.Media || [])[0] || {}, v = (m.videoCodec || '').toLowerCase(), a = (m.audioCodec || '').toLowerCase();
    var modes = [];
    if (/^(mp4|m4v|mov)$/.test(m.container || '') && /^(h264|hevc|h265)$/.test(v) && /^(aac|mp3|ac3|eac3)$/.test(a)) modes.push('direct');
    // Many Chromecasts take HEVC inside HLS without decoding it (endless spinner), so "copy" goes first only where
    // converting loses the most: HDR and 4K. Elsewhere it is the fallback.
    var vs = ((((m.Part || [])[0] || {}).Stream) || []).filter(function (x) { return x.streamType === 1; })[0] || {};
    var hdr = /smpte2084|arib-std-b67/.test(vs.colorTrc || '') || !!vs.DOVIPresent, big = (m.width || 0) > 1920;
    var copy = v && v !== 'h264';
    if (copy && (hdr || big)) modes.push('copy');
    modes.push('convert');
    if (copy && !(hdr || big)) modes.push('copy');
    // burned subtitles, audio enhancements, another audio track or a quality cap: only a conversion does them, so
    // it goes first and the rest stay as fallbacks that play without them
    if (wantsConvert(it)) modes = ['convert'].concat(modes.filter(function (x) { return x !== 'convert'; }));
    return modes;
  }
  function qualityCap() { return PC.QUALITIES[PREFS.maxQ] || PC.QUALITIES[0]; }
  function wantsConvert(it) {
    var m = (it.Media || [])[0] || {}, q = qualityCap();
    return !!subChosen(it) || audioFx(it) || needsServerAudio(it) || !!(q.kbps && m.bitrate && m.bitrate > q.kbps);
  }
  function transcodeParams(it, offset, session, mode) {
    var p = { path: '/library/metadata/' + it.ratingKey, protocol: 'hls', directPlay: 0, directStream: 1, directStreamAudio: 1,
      fastSeek: 1, mediaIndex: 0, partIndex: 0, session: session, 'X-Plex-Session-Identifier': session,
      // The server's web profile copies H.264/AAC and converts the rest. Its "Chromecast" profile answers "neither
      // direct play nor conversion" for any file.
      'X-Plex-Platform': 'Chrome',
      offset: Math.floor(offset / 1000), videoQuality: 100, maxVideoBitrate: 20000, subtitles: subChosen(it) ? 'burn' : 'none', copyts: 1 };
    // the web profile converts audio to MP3, which the Chromecast's HLS player doesn't take inside TS: AAC instead
    if (mode === 'convert') {
      p['X-Plex-Client-Profile-Extra'] = 'add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=h264&audioCodec=aac&replace=true)';
      var q = qualityCap();
      if (q.kbps) { p.maxVideoBitrate = q.kbps; p.videoResolution = q.res; }
      var fx = PC.fxParams(PREFS, PC.selected(PC.partOf(it), 2), FX.ok);
      for (var k in fx) p[k] = fx[k];
    }
    if (mode === 'here-copy') {
      // phone: the video as it is (H.264 or HEVC up to 10-bit), the audio to AAC stereo, subtitles apart (as text)
      p['X-Plex-Client-Profile-Extra'] = ['add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=hevc,h264&audioCodec=aac&replace=true)',
        'add-limitation(scope=videoCodec&scopeName=hevc&type=upperBound&name=video.bitDepth&value=10&replace=true)',
        'add-limitation(scope=videoAudioCodec&scopeName=*&type=upperBound&name=audio.channels&value=2&replace=true)'].join('+');
      p.maxVideoBitrate = 200000;
      p.subtitles = 'none';
    }
    if (mode === 'copy') {
      // the TV-style profile that also lets HEVC up to 10-bit into the stream (same as the LG and Samsung builds)
      p['X-Plex-Platform'] = 'Samsung Tizen';
      p['X-Plex-Client-Profile-Extra'] = ['append-transcode-target-codec(type=videoProfile&context=streaming&protocol=hls&videoCodec=hevc)',
        'add-limitation(scope=videoCodec&scopeName=hevc&type=upperBound&name=video.bitDepth&value=10&replace=true)',
        'add-limitation(scope=videoAudioCodec&scopeName=*&type=upperBound&name=audio.channels&value=6&replace=true)'].join('+');
      p.maxVideoBitrate = 200000;
    }
    return p;
  }
  function castMetadata(it) {
    var md;
    if (it.type === 'episode') {
      md = new chrome.cast.media.TvShowMediaMetadata();
      md.seriesTitle = it.grandparentTitle; md.season = it.parentIndex; md.episode = it.index;
      md.title = it.title;
    } else {
      md = new chrome.cast.media.MovieMediaMetadata();
      md.title = it.title; md.releaseDate = it.year ? String(it.year) : undefined;
    }
    var poster = it.type === 'episode' ? (it.grandparentThumb || it.thumb) : it.thumb;
    md.images = [new chrome.cast.Image(img(it.art || it.grandparentArt || poster, 1280, 720)), new chrome.cast.Image(img(poster, 400, 600))];
    return md;
  }

  // the Android app (a WebView: platforms/android) has no Cast: it opens this same page in Chrome for that
  var APP = window.PlexSleekApp || null;
  function castInChrome() {
    if (APP) { APP.openInBrowser(location.href); toast('Abro Chrome: el Chromecast se elige desde ahí.'); return; }
    toast('Cast no está disponible en este navegador: abrí la página en Chrome.');
  }
  function castItem(it, offset) {
    if (!CAST.ctx) { castInChrome(); return; }
    var s = CAST.ctx.getCurrentSession();
    (s ? Promise.resolve(s) : CAST.ctx.requestSession().then(function () { return CAST.ctx.getCurrentSession(); })).then(function (session) {
      if (!session) throw new Error('sin Chromecast');
      dropUpNext();
      stopNow(false);
      NOW = { it: it, offset: offset, modes: castModes(it), mode: null, session: null, base: null, lastReport: 0, ended: false, started: false, diag: [], nb: null };
      var mine = NOW;
      PC.neighbors(it).then(function (nb) { if (NOW === mine) { mine.nb = nb; navButtons(); } }).catch(function () {});
      listenMedia(session);
      showRemote();
      return castNext(session);
    }).catch(function (e) {
      if (e && e.code === 'cancel') return;
      toast('No se pudo castear: ' + (e && (e.message || e.description || e.code) || e));
    });
  }
  // send the next mode in NOW.modes; a failure moves on to the one after it
  function castNext(session) {
    var now = NOW;
    if (!now) return Promise.resolve();
    clearTimeout(now.watchdog);
    if (now.session) fire('/video/:/transcode/universal/stop', { session: now.session });
    var mode = now.modes.shift();
    if (!mode) { var diag = now.diag; stopNow(); castError(now.it, diag); return Promise.resolve(); }
    now.att = { mode: mode };
    now.diag.push(now.att);
    now.mode = mode; now.base = null; now.started = false; now.loaded = false;
    now.session = Math.random().toString(36).slice(2);
    var it = now.it, ready, mi;
    now.dec = null;
    if (mode === 'direct') {
      var part = (((it.Media || [])[0] || {}).Part || [])[0] || {};
      mi = new chrome.cast.media.MediaInfo(url(part.key), 'video/mp4');
      now.base = 0;
      ready = Promise.resolve();
    } else {
      var p = transcodeParams(it, now.offset, now.session, mode);
      // the server refuses a stream start whose session has no decision yet: ask for it first
      ready = fetch(url('/video/:/transcode/universal/decision', p), { headers: { Accept: 'application/json' } }).then(function (r) {
        if (!r.ok) { now.att.why = 'el servidor no pudo prepararlo (HTTP ' + r.status + ')'; throw new Error(now.att.why); }
        return r.json();
      }).then(function (dec) {
        now.dec = dec;
        mi = new chrome.cast.media.MediaInfo(url('/video/:/transcode/universal/start.m3u8', p), 'application/x-mpegURL');
        mi.hlsSegmentFormat = chrome.cast.media.HlsSegmentFormat.TS;
        mi.hlsVideoSegmentFormat = chrome.cast.media.HlsVideoSegmentFormat.MPEG2_TS;
      });
    }
    return ready.then(function () {
      if (NOW !== now) return;
      mi.streamType = chrome.cast.media.StreamType.BUFFERED;
      mi.duration = (it.duration || 0) / 1000;
      mi.metadata = castMetadata(it);
      // for the Plex Sleek receiver's screens: the summary, and the shift of a converted stream (it starts at the
      // resume point) so it shows the real position
      mi.customData = { summary: (it.summary || '').slice(0, 600), year: it.year ? String(it.year) : '',
        offset: mode === 'direct' ? 0 : now.offset / 1000, duration: (it.duration || 0) / 1000 };
      now.url = mi.contentId;
      var req = new chrome.cast.media.LoadRequest(mi);
      req.autoplay = true;
      if (mode === 'direct') req.currentTime = now.offset / 1000;
      // a stream the Chromecast accepts but never starts (unsupported profile) also moves on
      now.watchdog = setTimeout(function () {
        if (NOW === now && !now.started) { if (!now.att.why) now.att.why = 'lo aceptó pero no arrancó en 25 s'; castNext(session); }
      }, 25000);
      return session.loadMedia(req).then(function () { now.loaded = true; }, function (e) {
        if (NOW !== now) return;
        if (!now.att.why) now.att.why = 'lo rechazó al cargarlo (' + (e && (e.code || e) || '?') + ')';
        return castNext(session);
      });
    }).catch(function (e) {
      if (NOW !== now) return;
      if (!now.att.why) now.att.why = (e && e.message) || String(e);
      return castNext(session);
    });
  }

  // The receiver's own reasons (LOAD_FAILED, ERROR with detailedErrorCode) only travel on the raw media channel.
  // Codes: https://developers.google.com/cast/docs/reference/web_receiver/cast.framework.events#.DetailedErrorCode
  function listenMedia(session) {
    var cs = CAST.ctx.getCurrentSession();
    if (!cs || cs === CAST.listened) return;
    CAST.listened = cs;
    try {
      cs.addMessageListener('urn:x-cast:com.google.cast.media', function (ns, raw) {
        var m; try { m = JSON.parse(raw); } catch (e) { return; }
        var att = NOW && NOW.att;
        if (!att) return;
        var bits = [];
        if (/^(LOAD_FAILED|LOAD_CANCELLED|ERROR|INVALID_REQUEST)$/.test(m.type)) bits.push(m.type);
        (m.status || []).forEach(function (st) { if (st.idleReason === 'ERROR') bits.push('IDLE/ERROR'); });
        if (m.detailedErrorCode) bits.push('código ' + m.detailedErrorCode);
        if (m.reason) bits.push(m.reason);
        if (bits.length) att.recv = (att.recv ? att.recv + ', ' : '') + bits.join(' ');
      });
    } catch (e) {}
  }
  var MODE_NAME = { direct: 'Archivo directo', copy: 'Copiar el video (HEVC)', convert: 'Convertir a H.264' };
  function castError(it, diag, title) {
    var box = popup('cast-err', title || 'El Chromecast no pudo reproducir este video').box;
    var m = (it.Media || [])[0] || {};
    box.appendChild(el('div', 'meta', [m.container, m.videoCodec, m.videoProfile, m.audioCodec && m.audioCodec + ' ' + (m.audioChannels || '') + 'ch',
      m.width && m.width + 'x' + m.height].filter(Boolean).join(' · ')));
    diag.forEach(function (a, i) {
      box.appendChild(el('div', 'ce-line', (i + 1) + '. ' + (MODE_NAME[a.mode] || a.mode) + ': ' + (a.why || 'falló') + (a.recv ? ' [' + a.recv + ']' : '')));
    });
  }

  // HLS from the transcoder may restart its clock at 0 instead of keeping the file's timestamps
  function nowPos() {
    if (!NOW || !CAST.player) return 0;
    var t = CAST.player.currentTime * 1000;
    if (NOW.base === null && t > 0) NOW.base = (NOW.offset && t < NOW.offset - 5000) ? NOW.offset : 0;
    return t + (NOW.base || 0);
  }
  function report(state) {
    if (!NOW) return;
    NOW.lastReport = Date.now();
    var d = NOW.it.duration || 0;
    fire('/:/timeline', { ratingKey: NOW.it.ratingKey, key: '/library/metadata/' + NOW.it.ratingKey, state: state,
      time: Math.floor(state !== 'stopped' ? nowPos() : NOW.ended ? d : (NOW.lastPos || nowPos())), duration: d, 'X-Plex-Session-Identifier': NOW.session });
  }
  function stopNow(hide) {
    if (!NOW) return;
    // a cast that never started has no position to save
    if (NOW.started) report('stopped');
    fire('/video/:/transcode/universal/stop', { session: NOW.session });
    clearTimeout(NOW.watchdog);
    NOW = null;
    if (hide !== false) $('remote').classList.add('hidden');
  }

  function onRemoteChange(e) {
    var p = CAST.player;
    if (!NOW) {
      // joined a session started earlier (page reload): show the controls without Plex reporting
      if (p.isMediaLoaded && p.mediaInfo) { $('remote').classList.remove('hidden'); $('r-title').textContent = p.title || ''; $('r-sub').textContent = ''; updateRemote(); }
      return;
    }
    if (e.field === 'isConnected' && !p.isConnected) { stopNow(); return; }
    // events of whatever played before this load (still arriving while it loads) are not this item's
    var mine = NOW.loaded && p.mediaInfo && p.mediaInfo.contentId === NOW.url;
    if (!NOW.started) {
      if (mine && p.playerState === chrome.cast.media.PlayerState.PLAYING && p.currentTime > 0) {
        NOW.started = true; clearTimeout(NOW.watchdog);
      } else if (e.field === 'playerState' && p.playerState === chrome.cast.media.PlayerState.IDLE && NOW.mode && NOW.loaded) {
        // the Chromecast took the stream but gave up before playing it: try the next mode
        // (loaded: the IDLE that ends whatever was playing before the load doesn't count)
        var mode = NOW.mode; NOW.mode = null;
        if (NOW.att && !NOW.att.why) {
          var ms = null; try { ms = CAST.ctx.getCurrentSession().getMediaSession(); } catch (e2) {}
          NOW.att.why = 'lo empezó a cargar y se rindió' + (ms && ms.idleReason ? ' (' + ms.idleReason + ')' : '');
        }
        if (mode) castNext(CAST.ctx.getCurrentSession());
        return;
      }
    }
    if (e.field === 'playerState' && p.playerState === chrome.cast.media.PlayerState.IDLE && NOW.started) {
      // finished only when it got near the end on its own: stopped from elsewhere or a dead stream keeps its resume point
      var ms2 = null; try { ms2 = CAST.ctx.getCurrentSession().getMediaSession(); } catch (e3) {}
      var why = ms2 && ms2.idleReason;
      NOW.ended = why !== 'CANCELLED' && why !== 'INTERRUPTED' && why !== 'ERROR' && (NOW.lastPos || 0) > (NOW.it.duration || 0) * 0.9;
      var nb = NOW.nb, ended = NOW.ended;
      stopNow();
      if (ended && nb && nb.next) upNext(nb.next, function () { playFull(nb.next, 'cast'); });
      return;
    }
    if (mine && NOW.started && p.isMediaLoaded) NOW.lastPos = nowPos();
    updateRemote();
    if (mine && NOW.started && Date.now() - NOW.lastReport > 10000 && p.isMediaLoaded) report(p.isPaused ? 'paused' : 'playing');
  }

  function showRemote() {
    var it = NOW.it;
    $('remote').classList.remove('hidden', 'tv');
    $('r-title').textContent = it.type === 'episode' ? it.grandparentTitle : it.title;
    $('r-sub').textContent = it.type === 'episode' ? 'T' + it.parentIndex + ' · E' + it.index + ' · ' + it.title : (it.year || '');
    var poster = it.type === 'episode' ? (it.grandparentThumb || it.thumb) : it.thumb;
    $('r-art').style.backgroundImage = poster ? 'url("' + img(poster, 80, 120) + '")' : '';
    $('r-time').textContent = 'Cargando…';
    navButtons();
  }
  // previous / next episode on the bar while casting, when there are any
  function navButtons() {
    var nb = NOW && NOW.nb, r = $('remote');
    r.classList.toggle('nav', !!(nb && (nb.next || nb.prev)));
    if (!r.classList.contains('tv')) { $('r-prev').disabled = !(nb && nb.prev); $('r-next').disabled = !(nb && nb.next); }
  }
  var seeking = false;
  function updateRemote() {
    var p = CAST.player, d = NOW ? (NOW.it.duration || 0) : p.duration * 1000, pos = NOW ? nowPos() : p.currentTime * 1000;
    $('r-play').innerHTML = icon(p.isPaused ? 'play' : 'pause');
    $('r-play').setAttribute('aria-label', p.isPaused ? 'Reproducir' : 'Pausa');
    if (!seeking && d) $('r-seek').value = Math.round(pos / d * 1000);
    if (p.isMediaLoaded) $('r-time').textContent = fmt(pos) + ' / ' + fmt(d);
  }
  // a transcoded stream starts where it was opened: going back before that opens it again from there
  function castRestartAt(ms) {
    if (!NOW || NOW.mode === 'direct' || !NOW.offset || ms >= NOW.offset - 2000) return false;
    var it = NOW.it; NOW.ended = false; castItem(it, Math.max(0, ms));
    return true;
  }
  function seekBy(sec) {
    var p = CAST.player;
    if (!p || !p.isMediaLoaded) return;
    if (castRestartAt(nowPos() + sec * 1000)) return;
    p.currentTime = Math.max(0, p.currentTime + sec);
    CAST.ctl.seek();
  }
  // the bar drives the TV when it shows the TV's playback (tvMode), the Chromecast otherwise
  $('r-play').onclick = function () {
    if (tvMode()) { var st = TVC.st; tvCmd({ c: st.paused ? 'resume' : 'pause' }); st.paused = st.paused ? 0 : 1; tvBar(); return; }
    if (CAST.ctl) CAST.ctl.playOrPause();
  };
  $('r-back10').onclick = function () { if (tvMode()) return tvCmd({ c: 'seekBy', s: -10 }); seekBy(-10); };
  $('r-fwd30').onclick = function () { if (tvMode()) return tvCmd({ c: 'seekBy', s: 30 }); seekBy(30); };
  $('r-prev').onclick = function () {
    if (tvMode()) return tvCmd({ c: 'prev' });
    if (NOW && NOW.nb && NOW.nb.prev) playFull(NOW.nb.prev, 'cast');
  };
  $('r-next').onclick = function () {
    if (tvMode()) return tvCmd({ c: 'next' });
    // jumping ahead early keeps its resume point instead of marking it watched
    if (NOW && NOW.nb && NOW.nb.next) { NOW.ended = nowPos() > (NOW.it.duration || 0) * 0.9; playFull(NOW.nb.next, 'cast'); }
  };
  // tapping what is playing opens the full-screen control
  $('r-art').onclick = $('r-info').onclick = function () { openCtl(); };
  $('r-how').onclick = function () {
    if (tvMode()) {
      var rk = TVC.st.rk;
      return sheet(t('menu.info'), api('/library/metadata/' + rk).then(function (mc) {
        var it = (mc.Metadata || [])[0];
        if (!it) return ['No se encontró en el servidor.'];
        return PC.infoLines(it).then(function (lines) { return ['En ' + TVC.name + ' (cómo lo reproduce: en la tele, menú ▼ > Info)', ''].concat(lines); });
      }));
    }
    if (!NOW) return;
    var now = NOW;
    sheet('Cómo se reproduce', PC.infoLines(now.it).then(function (info) {
      return howLines('Chromecast', now.mode, now.dec).concat([''], info);
    }));
  };
  $('r-stop').onclick = function () {
    if (tvMode()) { tvCmd({ c: 'stop' }); TVC.st.a = 0; tvBar(); return; }
    if (CAST.ctl) CAST.ctl.stop(); stopNow();
  };
  $('r-seek').oninput = function () {
    seeking = true;
    var d = tvMode() ? (TVC.st.dur || 0) : NOW ? (NOW.it.duration || 0) : CAST.player.duration * 1000;
    $('r-time').textContent = fmt($('r-seek').value / 1000 * d) + ' / ' + fmt(d);
  };
  $('r-seek').onchange = function () {
    if (tvMode()) {
      seeking = false;
      var ms = Math.round($('r-seek').value / 1000 * (TVC.st.dur || 0));
      tvCmd({ c: 'seek', ms: ms }); TVC.st.pos = ms; TVC.stAt = Date.now(); tvBar();
      return;
    }
    seeking = false;
    var p = CAST.player, d = NOW ? (NOW.it.duration || 0) : p.duration * 1000;
    if (!p || !p.isMediaLoaded || !d) return;
    var target = $('r-seek').value / 1000 * d;
    if (castRestartAt(target)) return;
    p.currentTime = Math.max(0, (target - (NOW && NOW.base || 0)) / 1000);
    CAST.ctl.seek();
  };
  window.addEventListener('pagehide', function () { if (NOW) report(CAST.player && CAST.player.isPaused ? 'paused' : 'playing'); });

  // ---------- next episode, info (cast and phone) ----------
  // An item from a list lacks its streams: fetch it whole before playing it
  function playFull(it, where) {
    api('/library/metadata/' + it.ratingKey).then(function (mc) {
      var full = (mc.Metadata || [])[0];
      if (!full) throw new Error('no encontrado');
      if (where === 'cast') castItem(full, 0); else playHere(full, 0);
    }).catch(function (e) { toast('No se pudo abrir: ' + e.message); });
  }
  // "Sigue en 5 s" after an episode ends, with Ver ahora / Cancelar; off when Autoplay is off
  function dropUpNext() { var b = $('upnext'); if (b) b.remove(); }
  function upNext(next, go) {
    var secs = AUTOPLAY_S[PREFS.autoplay] || 0, old = $('upnext');
    if (old) old.remove();
    if (!secs) return;
    var box = el('div'); box.id = 'upnext';
    var txt = el('div', 'un-t'), btns = el('div', 'actions');
    var now = el('button', 'btn primary', 'Ver ahora'), no = el('button', 'btn', 'Cancelar');
    box.appendChild(txt); btns.appendChild(now); btns.appendChild(no); box.appendChild(btns);
    document.body.appendChild(box);
    var left = secs, timer = null;
    function draw() { txt.textContent = 'Sigue ' + (next.type === 'episode' ? 'T' + next.parentIndex + 'E' + next.index + ' · ' : '') + next.title + ' en ' + left + ' s'; }
    function done() { clearInterval(timer); box.remove(); }
    now.onclick = function () { done(); go(); };
    no.onclick = done;
    draw();
    timer = setInterval(function () { if (!box.parentNode) return clearInterval(timer); if (--left <= 0) { done(); go(); } else draw(); }, 1000);
  }
  // what is happening to the stream, for the info sheet: the device, then the server's decision per track
  function howLines(where, mode, dec) {
    var name = { direct: 'archivo original', copy: 'video copiado (HEVC)', convert: 'convertido a H.264', pass: 'video copiado',
      'here-copy': 'video sin convertir (el servidor solo pasa el audio a AAC)' }[mode] || mode || '?';
    var out = ['En ' + where + ': ' + name];
    if (mode === 'direct') out.push(t('how.direct'));
    else if (dec) out = out.concat(PC.decisionLines(dec));
    return out;
  }

  // ---------- full-screen control: what is playing on a TV or a Chromecast, with every option it can change ----------
  var CTL = { open: false, key: '' };
  function ctlSource() {
    if (CTL.want === 'tv' && tvPlaying(TVC)) return 'tv';
    if (NOW) return 'cast';
    if (tvPlaying(TVC)) return 'tv';
    return null;
  }
  function openCtl(want) {
    CTL.want = want === 'tv' || want === 'cast' ? want : null;
    if (!ctlSource()) return;
    var old = $('ctl'); if (old) old.remove();
    var box = el('div'); box.id = 'ctl';
    box.innerHTML = '<div class="c-top"><button class="icon c-x" aria-label="Cerrar" data-icon="down"></button><div class="c-where"></div></div>' +
      '<div class="c-art"></div><div class="c-title"></div><div class="c-sub"></div>' +
      '<input class="c-seek" type="range" min="0" max="1000" value="0"><div class="c-time"></div>' +
      '<div class="c-btns"><button class="icon" data-a="prev" aria-label="Anterior" data-icon="prev"></button><button class="icon" data-a="back" aria-label="Atrás 10 segundos" data-icon="back10"></button>' +
      '<button class="icon big" data-a="play" aria-label="Pausa" data-icon="pause"></button><button class="icon" data-a="fwd" aria-label="Adelante 30 segundos" data-icon="fwd30"></button>' +
      '<button class="icon" data-a="next" aria-label="Siguiente" data-icon="next"></button><button class="icon" data-a="stop" aria-label="Detener" data-icon="stop"></button></div>' +
      '<div class="c-opts"></div><div class="c-how"></div>';
    fillIcons(box);
    document.body.appendChild(box);
    CTL.open = true; CTL.key = '';
    box.querySelector('.c-x').onclick = closeCtl;
    var map = { prev: 'r-prev', back: 'r-back10', play: 'r-play', fwd: 'r-fwd30', next: 'r-next', stop: 'r-stop' };
    Array.prototype.forEach.call(box.querySelectorAll('.c-btns button'), function (b) {
      b.onclick = function () { $(map[b.getAttribute('data-a')]).onclick(); setTimeout(ctlRender, 50); if (b.getAttribute('data-a') === 'stop') closeCtl(); };
    });
    var seek = box.querySelector('.c-seek');
    seek.oninput = function () { CTL.seeking = true; var d = ctlDur(); box.querySelector('.c-time').textContent = fmt(seek.value / 1000 * d) + ' / ' + fmt(d); };
    seek.onchange = function () { CTL.seeking = false; $('r-seek').value = seek.value; $('r-seek').onchange(); };
    history.pushState({ ctl: 1 }, '');
    ctlRender();
  }
  function closeCtl() {
    var b = $('ctl');
    if (!b) return;
    b.remove(); CTL.open = false;
    if (history.state && history.state.ctl) history.back();
  }
  window.addEventListener('popstate', function () { if (CTL.open) { var b = $('ctl'); if (b) b.remove(); CTL.open = false; } });
  function ctlDur() { return ctlSource() === 'tv' ? (TVC.st.dur || 0) : NOW ? (NOW.it.duration || 0) : 0; }
  setInterval(function () { if (CTL.open && !document.hidden) ctlRender(); }, 1000);
  function ctlRender() {
    var box = $('ctl');
    if (!box) return;
    var src = ctlSource();
    if (!src) { closeCtl(); return; }
    var q = function (c) { return box.querySelector(c); };
    var title, sub, thumb, paused, pos, dur = ctlDur(), prev, next;
    if (src === 'tv') {
      var st = TVC.st;
      q('.c-where').textContent = 'En ' + TVC.name;
      title = st.title; sub = st.sub; thumb = st.srv === (SRV && SRV.id) ? st.thumb : null;
      paused = st.paused; pos = tvPos(st, TVC.stAt); prev = st.prev; next = st.next;
    } else {
      var it = NOW.it, p = CAST.player || {}, cs = CAST.ctx && CAST.ctx.getCurrentSession(), dev = cs && cs.getCastDevice && cs.getCastDevice();
      q('.c-where').textContent = 'Chromecast' + (dev ? ': ' + dev.friendlyName : '');
      title = it.type === 'episode' ? it.grandparentTitle : it.title;
      sub = it.type === 'episode' ? 'T' + it.parentIndex + ' · E' + it.index + ' · ' + it.title : (it.year || '');
      thumb = it.type === 'episode' ? (it.grandparentThumb || it.thumb) : it.thumb;
      paused = p.isPaused; pos = nowPos(); prev = NOW.nb && NOW.nb.prev; next = NOW.nb && NOW.nb.next;
    }
    q('.c-title').textContent = title || '';
    q('.c-sub').textContent = sub || '';
    var art = thumb ? 'url("' + img(thumb, 400, 600) + '")' : '';
    if (q('.c-art')._art !== art) { q('.c-art').style.backgroundImage = art; q('.c-art')._art = art; }
    var playB = q('[data-a="play"]');
    playB.innerHTML = icon(paused ? 'play' : 'pause');
    q('[data-a="prev"]').disabled = !prev; q('[data-a="next"]').disabled = !next;
    if (!CTL.seeking) { if (dur) q('.c-seek').value = Math.round(pos / dur * 1000); q('.c-time').textContent = fmt(pos) + ' / ' + fmt(dur); }
    // the options only get rebuilt when they change, so a list being used stays open
    var opts = src === 'tv' ? tvOptions(TVC.st) : castOptions(NOW),
      key = JSON.stringify([src, src === 'cast' ? NOW.session : TVC.room, opts.map(function (o) { return [o.label, o.value, o.list]; })]);
    if (key !== CTL.key) { CTL.key = key; drawOptions(q('.c-opts'), opts); }
    var how = src === 'tv' ? (TVC.st.how ? [TVC.st.how.video, TVC.st.how.audio, TVC.st.how.tv] : []) : howLines('Chromecast', NOW.mode, NOW.dec);
    var hk = how.join('|');
    if (q('.c-how')._k !== hk) {
      q('.c-how')._k = hk; q('.c-how').textContent = '';
      if (how.length) q('.c-how').appendChild(el('h4', null, 'Cómo se reproduce'));
      how.filter(Boolean).forEach(function (l) { q('.c-how').appendChild(el('div', 'sh-line', l)); });
    }
  }
  // one option: a list (audio, subtitles) or a value changed with ◀ ▶ (everything else, same as the TV's menu)
  function drawOptions(node, opts, title) {
    node.textContent = '';
    if (opts.length && title !== '') node.appendChild(el('h4', null, title || 'Opciones'));
    opts.forEach(function (o) {
      var row = el('div', 'c-opt');
      row.appendChild(el('span', 'co-l', o.label));
      if (o.list) {
        var sel = el('select');
        o.list.forEach(function (x) { var op = el('option', null, x.l); op.value = String(x.id); if (x.sel) op.selected = true; sel.appendChild(op); });
        sel.onchange = function () { o.pick(+sel.value); };
        row.appendChild(sel);
      } else {
        var l = iconBtn('left', 'Menos'), v = el('span', 'co-v', o.value), r = iconBtn('right', 'Más');
        l.onclick = function () { o.change(-1); }; r.onclick = function () { o.change(1); };
        row.appendChild(l); row.appendChild(v); row.appendChild(r);
      }
      node.appendChild(row);
    });
  }
  // A change made here shows at once, without waiting for the TV to answer (it takes a second or more, and quick taps
  // went unseen): what was picked holds until the TV reports the same, or for a few seconds.
  var TVP = {}; // 'page|label' -> { k?, id?, until }
  function tvPending(key) {
    var p = TVP[key];
    if (p && p.until > Date.now() && p.room === TVC.room) return p;
    delete TVP[key];
    return null;
  }
  function tvOptions(st) {
    var out = [], t0 = TVC;
    function list(kind, label, items) {
      var key = 'track|' + kind, p = tvPending(key);
      if (p && items.some(function (x) { return x.sel && x.id === p.id; })) { delete TVP[key]; p = null; } // the TV has it now
      if (p) items = items.map(function (x) { return { id: x.id, l: x.l, sel: x.id === p.id }; });
      out.push({ label: label, list: items, pick: function (id) {
        TVP[key] = { id: id, room: t0.room, until: Date.now() + 5000 };
        tvSend(t0, { c: 'track', kind: kind, id: id });
      } });
    }
    if (st.audio && st.audio.length > 1) list('audio', 'Audio', st.audio);
    if (st.subs && st.subs.length) list('sub', 'Subtítulos', [{ id: 0, l: 'Sin subtítulos', sel: !st.subs.some(function (x) { return x.sel; }) }].concat(st.subs));
    function rows(list, page) {
      (list || []).forEach(function (r) {
        var key = page + '|' + r.l, p = tvPending(key), value = r.v;
        if (p && r.o && p.k === r.k) { delete TVP[key]; p = null; } // the TV caught up
        if (p) value = r.o ? r.o[p.k] : r.v + ' …';
        out.push({ label: r.l, value: value, change: function (d) {
          // the row as the TV last reported it (the buttons stay drawn while the value shown doesn't change)
          var fresh = ((TVC === t0 && t0.st && t0.st[page === 'look' ? 'look' : 'rows']) || []).filter(function (x) { return x.l === r.l; })[0];
          if (fresh) r = fresh;
          var cur = tvPending(key), n = r.o ? r.o.length : 0, k = cur && r.o ? cur.k : r.k, nk = k;
          if (n) nk = r.w ? (k + d + n) % n : Math.max(0, Math.min(n - 1, k + d));
          if (n && nk === k) return; // already at the end
          TVP[key] = { k: nk, room: t0.room, until: Date.now() + (n ? 4000 : 1500) };
          tvSend(t0, { c: 'row', page: page, i: r.i, l: r.l, d: d });
          ctlRender();
        } });
      });
    }
    rows(st.rows, 'main'); rows(st.look, 'look');
    return out;
  }
  // casting: the same choices, applied by restarting the stream where it is
  function castOptions(now) {
    var it = now.it, part = PC.partOf(it), out = [];
    function restart() {
      var pos = nowPos(), rk = it.ratingKey;
      api('/library/metadata/' + rk).then(function (mc) { var full = (mc.Metadata || [])[0]; if (full && NOW === now) castItem(full, pos); });
    }
    var audios = PC.streams(part, 2), subs = PC.streams(part, 3), selA = PC.selected(part, 2) || audios[0], selS = PC.selected(part, 3);
    if (audios.length > 1) out.push({ label: 'Audio', list: audios.map(function (x) { return { id: x.id, l: PC.streamLabel(x), sel: x === selA }; }),
      pick: function (id) { setStream(it, 2, id).then(restart, function (e) { toast('No se pudo: ' + e.message); }); } });
    if (subs.length) out.push({ label: 'Subtítulos', list: [{ id: 0, l: 'Sin subtítulos', sel: !selS }].concat(subsSorted(subs).map(function (x, i, all) { return { id: x.id, l: subLabel(x, all), sel: x === selS }; })),
      pick: function (id) { setStream(it, 3, id).then(restart, function (e) { toast('No se pudo: ' + e.message); }); } });
    out.push({ label: t('menu.maxQuality'), value: qualityCap().label, change: function (d) {
      var n = Math.max(0, Math.min(PC.QUALITIES.length - 1, PREFS.maxQ + d));
      if (n !== PREFS.maxQ) { PREFS.maxQ = n; savePrefs(); restart(); }
    } });
    if (FX.ok) {
      out.push({ label: t('menu.boost'), value: PREFS.boostDialog ? t('menu.on') : t('menu.off'), change: function () { PREFS.boostDialog = !PREFS.boostDialog; savePrefs(); restart(); } });
      out.push({ label: t('menu.loudness'), value: PREFS.normalizeLoudness ? t('menu.on') : t('menu.off'), change: function () { PREFS.normalizeLoudness = !PREFS.normalizeLoudness; savePrefs(); restart(); } });
    }
    return out;
  }

  // ---------- link a new TV: scan its code with the camera, right here ----------
  // Chrome on Android reads QR codes itself (BarcodeDetector); elsewhere the phone's camera app opens the same link
  function scanPair() {
    closePop('sheet');
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices) {
      sheet('Vincular una tele', ['En la tele: Ajustes > Control desde el celular.', 'Escaneá el código con la cámara del celular: abre esta misma página y queda vinculada.']);
      return;
    }
    var box = el('div'); box.id = 'scan';
    var v = document.createElement('video'); v.setAttribute('playsinline', ''); v.muted = true;
    var hint = el('div', 'sc-hint', 'Apuntá al código de la tele (Ajustes > Control desde el celular)');
    var x = iconBtn('close', 'Cerrar', 'pop-x'); x.setAttribute('aria-label', 'Cerrar');
    box.appendChild(x); box.appendChild(v); box.appendChild(hint);
    document.body.appendChild(box);
    var stream = null, timer = null, det = new BarcodeDetector({ formats: ['qr_code'] });
    function stop() { clearInterval(timer); if (stream) stream.getTracks().forEach(function (tr) { tr.stop(); }); box.remove(); }
    x.onclick = stop;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (s) {
      stream = s; v.srcObject = s; v.play();
      timer = setInterval(function () {
        if (v.readyState < 2) return;
        det.detect(v).then(function (codes) {
          var hit = codes.map(function (c) { return c.rawValue || ''; }).filter(function (r) { return r.indexOf('#pair=') >= 0; })[0];
          if (!hit) return;
          stop();
          PAIR_SCANNED = true; location.hash = '#' + hit.split('#')[1]; // takePair() picks it up
        }).catch(function () {});
      }, 300);
    }).catch(function (e) { stop(); toast('No se pudo abrir la cámara: ' + e.message); });
  }

  // ---------- play on the phone ----------
  // The file itself when the browser plays it (MP4 with H.264), otherwise the server's conversion to H.264 over HLS
  // (Chrome on Android plays HLS natively; elsewhere hls.js is loaded for it). Progress is reported to Plex like
  // any player, so "Seguir viendo" and watched marks stay right.
  var HERE = null;
  // "copy": the server only repackages the file as HLS: the video goes as it is (H.264, or HEVC when this phone decodes
  // it) and only the audio becomes AAC stereo, so the quality is the original and the server barely works. The chosen
  // subtitle goes as text over the video (a separate subtitle file of the library) instead of burned in.
  // "copyjs": the same stream through hls.js (Media Source). It goes first where Media Source takes the video: Chrome's
  // own HLS player was seen to play the sound of HEVC in MPEG-TS with no picture (2026-12-06).
  var HEVC_TYPES = ['video/mp4; codecs="hvc1.2.4.L123.B0"', 'video/mp4; codecs="hev1.2.4.L123.B0"'];
  function mseTakes(types) { return !!window.MediaSource && types.some(function (t) { return MediaSource.isTypeSupported(t); }); }
  function hevcHere() {
    var v = document.createElement('video');
    return HEVC_TYPES.some(function (t) { return v.canPlayType(t); }) || mseTakes(HEVC_TYPES);
  }
  // the subtitle can go as text: none chosen, or a separate srt/vtt file the server hands out as it is
  // the text file to show for the chosen subtitle: the chosen one when it is a separate file; for one inside the video
  // file, a separate file of the same language (Bazarr extracts the embedded ones of the wanted languages), the same
  // kind (SDH or not) when there is one
  function textSub(it) {
    var sub = subChosen(it);
    function isText(x) { return !!x.key && /^(srt|vtt|webvtt)$/i.test(x.codec || ''); }
    if (!sub || isText(sub)) return sub;
    var same = subStreams(it).filter(function (x) { return x !== sub && isText(x) && x.languageCode === sub.languageCode; });
    return same.filter(function (x) { return !!x.hearingImpaired === !!sub.hearingImpaired; })[0] || same[0] || null;
  }
  function subAsText(it) { return !subChosen(it) || !!textSub(it); }
  function hereModes(it) {
    var m = (it.Media || [])[0] || {}, v = document.createElement('video'), vc = (m.videoCodec || '').toLowerCase();
    var ok = /^(mp4|m4v|mov)$/.test(m.container || '') && vc === 'h264' && /^(aac|mp3)$/.test(m.audioCodec || '') &&
      v.canPlayType('video/mp4; codecs="avc1.640028"');
    var q = qualityCap();
    // what only a conversion does, besides subtitles: audio enhancements or a quality cap below the file
    var fxOrCap = audioFx(it) || !!(q.kbps && m.bitrate && m.bitrate > q.kbps);
    var copy = !fxOrCap && subAsText(it) && (vc === 'h264' || (/^(hevc|h265)$/.test(vc) && hevcHere()));
    // the file itself, with the subtitle as text, unless the server has to pick another audio track
    if (ok && !fxOrCap && !needsServerAudio(it) && subAsText(it)) return ['direct', 'convert'];
    var native = !!v.canPlayType('application/vnd.apple.mpegurl');
    var mse = mseTakes(vc === 'h264' ? ['video/mp4; codecs="avc1.640028"'] : HEVC_TYPES);
    var copies = mse ? ['copyjs'].concat(native ? ['copy'] : []) : ['copy'];
    if (copy) return copies.concat(['convert'], ok ? ['direct'] : []);
    return ok ? ['convert', 'direct'] : ['convert'];
  }
  // SubRip to WebVTT, for a <track>
  function srtToVtt(txt) {
    return 'WEBVTT\n\n' + txt.replace(/\r/g, '').replace(/^\uFEFF/, '').replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2').replace(/^\d+\n(?=\d\d:)/gm, '');
  }
  // The TV's subtitle look, speed and sleep timer, here too. The look is kept (PREFS, same values as the TV's);
  // speed and the timer last while playing here, across episodes, like on the TV.
  var SUB_SIZES = [{ l: t('subs.size.small'), vm: 3.4 }, { l: t('subs.size.medium'), vm: 4.3 }, { l: t('subs.size.large'), vm: 5.4 }, { l: t('subs.size.huge'), vm: 6.7 }];
  var SUB_COLORS = [{ l: t('subs.color.yellow'), c: '#ffd400' }, { l: t('subs.color.white'), c: '#fff' }, { l: t('subs.color.cyan'), c: '#7fd8ff' }];
  var SUB_EDGES = [t('subs.edge.outline'), t('subs.edge.shadow'), t('subs.edge.box')];
  var SUB_POS = [t('subs.pos.bottom'), t('subs.pos.top')];
  var SPEEDS = [0.75, 1, 1.25, 1.5], SLEEP_OPTS = [0, -1, 15, 30, 60, 90];
  var HERE_PLAY = { speed: 1, sleepAt: 0, sleepEp: false };
  function subPref(k, def) { return PREFS[k] == null ? def : PREFS[k]; }
  function hereCueStyle() {
    var st = $('here-cue');
    if (!st) { st = document.createElement('style'); st.id = 'here-cue'; document.head.appendChild(st); }
    var size = SUB_SIZES[subPref('subSize', 1)] || SUB_SIZES[1], color = (SUB_COLORS[subPref('subColor', 0)] || SUB_COLORS[0]).c, e = subPref('subEdge', 0);
    var edge = e === 2 ? 'background: rgba(0,0,0,.72); text-shadow: none;'
      : e === 1 ? 'background: transparent; text-shadow: 2px 2px 3px #000, 0 0 6px #000;'
      : 'background: transparent; text-shadow: -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 0 5px #000;';
    st.textContent = '#here video::cue { font-family: system-ui, "Segoe UI", Arial, sans-serif; font-weight: 600; font-size: ' + size.vm + 'vmin; color: ' + color + '; ' + edge + ' }';
  }
  hereCueStyle();
  // position and delay go on the cues themselves (their own times are kept to shift from)
  function hereCueLayout(h) {
    var tr = h.subTrack && h.subTrack.track, cues = tr && tr.cues, d = h.subDelay || 0, top = subPref('subPos', 0) === 1;
    if (!cues) return;
    for (var i = 0; i < cues.length; i++) {
      var c = cues[i];
      if (c._s == null) { c._s = c.startTime; c._e = c.endTime; }
      c.startTime = Math.max(0, c._s + d); c.endTime = Math.max(0, c._e + d);
      try { c.line = top ? 0 : 'auto'; } catch (e) {}
    }
  }
  function sleepIdx() {
    var i = HERE_PLAY.sleepEp ? 1 : 0;
    if (HERE_PLAY.sleepAt) { i = 2; while (i < SLEEP_OPTS.length - 1 && (HERE_PLAY.sleepAt - Date.now()) / 60000 > SLEEP_OPTS[i] + 0.5) i++; }
    return i;
  }
  function sleepLabel() {
    return HERE_PLAY.sleepAt ? t('sleep.left', { m: Math.max(1, Math.ceil((HERE_PLAY.sleepAt - Date.now()) / 60000)) }) : HERE_PLAY.sleepEp ? t('sleep.ep') : t('sleep.off');
  }
  function hereSpeed(h) { try { h.v.defaultPlaybackRate = HERE_PLAY.speed; h.v.playbackRate = HERE_PLAY.speed; } catch (e) {} }
  // the rows changed with ◀ ▶ (same as the TV's menu): subtitle look, then playback
  function hereLookRows(h) {
    var out = [];
    function row(label, list, k, pref, wrap, after) {
      out.push({ label: label, value: list[k], change: function (d) {
        var n = wrap ? (k + d + list.length) % list.length : Math.max(0, Math.min(list.length - 1, k + d));
        if (n === k) return;
        PREFS[pref] = n; savePrefs(); after();
      } });
    }
    row(t('look.size'), SUB_SIZES.map(function (x) { return x.l; }), subPref('subSize', 1), 'subSize', false, hereCueStyle);
    row(t('look.color'), SUB_COLORS.map(function (x) { return x.l; }), subPref('subColor', 0), 'subColor', true, hereCueStyle);
    row(t('look.edge'), SUB_EDGES, subPref('subEdge', 0), 'subEdge', true, hereCueStyle);
    row(t('look.pos'), SUB_POS, subPref('subPos', 0), 'subPos', true, function () { hereCueLayout(h); });
    if (h.subTrack) out.push({ label: t('look.delay'), value: t('menu.delayValue', { d: (h.subDelay > 0 ? '+' : '') + (h.subDelay || 0).toFixed(1) }),
      change: function (d) { h.subDelay = Math.round(((h.subDelay || 0) + d * 0.1) * 10) / 10; hereCueLayout(h); } });
    return out;
  }
  function herePlayRows(h, restart) {
    var out = [];
    out.push({ label: t('menu.speed'), value: t('menu.speedValue', { n: HERE_PLAY.speed }), change: function (d) {
      var i = Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(HERE_PLAY.speed) + d));
      HERE_PLAY.speed = SPEEDS[i]; hereSpeed(h);
    } });
    out.push({ label: t('menu.sleep'), value: sleepLabel(), change: function (d) {
      var n = SLEEP_OPTS[(sleepIdx() + d + SLEEP_OPTS.length) % SLEEP_OPTS.length];
      HERE_PLAY.sleepEp = n === -1; HERE_PLAY.sleepAt = n > 0 ? Date.now() + n * 60000 : 0;
    } });
    if (FX.ok) {
      out.push({ label: t('menu.boost'), value: PREFS.boostDialog ? t('menu.on') : t('menu.off'), change: function () { PREFS.boostDialog = !PREFS.boostDialog; savePrefs(); restart(); } });
      out.push({ label: t('menu.loudness'), value: PREFS.normalizeLoudness ? t('menu.on') : t('menu.off'), change: function () { PREFS.normalizeLoudness = !PREFS.normalizeLoudness; savePrefs(); restart(); } });
    }
    return out;
  }
  function hereSubs(h) {
    var sub = textSub(h.it);
    if (!sub) return;
    fetch(url(sub.key)).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(function (txt) {
      if (HERE !== h) return;
      var vtt = /^\s*WEBVTT/.test(txt) ? txt : srtToVtt(txt);
      var tr = document.createElement('track');
      tr.kind = 'subtitles'; tr.label = subLabel(sub, subsSorted(subStreams(h.it))); tr.srclang = sub.languageCode || ''; tr.default = true;
      tr.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      h.v.appendChild(tr);
      tr.addEventListener('load', function () { try { tr.track.mode = 'showing'; } catch (e) {} hereCueLayout(h); });
      h.subTrack = tr;
    }).catch(function (e) { if (HERE === h) toast('No se pudieron cargar los subtítulos: ' + e.message); });
  }
  function needHlsJs() {
    if (document.createElement('video').canPlayType('application/vnd.apple.mpegurl')) return Promise.resolve(null);
    return loadHlsJs();
  }
  function loadHlsJs() {
    if (window.Hls) return Promise.resolve(window.Hls.isSupported() ? window.Hls : null);
    return new Promise(function (res, rej) {
      var sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.7.4/dist/hls.min.js'; // 1.6+ reads HEVC inside MPEG-TS
      sc.onload = function () { res(window.Hls && window.Hls.isSupported() ? window.Hls : null); }; sc.onerror = function () { rej(new Error('no se pudo cargar el reproductor HLS')); };
      document.head.appendChild(sc);
    });
  }
  function playHere(it, offset) {
    var wasOpen = !!HERE;
    dropUpNext();
    closeHere();
    var box = el('div'); box.id = 'here';
    var bar = el('div', 'h-bar'), x = iconBtn('close', 'Cerrar');
    var prev = iconBtn('prev', 'Anterior'), next = iconBtn('next', 'Siguiente'), info = iconBtn('info');
    x.setAttribute('aria-label', 'Cerrar'); prev.setAttribute('aria-label', 'Anterior'); next.setAttribute('aria-label', 'Siguiente');
    info.setAttribute('aria-label', 'Cómo se reproduce');
    prev.disabled = next.disabled = true;
    bar.appendChild(el('div', 'h-title', it.type === 'episode' ? it.grandparentTitle + ' · T' + it.parentIndex + 'E' + it.index + ' · ' + it.title : it.title));
    var opts = iconBtn('gear'); opts.setAttribute('aria-label', 'Ajustes: subtítulos, audio y calidad');
    [prev, next, opts, info, x].forEach(function (b) { bar.appendChild(b); });
    opts.onclick = function () { hereOptions(h); };
    var v = document.createElement('video');
    v.controls = true; v.autoplay = true; v.setAttribute('playsinline', '');
    box.appendChild(bar); box.appendChild(v);
    document.body.appendChild(box);
    var h = HERE = { it: it, v: v, box: box, offset: offset, modes: hereModes(it), diag: [], base: 0, session: null, hls: null, lastReport: 0, nb: null };
    x.onclick = function () { history.back(); };
    prev.onclick = function () { if (h.nb && h.nb.prev) playFull(h.nb.prev, 'here'); };
    next.onclick = function () { if (h.nb && h.nb.next) playFull(h.nb.next, 'here'); };
    info.onclick = function () {
      var chosen = subChosen(it), swapped = chosen && !chosen.key && h.subTrack;
      var md = h.att && h.att.mode, sub = h.subTrack ? ['Subtítulos: ' + h.subTrack.label + (swapped ? ' (el externo en lugar del interno elegido)' : '') + ' · como texto, sin grabar en el video'] : [];
      var tried = h.diag.filter(function (a) { return a.why; }).map(function (a) { return 'Probado antes: ' + a.mode + ' · ' + a.why; });
      sheet('Cómo se reproduce', PC.infoLines(it).then(function (lines) {
        return howLines('este celular', md === 'copy' || md === 'copyjs' ? 'here-copy' : md, h.dec).concat(sub, tried, [''], lines);
      }));
    };
    PC.neighbors(it).then(function (nb) { if (HERE === h) { h.nb = nb; prev.disabled = !nb.prev; next.disabled = !nb.next; } }).catch(function () {});
    // the pause screen, like the TV's: what is playing and what to do next; a tap elsewhere resumes
    v.addEventListener('pause', function () {
      clearTimeout(h.pauseTimer);
      h.pauseTimer = setTimeout(function () { if (HERE === h && v.paused && !v.ended && !v.seeking) herePause(h); }, 300);
    });
    v.addEventListener('play', function () { clearTimeout(h.pauseTimer); hidePause(h); });
    v.addEventListener('playing', function () { if (Math.abs(v.playbackRate - HERE_PLAY.speed) > 0.01) hereSpeed(h); });
    v.addEventListener('timeupdate', function () {
      if (HERE_PLAY.sleepAt && Date.now() >= HERE_PLAY.sleepAt) { HERE_PLAY.sleepAt = 0; v.pause(); toast(t('menu.sleep') + ': ' + t('sleep.off')); }
    });
    v.addEventListener('ended', function () {
      hidePause(h); hereReport('stopped');
      if (HERE_PLAY.sleepEp) { HERE_PLAY.sleepEp = false; return; } // "al terminar este video": no next one
      if (hereDone(h) && h.nb && h.nb.next) upNext(h.nb.next, function () { if (HERE === h) playFull(h.nb.next, 'here'); });
    });
    if (wasOpen) history.replaceState({ here: 1 }, ''); else history.pushState({ here: 1 }, '');
    hereNext();
  }
  // Subtitles, audio track and quality while it plays here. A subtitle that can go as text changes on the spot; any
  // other change starts the stream again from the same point (the server makes it with the new choice).
  function hereOptions(h) {
    var it = h.it, part = PC.partOf(it), pop = popup('sheet', 'Ajustes'), box = pop.box;
    function group(title, items, onPick) {
      box.appendChild(el('div', 'meta', title));
      var list = el('div', 'send-list');
      items.forEach(function (o) {
        var b = el('button', 'send-opt' + (o.on ? ' on' : ''));
        b.appendChild(el('div', 'so-n', (o.on ? '✓ ' : '') + o.label));
        if (o.sub) b.appendChild(el('div', 'so-s', o.sub));
        b.onclick = function () { pop.close(); if (!o.on) onPick(o); };
        list.appendChild(b);
      });
      box.appendChild(list);
    }
    function restart() { if (HERE === h) playHere(it, Math.floor(herePos())); }
    var subs = subsSorted(subStreams(it)), chosen = subChosen(it);
    group('Subtítulos', [{ id: 0, label: 'Sin subtítulos', on: !chosen }].concat(subs.map(function (x) {
      var asText = !!x.key && /^(srt|vtt|webvtt)$/i.test(x.codec || '');
      return { id: x.id, label: subLabel(x, subs), on: x === chosen, sub: asText ? '' : 'Interno: se muestra su externo del mismo idioma si hay, si no va grabado en el video' };
    }), [{ search: true, label: t('subsearch.open') + '…', sub: 'OpenSubtitles, a través de tu servidor' }],
    PC.subFiles(it).length ? [{ del: true, label: t('subsearch.del') }] : []), function (o) {
      if (o.search) return subSearch(it, function (s) { pickSub({ id: s.id }); });
      if (o.del) {
        return subDeletePick(it, function (x) {
          if (x === chosen) pickSub({ id: 0 }); // it was showing: subtitles off
        });
      }
      pickSub(o);
    });
    var look = el('div', 'h-opts'); box.appendChild(look);
    (function drawLook() { drawOptions(look, hereLookRows(h).map(function (o) { var c = o.change; o.change = function (d) { c(d); drawLook(); }; return o; }), t('menu.subLook')); })();
    function pickSub(o) {
      setStream(it, 3, o.id).then(function () {
        if (HERE !== h) return;
        var mode = h.att && h.att.mode, textMode = mode === 'copy' || mode === 'copyjs' || mode === 'direct';
        // shown as text now and the new choice can be text too: only the track changes
        if (textMode && subAsText(it)) {
          if (h.subTrack) { h.subTrack.remove(); h.subTrack = null; }
          hereSubs(h);
          return;
        }
        restart();
      }, function (e) { toast('No se pudo cambiar: ' + e.message); });
    }
    var audios = PC.streams(part, 2), selA = PC.selected(part, 2) || audios[0];
    if (audios.length > 1) group('Audio', audios.map(function (x) { return { id: x.id, label: PC.streamLabel(x), on: x === selA }; }), function (o) {
      setStream(it, 2, o.id).then(restart, function (e) { toast('No se pudo cambiar: ' + e.message); });
    });
    var play = el('div', 'h-opts'); box.appendChild(play);
    (function drawPlay() { drawOptions(play, herePlayRows(h, function () { pop.close(); restart(); }).map(function (o) { var c = o.change; o.change = function (d) { c(d); drawPlay(); }; return o; }), t('menu.playback')); })();
    group('Calidad máxima', PC.QUALITIES.map(function (q, i) { return { i: i, label: q.label, on: i === (PREFS.maxQ || 0) }; }), function (o) {
      PREFS.maxQ = o.i; savePrefs(); restart();
    });
  }
  function epTag(x) { return x.type === 'episode' ? 'T' + x.parentIndex + 'E' + x.index + ' · ' : ''; }
  function herePause(h) {
    hidePause(h);
    var it = h.it, o = el('div', 'h-pause');
    if (it.type === 'episode') o.appendChild(el('div', 'hp-k', it.grandparentTitle));
    o.appendChild(el('div', 'hp-t', it.title));
    o.appendChild(el('div', 'hp-s', [it.type === 'episode' ? 'T' + it.parentIndex + ' · E' + it.index : it.year,
      fmt(herePos()) + ' / ' + fmt(it.duration || 0)].filter(Boolean).join(' · ')));
    if (it.summary) o.appendChild(el('div', 'hp-sum', it.summary));
    var row = el('div', 'actions');
    function btn(label, primary, fn) { var b = el('button', 'btn' + (primary ? ' primary' : ''), label); b.onclick = function (e) { e.stopPropagation(); fn(); }; row.appendChild(b); }
    btn(t('pause.resume'), true, function () { h.v.play(); });
    // a converted stream starts at the resume point: from the top needs a new one
    btn(t('pause.restart'), false, function () { if (h.base) playHere(it, 0); else { h.v.currentTime = 0; h.v.play(); } });
    if (h.nb && h.nb.prev) btn(t('pause.prev'), false, function () { playFull(h.nb.prev, 'here'); });
    if (h.nb && h.nb.next) btn(t('pause.next'), false, function () { playFull(h.nb.next, 'here'); });
    o.appendChild(row);
    if (h.nb && h.nb.next) o.appendChild(el('div', 'hp-next', t('pause.upNext', { title: epTag(h.nb.next) + h.nb.next.title })));
    o.onclick = function () { h.v.play(); };
    h.box.appendChild(o); h.pauseEl = o;
  }
  function hidePause(h) { if (h.pauseEl) { h.pauseEl.remove(); h.pauseEl = null; } }
  function hereNext() {
    var h = HERE;
    if (!h) return;
    // a fallback mid-play carries on from where it got to, not from where it was opened
    if (h.v.currentTime > 1) h.offset = Math.floor(herePos());
    if (h.hls) { h.hls.destroy(); h.hls = null; }
    if (h.session) fire('/video/:/transcode/universal/stop', { session: h.session });
    var mode = h.modes.shift(), v = h.v;
    if (!mode) { var it = h.it, diag = h.diag; history.back(); castError(it, diag, 'No se pudo reproducir en el celular'); return; }
    var att = { mode: mode }; h.diag.push(att); h.att = att;
    h.session = Math.random().toString(36).slice(2);
    v.onerror = function () {
      if (HERE !== h) return;
      var e = v.error || {};
      att.why = ['', 'cancelado', 'error de red', 'no lo pudo decodificar', 'formato no soportado'][e.code || 0] || 'error';
      if (e.message) att.why += ' (' + e.message + ')';
      hereNext();
    };
    if (h.subTrack) { h.subTrack.remove(); h.subTrack = null; }
    if (mode === 'direct') {
      var part = (((h.it.Media || [])[0] || {}).Part || [])[0] || {};
      h.base = 0;
      if (subAsText(h.it)) hereSubs(h);
      v.src = url(part.key);
      v.addEventListener('loadedmetadata', function once() { v.removeEventListener('loadedmetadata', once); if (h.offset) v.currentTime = h.offset / 1000; });
      return;
    }
    // the stream covers the whole file and the browser jumps to the resume point, so its own bar shows the real time
    var copying = mode === 'copy' || mode === 'copyjs';
    var p = transcodeParams(h.it, 0, h.session, copying ? 'here-copy' : 'convert');
    if (copying) {
      hereSubs(h);
      // a stream the phone can't really decode either never starts or plays sound over a black picture: next mode
      clearTimeout(h.watch);
      var check = function (why) { if (HERE === h && h.att === att && (!v.videoWidth || v.currentTime < 0.5)) { att.why = why; hereNext(); } };
      h.watch = setTimeout(function () { check('no arrancó en 25 s'); }, 25000);
      v.addEventListener('playing', function once() {
        v.removeEventListener('playing', once);
        clearTimeout(h.watch);
        h.watch = setTimeout(function () { if (HERE === h && h.att === att && !v.videoWidth) { att.why = 'se oye pero no se ve (el celular no decodifica este video)'; hereNext(); } }, 3000);
      });
    }
    h.base = 0;
    v.addEventListener('loadedmetadata', function once() { v.removeEventListener('loadedmetadata', once); if (h.offset && HERE === h) v.currentTime = h.offset / 1000; });
    h.dec = null;
    fetch(url('/video/:/transcode/universal/decision', p), { headers: { Accept: 'application/json' } }).then(function (r) {
      if (!r.ok) { att.why = 'el servidor no pudo prepararlo (HTTP ' + r.status + ')'; throw new Error(att.why); }
      return r.json();
    }).then(function (dec) {
      h.dec = dec;
      return mode === 'copyjs' ? loadHlsJs() : needHlsJs();
    }).then(function (Hls) {
      if (HERE !== h) return;
      var src = url('/video/:/transcode/universal/start.m3u8', p);
      if (!Hls) { v.src = src; return; }
      h.hls = new Hls();
      h.hls.on(Hls.Events.ERROR, function (ev, d) {
        if (!d.fatal || HERE !== h) return;
        att.why = 'HLS: ' + d.type + ' / ' + d.details; hereNext();
      });
      h.hls.loadSource(src); h.hls.attachMedia(v);
    }).catch(function (e) { if (HERE !== h) return; if (!att.why) att.why = e.message; hereNext(); });
  }
  // the transcoder's HLS may restart its clock at 0 instead of the file's timestamps
  function herePos() {
    var h = HERE, t = h.v.currentTime * 1000;
    if (h.base === null && t > 0) h.base = (h.offset && t < h.offset - 5000) ? h.offset : 0;
    return t + (h.base || 0);
  }
  // the end of the stream counts as finished only near the end of the file (a stream that dies early does not)
  function hereDone(h) { return h.v.ended && herePos() > (h.it.duration || 0) * 0.9; }
  function hereReport(state) {
    var h = HERE;
    if (!h) return;
    h.lastReport = Date.now();
    var d = h.it.duration || 0;
    fire('/:/timeline', { ratingKey: h.it.ratingKey, key: '/library/metadata/' + h.it.ratingKey, state: state,
      time: Math.floor(hereDone(h) ? d : herePos()), duration: d, 'X-Plex-Session-Identifier': h.session });
  }
  setInterval(function () {
    if (HERE && HERE.v.currentTime > 0 && Date.now() - HERE.lastReport > 10000) hereReport(HERE.v.paused ? 'paused' : 'playing');
  }, 2000);
  function closeHere() {
    var h = HERE;
    if (!h) return;
    if (h.v.currentTime > 0) hereReport('stopped');
    HERE = null;
    if (h.hls) h.hls.destroy();
    h.v.pause(); h.v.removeAttribute('src'); h.v.load();
    if (h.session) fire('/video/:/transcode/universal/stop', { session: h.session });
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    h.box.remove();
  }
  // Android's back button closes the player
  window.addEventListener('popstate', function () { if (HERE) closeHere(); });
  window.addEventListener('pagehide', function () { if (HERE && HERE.v.currentTime > 0) hereReport('paused'); });

  // ---------- control a TV running Plex Sleek ----------
  // Pairing: on the TV, Ajustes -> Control desde el celular shows a QR code that opens this page with
  // #pair=<room>.<key>.<name>. Both sides talk through a relay (Cloudflare Worker) with every message encrypted with
  // that key (AES-GCM): the relay can't read them, and no Plex token travels. The TV plays from its own server.
  var RELAY = CFG.relay || 'wss://plex-sleek-relay.plexsleek.workers.dev';
  var TVS = [], PAIR_SCANNED = false;
  try { TVS = JSON.parse(localStorage.getItem('ps.tvs') || '[]'); } catch (e) { TVS = []; }
  var TVC = null; // the TV whose playback the bottom bar shows
  // the TV picked as destination (cast button with nothing open): "Ver" sends there until "Este celular" is picked
  var TARGET_ROOM = sessionStorage.getItem('ps.target') || '';
  function tvTarget() { var t = TVS.filter(function (x) { return x.room === TARGET_ROOM; })[0]; return t && !t.gone ? t : null; }
  // a TV let go with "Desconectar" keeps playing, but this phone stops showing and controlling it until it's picked again
  var DETACHED = sessionStorage.getItem('ps.detached') || '';
  function setDetached(room) {
    DETACHED = room || '';
    if (DETACHED) sessionStorage.setItem('ps.detached', DETACHED); else sessionStorage.removeItem('ps.detached');
  }
  function setTarget(t) {
    if (t) setDetached('');
    TARGET_ROOM = t ? t.room : '';
    if (t) sessionStorage.setItem('ps.target', t.room); else sessionStorage.removeItem('ps.target');
    remoteLog('destino', t ? t.name + ' ' + t.room.slice(0, 6) : 'este celular');
  }
  function sendToTv(t, it, off, restart) {
    if (!t.online) { toast('Abrí Plex Sleek en la tele ' + t.name + ' y probá de nuevo.'); return false; }
    if (!tvSend(t, { c: 'play', rk: it.ratingKey, srv: SRV.id, off: off, restart: !!restart })) { toast('No hay conexión con ' + t.name + ' ahora'); return false; }
    TVC = t; t.sentAt = Date.now(); setTarget(t); toast('Abriendo en ' + t.name + '…');
    return true;
  }
  function saveTvs() {
    localStorage.setItem('ps.tvs', JSON.stringify(TVS.map(function (t) { return { room: t.room, key: t.key, name: t.name, model: t.model || '' }; })));
  }
  function takePair() {
    var m = /^#pair=([0-9a-f]{32})\.([A-Za-z0-9_-]{22})\.?(.*)$/.exec(location.hash);
    if (!m) return false;
    history.replaceState(null, '', location.pathname);
    var name = '';
    try { name = decodeURIComponent(m[3]); } catch (e) { name = ''; }
    name = (name || 'Tele').slice(0, 40);
    var same = TVS.filter(function (t) { return t.room === m[1]; })[0];
    if (same) { toast('Esa tele ya estaba vinculada.'); return true; }
    var scanned = PAIR_SCANNED; PAIR_SCANNED = false;
    if (!scanned && !confirm('¿Vincular la tele "' + name + '" a este celular?' +
      '')) return true;
    addTv(m[1], m[2], name);
    return true;
  }
  function addTv(room, key, name) {
    // only the same room is the same TV: two TVs can share a name ("LG")
    TVS.filter(function (t) { return t.room === room; }).forEach(tvForget);
    var tv = { room: room, key: key, name: name };
    TVS.push(tv); saveTvs(); tvConnect(tv);
    toast('Listo: ya podés manejar la tele ' + name + ' desde acá.');
    return tv;
  }
  function tvForget(t) {
    t.gone = true; clearTimeout(t.timer);
    if (t.ws) { var ws = t.ws; t.ws = null; try { ws.close(); } catch (e) {} }
    TVS = TVS.filter(function (x) { return x !== t; }); saveTvs();
    if (TARGET_ROOM === t.room && !TVS.some(function (x) { return x.room === t.room; })) setTarget(null);
    if (DETACHED === t.room) setDetached('');
    if (TVC === t) { TVC = null; tvBar(); }
  }
  function tvKey(t) {
    if (!t.k) t.k = crypto.subtle.importKey('raw', unb64u(t.key), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    return t.k;
  }
  function tvConnect(t) {
    if (t.ws || t.gone || document.hidden || RELAY.indexOf('RELAY_SUBDOMAIN') >= 0 || !window.crypto || !crypto.subtle) return;
    clearTimeout(t.timer);
    var ws;
    try { ws = new WebSocket(RELAY + '/ws?room=' + t.room + '&role=phone'); } catch (e) { return; }
    t.ws = ws;
    ws.onopen = function () {
      t.retry = 0; t.pongAt = Date.now(); remoteLog('room', t.name + ' ' + t.room.slice(0, 6) + ': sala abierta'); tvSend(t, { c: 'hello' });
      // heartbeat: the relay answers "ping" by itself; no answer in a while means the socket died quietly (wifi change,
      // phone asleep): close it so it reconnects
      clearInterval(t.beat);
      var pingAt = 0, missed = 0; t.pongAt = 0;
      t.beat = setInterval(function () {
        if (t.ws !== ws || ws.readyState !== 1) { clearInterval(t.beat); return; }
        // closed only after a first pong and two unanswered pings in a row (a paused page or an old relay never kills it)
        if (pingAt) missed = (t.pongAt || 0) >= pingAt ? 0 : missed + 1;
        pingAt = Date.now();
        if (t.pongAt && missed >= 2) { remoteLog('room', t.name + ' ' + t.room.slice(0, 6) + ': sin respuesta del relay, reconectando'); clearInterval(t.beat); try { ws.close(); } catch (e) {} if (t.ws === ws) ws.onclose({ code: 4000 }); return; }
        try { ws.send('ping'); } catch (e) {}
      }, 25000);
    };
    ws.onclose = function (e) {
      remoteLog('room', t.name + ' ' + t.room.slice(0, 6) + ': sala cerrada (' + (e && e.code) + ')');
      if (t.ws !== ws) return;
      t.ws = null; t.online = false; tvChanged(t);
      t.timer = setTimeout(function () { tvConnect(t); }, Math.min(30000, 1000 * Math.pow(2, t.retry = (t.retry || 0) + 1)));
    };
    ws.onmessage = function (ev) {
      if (ev.data === 'pong') { t.pongAt = Date.now(); return; }
      var env;
      try { env = JSON.parse(ev.data); } catch (e) { return; }
      if (env.p) { t.online = env.p.tv > 0; remoteLog('room', t.name + ' ' + t.room.slice(0, 6) + ': tele ' + (t.online ? 'presente' : 'ausente')); tvChanged(t); return; }
      if (!env.iv || !env.d) return;
      tvKey(t).then(function (k) {
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(env.iv) }, k, unb64u(env.d));
      }).then(function (plain) {
        var st = JSON.parse(new TextDecoder().decode(plain));
        if (st && st.tv !== undefined) {
          if (st.a && t.stoppedRk && String(st.rk) === t.stoppedRk && Date.now() - (t.stoppedAt || 0) < 4000) return;
          if (!t.stAt) remoteLog('room', t.name + ' ' + t.room.slice(0, 6) + ': primer estado de la tele');
          t.st = st; t.stAt = Date.now();
          if (st.now) t.skew = st.now - Date.now();
          if (st.model && t.model !== st.model) { t.model = String(st.model).slice(0, 60); saveTvs(); }
          tvChanged(t);
        }
      }).catch(function () { remoteLog('room', t.name + ' ' + t.room.slice(0, 6) + ': no se pudo descifrar un mensaje (clave vieja?)'); }); // an old code or a damaged frame
    };
  }
  function tvSend(t, obj) {
    var ws = t.ws;
    if (!ws || ws.readyState !== 1) return false;
    var iv = crypto.getRandomValues(new Uint8Array(12));
    obj.ts = Date.now() + (t.skew || 0); // the TV takes each command once and only while fresh (in its own clock)
    tvKey(t).then(function (k) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(JSON.stringify(obj)));
    }).then(function (c) {
      if (ws.readyState === 1) ws.send(JSON.stringify({ iv: b64u(iv), d: b64u(new Uint8Array(c)) }));
    }).catch(function () {});
    return true;
  }
  function tvCmd(m) { if (TVC) tvSend(TVC, m); }
  function tvPlaying(t) { return t && t.online && t.st && t.st.a; }
  // the Chromecast keeps the bar while it is playing something from here
  function tvMode() { return !NOW && tvPlaying(TVC); }
  function tvChanged(t) {
    if (DETACHED && t && t.room === DETACHED && t.online && t.st && !t.st.a) setDetached('');
    var dest = tvTarget();
    // just sent something to the destination: keep the bar on it while it starts (another TV may be playing)
    if (dest && dest.sentAt && Date.now() - dest.sentAt < 15000 && dest.online) { TVC = dest; tvBar(); return; }
    if (dest && tvPlaying(dest)) { TVC = dest; tvBar(); return; }
    if (TVC && TVC.room === DETACHED) TVC = null;
    if (!tvPlaying(TVC)) TVC = TVS.filter(function (x) { return tvPlaying(x) && x.room !== DETACHED; })[0] || (TVC && TVC.online ? TVC : null);
    tvBar();
  }
  function tvPos(st, at) { return Math.min(st.dur || Infinity, (st.pos || 0) + (st.paused || st.ended ? 0 : (Date.now() - at) * (st.speed || 1))); }
  function tvBar() {
    var r = $('remote');
    if (NOW) return;
    if (!tvMode()) { if (r.classList.contains('tv')) { r.classList.remove('tv'); r.classList.add('hidden'); } return; }
    var st = TVC.st, d = st.dur || 0, pos = tvPos(st, TVC.stAt);
    r.classList.add('tv'); r.classList.remove('hidden');
    $('r-title').textContent = st.title || '';
    $('r-sub').textContent = st.sub || '';
    $('r-play').innerHTML = icon(st.paused ? 'play' : 'pause');
    $('r-play').setAttribute('aria-label', st.paused ? 'Reproducir' : 'Pausa');
    $('r-prev').disabled = !st.prev; $('r-next').disabled = !st.next;
    if (!seeking && d) $('r-seek').value = Math.round(pos / d * 1000);
    if (!seeking) $('r-time').textContent = (d ? fmt(pos) + ' / ' + fmt(d) + ' · ' : '') + 'en ' + TVC.name;
  }
  setInterval(function () { if (tvMode() && !document.hidden) tvBar(); }, 1000);
  // a phone in the pocket doesn't keep the TV sending its state: close while hidden, reconnect when back
  document.addEventListener('visibilitychange', function () {
    TVS.forEach(function (t) {
      if (document.hidden) { clearTimeout(t.timer); if (t.ws) { var ws = t.ws; t.ws = null; t.online = false; try { ws.close(); } catch (e) {} } }
      else tvConnect(t);
    });
  });

  // ---------- new TVs at home: linked with one tap, no QR (see link.js) ----------
  // While the page is open it waits in the relay lobby of the house (same Plex server and same public IP); a TV with
  // Plex Sleek open that this phone doesn't have shows up as a notice.
  var LOB = { ws: null, srv: '', me: '', shown: null, log: [], key: '' };
  // what the lobby did, for Cuenta > Diagnóstico
  function lobLog(m) {
    var d = new Date(), hh = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2);
    if (LOB.log.length && LOB.log[LOB.log.length - 1].m === m) { LOB.log[LOB.log.length - 1].n++; LOB.log[LOB.log.length - 1].t = hh; return; }
    LOB.log.push({ t: hh, m: m, n: 1 }); if (LOB.log.length > 30) LOB.log.shift();
    remoteLog('lobby', m);
  }
  // events kept by the relay (D1, 30 days) to look at linking problems later; each different message once per page load
  var LOGGED = {};
  function remoteLog(ev, d) {
    if (RELAY.indexOf('RELAY_SUBDOMAIN') >= 0) return;
    var key = ev + '|' + d; if (LOGGED[key]) return; LOGGED[key] = 1;
    try {
      fetch(RELAY.replace(/^ws/, 'http') + '/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ src: 'web', ev: ev, d: String(d).slice(0, 400) + ' · srv ' + (SRV ? String(SRV.id || '').slice(0, 8) : '-') + ' · teles ' + TVS.length, k: LOB.key || undefined }) }).catch(function () {});
    } catch (e) {}
  }
  // "Ahora no" on a notice: that TV isn't offered again for a week
  function lobbyIgnoreList() {
    var l; try { l = JSON.parse(localStorage.getItem('ps.tvIgnore') || '[]'); } catch (e) { l = []; }
    return l.filter(function (x) { return x && x.k && x.until > Date.now(); });
  }
  function lobbyIgnored() { return lobbyIgnoreList().map(function (x) { return x.k; }); }
  function lobbyIgnore(k) {
    var l = lobbyIgnoreList(); l.push({ k: k, until: Date.now() + 7 * 864e5 });
    localStorage.setItem('ps.tvIgnore', JSON.stringify(l.slice(-20)));
  }
  // a notice whose TV stopped announcing itself (closed, signed in another way) goes away
  setInterval(function () {
    var b = $('newtv');
    if (b && Date.now() - (b._seen || 0) > 75000) b.remove();
    if (LOB.ws && LOB.ws.readyState === 1) LOB.ws.send(JSON.stringify({ t: 'hi' }));
    if (SIGNIN.ws && SIGNIN.ws.readyState === 1) SIGNIN.ws.send(JSON.stringify({ t: 'hi' }));
  }, 30000);
  function noticeFor(key) { var b = $('newtv'); return b && b._key === key ? b : null; }
  function lobbyTick() {
    if (!window.Link || !Link.ok || RELAY.indexOf('RELAY_SUBDOMAIN') >= 0) { lobLog('sin cripto en el navegador o sin relay: no busca teles'); return; }
    var want = SRV && !document.hidden ? SRV.id : '';
    if (!SRV) lobLog('sin servidor elegido: no busca teles');
    if (LOB.ws && LOB.srv !== want) lobbyClose();
    if (LOB.ws || !want) return;
    var ws = LOB.ws = { readyState: 0 };
    LOB.srv = want; LOB.me = Link.id();
    Link.serverKey(want).then(function (k) {
      if (LOB.ws !== ws) return;
      LOB.key = k;
      var real = LOB.ws = new WebSocket(RELAY + '/lobby?k=' + k);
      real.onopen = function () { lobLog('lobby abierto, preguntando por teles'); real.send(JSON.stringify({ t: 'hi' })); proxyCheck(k); };
      real.onclose = function (e) { lobLog('lobby cerrado (' + (e && e.code) + ')'); if (LOB.ws === real) LOB.ws = null; };
      real.onerror = function () {};
      real.onmessage = function (ev) { var m; try { m = JSON.parse(ev.data); } catch (e) { return; } lobbyOn(m); };
    }).catch(function (e) { lobLog('no se pudo armar la clave del lobby: ' + (e && e.message)); if (LOB.ws === ws) LOB.ws = null; });
  }
  // iCloud Private Relay (iPhone) sends Safari out through another network, so this phone never meets the TVs of the
  // house in the lobby. The relay says when the phone comes from one of those networks; if no TV showed up after a
  // while, a notice explains it (once a week at most).
  var PROXY_TIP = { checked: false };
  function proxyCheck(k) {
    if (PROXY_TIP.checked) return;
    PROXY_TIP.checked = true;
    var until = +(localStorage.getItem('ps.proxyTip') || 0);
    if (until > Date.now()) return;
    setTimeout(function () {
      fetch(RELAY.replace(/^ws/, 'http') + '/lobby-info?k=' + k, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.proxy || (j.peers || 0) > 1 || $('newtv') || TVS.length || $('sheet') || NOW || HERE) return;
        lobLog('el relay ve este celular por un proxy (Private Relay?) y está solo en el lobby');
        proxyNotice();
      }).catch(function () {});
    }, 20000);
  }
  function proxyNotice() {
    localStorage.setItem('ps.proxyTip', String(Date.now() + 7 * 864e5));
    var pop = popup('sheet', 'No encuentro las teles de tu casa'), box = pop.box;
    var ios = /iPhone|iPad/.test(navigator.userAgent);
    [ios ? 'Tu iPhone usa iCloud Private Relay: Safari sale a internet por otra red y por eso no ve las teles de la casa.'
         : 'Este celular sale a internet por un proxy o VPN, y por eso no ve las teles de la casa.',
     ios ? 'Para el vínculo automático: Ajustes > Wi-Fi > la (i) de tu red > desactivá "iCloud Private Relay" y recargá esta página.'
         : 'Para el vínculo automático: desactivá el proxy o la VPN en el wifi de casa y recargá esta página.',
     'O vinculá con el código: en la tele, Ajustes > Control desde el celular, y escanealo con la cámara.'
    ].forEach(function (l) { box.appendChild(el('div', 'sh-line', l)); });
    var ok = el('button', 'btn primary', 'Entendido');
    ok.onclick = function () { localStorage.setItem('ps.proxyTip', String(Date.now() + 7 * 864e5)); pop.close(); };
    box.appendChild(ok);
  }
  function lobbyClose() { var ws = LOB.ws; LOB.ws = null; if (ws && ws.close) try { ws.close(); } catch (e) {} }
  function lobbySend(m) { if (LOB.ws && LOB.ws.readyState === 1) LOB.ws.send(JSON.stringify(m)); }
  function lobbyOn(m) {
    if (m.t === 'tv' && m.id && m.pub && m.tag) {
      var who = 'tele "' + String(m.name || '?').slice(0, 30) + '" ' + m.tag.slice(0, 6);
      var shown = noticeFor(m.tag);
      if (shown) { shown._tv = m; shown._seen = Date.now(); lobLog(who + ': aviso ya en pantalla'); return; } // the same TV again: keep the notice current
      if (lobbyIgnored().indexOf(m.tag) >= 0) { lobLog(who + ': descartada con la X'); return; }
      Promise.all(TVS.map(function (t) { return t.tag || Link.roomTag(t.room).then(function (g) { t.tag = g; return g; }); })).then(function (tags) {
        var known = TVS[tags.indexOf(m.tag)];
        // one this phone has: keep its name in step with the TV's
        if (known) {
          lobLog(who + ': ya vinculada en este celular (' + known.name + ')');
          var nm = String(m.name || '').slice(0, 40), md = String(m.model || '').slice(0, 60);
          if ((nm && known.name !== nm) || (md && known.model !== md)) { known.name = nm || known.name; known.model = md || known.model; saveTvs(); }
          return;
        }
        if ($('newtv') && !noticeFor(m.tag)) lobLog(who + ': nueva, pero hay otro aviso abierto');
        else lobLog(who + ': nueva, mostrando aviso');
        newTvNotice(m);
      }).catch(function (e) { lobLog(who + ': error al comparar con las teles guardadas: ' + (e && e.message)); });
    } else if (m.t === 'tv') { lobLog('anuncio de tele incompleto');
    } else if (m.t === 'pair' && m.to === LOB.me && LOB.claim) {
      var c = LOB.claim; LOB.claim = null; clearTimeout(c.timer);
      Link.derive(c.kp, c.tv.pub).then(function (keys) { return Link.open(keys, m.iv, m.d); }).then(function (p) {
        if (!p || !/^[0-9a-f]{32}$/.test(p.room) || !/^[A-Za-z0-9_-]{22}$/.test(p.key)) throw new Error('respuesta rara');
        var tv = addTv(p.room, p.key, String(p.name || c.tv.name || 'Tele').slice(0, 40));
        tv.model = String(c.tv.model || '').slice(0, 60); tv.tag = c.tv.tag; saveTvs();
        var b = noticeFor(c.tv.tag); if (b) b.remove();
        lobLog('vinculada "' + tv.name + '"');
      }).catch(function (e) { lobLog('falló el vínculo: ' + e.message); toast('No se pudo vincular: ' + e.message); });
    }
  }
  // a notice at the bottom: what the TV is, what it is offering, one button; the X hides it for a week.
  // key: which TV it is (its room tag, or "signin:" name and model); act gets the TV as last announced
  function tvNotice(tv, key, sub, label, act) {
    if ($('newtv')) return;
    var box = el('div'); box.id = 'newtv';
    box._key = key; box._tv = tv; box._seen = Date.now();
    var txt = el('div', 'nt-t');
    txt.appendChild(el('b', null, String(tv.name || 'Tele').slice(0, 40)));
    if (tv.model) txt.appendChild(el('span', 'nt-m', String(tv.model).slice(0, 60)));
    txt.appendChild(el('span', null, sub));
    var go = el('button', 'btn primary', label), x = iconBtn('close', 'Cerrar', 'pop-x');
    x.setAttribute('aria-label', 'Ahora no');
    box.appendChild(x); box.appendChild(txt); box.appendChild(go);
    document.body.appendChild(box);
    x.onclick = function () { lobbyIgnore(key); lobLog('aviso descartado con la X: ' + key.slice(0, 12)); box.remove(); };
    function busy(on) { go.disabled = on; go.textContent = on ? 'Un momento…' : label; }
    go.onclick = function () { busy(true); act(busy, box._tv); };
  }
  function lobbyClaim(tv, busy) {
    Link.keypair().then(function (kp) {
      return Link.pub(kp).then(function (pub) {
        LOB.claim = { kp: kp, tv: tv, timer: setTimeout(function () {
          if (!LOB.claim || LOB.claim.tv !== tv) return;
          LOB.claim = null; if (busy) busy(false);
          lobLog('la tele no respondió al pedido de vínculo');
          toast('La tele no respondió: fijate que Plex Sleek siga abierto.');
        }, 10000) };
        lobLog('pidiendo vínculo a "' + String(tv.name || '?').slice(0, 30) + '"');
        lobbySend({ t: 'claim', to: tv.id, from: LOB.me, pub: pub });
      });
    }).catch(function (e) { if (busy) busy(false); toast('No se pudo vincular: ' + e.message); });
  }
  function newTvNotice(tv) {
    // the TV this phone just signed in (same name and model): link it right away, no second question
    var at = +(sessionStorage.getItem('ps.signedInAt') || 0), which = sessionStorage.getItem('ps.signedInTv');
    if (at && Date.now() - at < 600000 && which === (tv.name || '') + '|' + (tv.model || '')) {
      sessionStorage.removeItem('ps.signedInAt'); sessionStorage.removeItem('ps.signedInTv');
      return lobbyClaim(tv, null);
    }
    tvNotice(tv, tv.tag, 'Tele nueva en tu casa con Plex Sleek', 'Vincular', function (busy, now) { lobbyClaim(now, busy); });
  }
  // a TV of the house still at the Plex sign-in (same public IP). You type the code the TV shows: its answer (a sign-in
  // request of its own) comes under a key made of that code, so only the TV on your screen can answer. Then this phone
  // opens Plex's page for that request (app.plex.tv/auth), you approve it, and Plex brings you back here.
  function signinNotice(tv) {
    tvNotice(tv, signinKey(tv), 'Tele sin sesión de Plex', 'Iniciar sesión', function (busy, now) {
      busy(false);
      var b = $('newtv'); if (b) b.remove();
      signinAsk(now);
    });
  }
  function signinKey(tv) { return 'signin:' + (tv.name || '') + '|' + (tv.model || ''); }
  function signinAsk(tv) {
    var pop = popup('sheet', 'Iniciar sesión en ' + (tv.name || 'la tele')), box = pop.box;
    box.appendChild(el('div', 'sh-line', 'Escribí el código que aparece en la tele, debajo de "plex.tv/link".'));
    var inp = el('input', 'code-in'); inp.maxLength = 8; inp.autocomplete = 'off'; inp.setAttribute('autocapitalize', 'characters');
    inp.placeholder = 'ABCD';
    var go = el('button', 'btn primary', 'Continuar');
    box.appendChild(inp); box.appendChild(go);
    setTimeout(function () { inp.focus(); }, 50);
    inp.onkeydown = function (e) { if (e.key === 'Enter') go.onclick(); };
    go.onclick = function () {
      var code = inp.value.replace(/\s+/g, '').toUpperCase();
      if (code.length < 4) { toast('Falta el código de la tele.'); return; }
      if (!SIGNIN.ws || SIGNIN.ws.readyState !== 1) { toast('Sin conexión, probá de nuevo.'); return; }
      go.disabled = true; go.textContent = 'Un momento…';
      var me = Link.id();
      function fail(msg) { SIGNIN.wait = null; go.disabled = false; go.textContent = 'Continuar'; toast(msg); }
      Link.keypair().then(function (kp) {
        return Link.pub(kp).then(function (pub) {
          SIGNIN.wait = { me: me, timer: setTimeout(function () {
            if (SIGNIN.wait && SIGNIN.wait.me === me) fail('La tele no respondió: fijate que siga en la pantalla de entrar a Plex.');
          }, 10000) };
          SIGNIN.wait.got = function (m) {
            Link.derive(kp, m.pub, code).then(function (keys) { return Link.open(keys, m.iv, m.d); }).then(function (r) {
              if (!r || !r.code || !r.cid) throw new Error('x');
              sessionStorage.setItem('ps.signedInAt', String(Date.now()));
              sessionStorage.setItem('ps.signedInTv', (tv.name || '') + '|' + (tv.model || ''));
              pop.close();
              location.href = 'https://app.plex.tv/auth#?' + qs({ clientID: r.cid, code: r.code, forwardUrl: location.href.split('#')[0],
                'context[device][product]': 'Plex Sleek', 'context[device][device]': tv.name || 'TV' });
            }).catch(function () { fail('Ese código no coincide con el de la tele.'); });
          };
          SIGNIN.ws.send(JSON.stringify({ t: 'want', to: tv.id, from: me, pub: pub, srv: SRV ? SRV.id : '' }));
        });
      }).catch(function (e) { fail('No se pudo: ' + e.message); });
    };
  }
  // the sign-in lobby: only while the page is visible and signed in
  var SIGNIN = { ws: null };
  function signinTick() {
    var want = USER_TOKEN && !document.hidden && RELAY.indexOf('RELAY_SUBDOMAIN') < 0;
    if (!want) { if (SIGNIN.ws) { try { SIGNIN.ws.close(); } catch (e) {} SIGNIN.ws = null; } return; }
    if (SIGNIN.ws) return;
    var ws = SIGNIN.ws = new WebSocket(RELAY + '/lobby?ip=1');
    ws.onopen = function () { ws.send(JSON.stringify({ t: 'hi' })); };
    ws.onclose = function () { if (SIGNIN.ws === ws) SIGNIN.ws = null; };
    ws.onerror = function () {};
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      // just back from signing a TV in: it still shows its sign-in for a few seconds, don't offer it again
      var at = +(sessionStorage.getItem('ps.signedInAt') || 0), fresh = at && Date.now() - at < 120000;
      var sk = m.t === 'signin' && m.id ? signinKey(m) : '', open = sk && noticeFor(sk);
      if (open) { open._tv = m; open._seen = Date.now(); }
      else if (sk && !fresh && lobbyIgnored().indexOf(sk) < 0) signinNotice(m);
      else if (m.t === 'auth' && SIGNIN.wait && m.to === SIGNIN.wait.me && m.pub && m.iv && m.d) { var w = SIGNIN.wait; clearTimeout(w.timer); w.got(m); }
    };
  }
  setInterval(signinTick, 5000);
  document.addEventListener('visibilitychange', signinTick);
  setInterval(lobbyTick, 5000);
  document.addEventListener('visibilitychange', lobbyTick);

  // Enviar a...: the TVs paired with this phone (whether their Plex Sleek app is open right now) and Chromecast, which
  // opens Chrome's own device list (a web page can't list Cast devices itself)
  // The cast button (header): on an item, where to play it; elsewhere, the TVs and the Chromecast themselves
  $('cast-btn').onclick = function () { sendPicker(CUR_ITEM); };
  setInterval(function () {
    var cs = CAST.ctx && CAST.ctx.getCurrentSession();
    var dt = tvTarget();
    $('cast-btn').classList.toggle('on', !!(NOW || cs || tvMode() || (dt && dt.online)));
    refreshActs();
  }, 1500);
  function sendPicker(it) {
    var pop = popup('sheet', it ? 'Ver en…' : 'Teles y Chromecast'), box = pop.box;
    var fromStart = null;
    if (it && it.viewOffset) {
      var lab = el('label', 'subs'); fromStart = el('input'); fromStart.type = 'checkbox';
      lab.appendChild(fromStart); lab.appendChild(el('span', null, 'Desde el principio (si no, sigue desde ' + fmt(it.viewOffset) + ')'));
      box.appendChild(lab);
    }
    function offset() { return fromStart && fromStart.checked ? 0 : PC.resumeAt(it); }
    var close = pop.close;
    var list = el('div', 'send-list');
    function option(name, state, ok, fn) {
      var b = el('button', 'send-opt' + (ok ? '' : ' off'));
      b.appendChild(el('div', 'so-n', name)); b.appendChild(el('div', 'so-s', state));
      b.onclick = function () { fn(); };
      list.appendChild(b);
      return b;
    }
    // the TV this phone is "connected" to: the chosen destination if there is one (even if another TV of the house is
    // playing something else), otherwise the one the bar shows
    var dest = tvTarget(), onTvNow = dest ? (tvPlaying(dest) ? dest : null) : (tvMode() ? TVC : null);
    if (dest || onTvNow) option('Este celular', onTvNow ? 'Seguir acá lo que se ve en ' + onTvNow.name : 'Ver acá en vez de en ' + dest.name, true, function () {
      close();
      // playing on a TV: go on here from the same point, and only then stop it there
      if (onTvNow && onTvNow.st && onTvNow.st.rk) {
        var tv = onTvNow, rk = tv.st.rk, pos = tvPos(tv.st, tv.stAt);
        if (tv.st.srv && SRV && tv.st.srv !== SRV.id) { toast(tv.name + ' reproduce algo de otro servidor: no se puede seguir acá.'); return; }
        remoteLog('enviar', 'pasar de ' + tv.name + ' a este celular');
        api('/library/metadata/' + rk).then(function (mc) {
          var full = (mc.Metadata || [])[0];
          if (!full) throw new Error('no encontrado');
          if (!tvSend(tv, { c: 'stop' })) throw new Error('se cortó la conexión con ' + tv.name);
          setTarget(null);
          tv.st.a = 0; tv.stoppedRk = String(rk); tv.stoppedAt = Date.now(); tvChanged(tv);
          playHere(full, pos);
        }).catch(function (e) { toast('No se pudo seguir acá: ' + e.message); });
        return;
      }
      setTarget(null);
      toast('Listo: se ve en este celular.'); if (CUR_ITEM) render();
    });
    if (dest || onTvNow) option('Desconectar', onTvNow ? onTvNow.name + ' sigue reproduciendo; este celular deja de manejarla' : 'Dejar de mandar a ' + dest.name, true, function () {
      var t = onTvNow || dest;
      setTarget(null); close();
      if (onTvNow) setDetached(t.room);
      remoteLog('destino', 'desconectado de ' + t.name + ' ' + t.room.slice(0, 6) + (onTvNow ? ' (sigue reproduciendo)' : ''));
      tvChanged(t);
      toast(onTvNow ? 'Desconectado: ' + t.name + ' sigue reproduciendo.' : 'Desconectado de ' + t.name + '.');
      if (CUR_ITEM) render();
    });
    TVS.forEach(function (t) {
      option(t.name + (dest === t ? ' ✓' : ''), (t.model ? t.model + '\n' : '') + (t.online ? (tvPlaying(t) ? 'Plex Sleek abierto · reproduciendo ' + (t.st.title || '') : 'Plex Sleek abierto') : 'App cerrada: abrila en la tele'),
        t.online, function () {
          remoteLog('enviar', t.name + ' ' + t.room.slice(0, 6) + ' · online ' + !!t.online + ' · ws ' + (t.ws ? t.ws.readyState : 'no') + ' · estado ' + (t.stAt ? Math.round((Date.now() - t.stAt) / 1000) + 's' : 'nunca') + ' · ' + (it ? 'con item' : 'sin item'));
          if (!t.online) { toast('Abrí Plex Sleek en la tele ' + t.name + ' y probá de nuevo.'); return; }
          if (it && t.room === DETACHED && tvPlaying(t)) {
            setTarget(t); TVC = t; close(); tvChanged(t); openCtl('tv');
            toast('Volviste a manejar ' + t.name + ' sin cambiar lo que está viendo. Para mandar esto, tocá Ver en ' + t.name + '.');
            return;
          }
          if (!it) {
            setTarget(t); close();
            if (tvPlaying(t)) { TVC = t; openCtl('tv'); }
            else toast('Conectado a ' + t.name + ': lo que elijas se va a ver ahí.');
            return;
          }
          if (sendToTv(t, it, offset(), fromStart && fromStart.checked)) close();
        });
    });
    var cs = CAST.ctx && CAST.ctx.getCurrentSession(), dev = cs && cs.getCastDevice && cs.getCastDevice();
    // in the app: every Chromecast it found, by name (no Chrome device list there)
    if (NCAST && !dev) {
      if (!NCAST.routes.length) option('Chromecast', 'Buscando en tu red…', false, function () {});
      NCAST.routes.forEach(function (r) {
        option(r.name, 'Chromecast' + (r.desc && r.desc !== r.name && !/^(google )?chromecast$/i.test(r.desc) ? ' · ' + r.desc : ''), true, function () {
          close();
          NCAST.want = r.id;
          if (it) return castItem(it, offset());
          CAST.ctx.requestSession().then(function () { toast('Conectado a ' + r.name + ': elegí qué ver y mandalo con "Ver en".'); }, function (e) {
            if (!e || e.code !== 'cancel') toast('No se pudo conectar: ' + ((e && (e.description || e.code)) || e));
          });
        });
      });
      // the list fills in while the sheet is open
      var seen = JSON.stringify(NCAST.routes.map(function (r) { return [r.id, r.name]; }));
      NCAST.onRoutes = function () {
        if (!box.isConnected) { NCAST.onRoutes = null; return; }
        if (JSON.stringify(NCAST.routes.map(function (r) { return [r.id, r.name]; })) === seen) return;
        NCAST.onRoutes = null; close(); sendPicker(it);
      };
    } else
    option(dev ? 'Chromecast: ' + dev.friendlyName : 'Chromecast',
      dev ? (it ? 'Conectado' : NOW ? 'Reproduciendo · tocá para controlarlo' : 'Conectado · tocá para desconectar') : CAST.ctx ? 'Elegís el dispositivo en la lista de Chrome' : APP ? 'Se abre en Chrome' : 'Solo desde Chrome en Android',
      !!CAST.ctx || !!APP, function () {
        close();
        if (it) return castItem(it, offset());
        if (!CAST.ctx) return castInChrome();
        if (dev) { if (NOW) openCtl('cast'); else CAST.ctx.endCurrentSession(true); return; }
        CAST.ctx.requestSession().catch(function () {});
      });
    box.appendChild(list);
    // linking is the rare case: a quiet link under the list
    var add = el('button', 'link-btn', '+ Vincular una tele nueva');
    add.onclick = function () { close(); scanPair(); };
    box.appendChild(add);
  }
  function b64u(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(str) {
    var s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  takePair();
  TVS.forEach(tvConnect);

  // ---------- installable app ----------
  var INSTALL = null;
  function INSTALLED() { return !!window.PlexSleekApp || (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); INSTALL = e; });
  window.addEventListener('appinstalled', function () { INSTALL = null; remoteLog('diagnostico', 'instalada como app'); });
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(function () {});

  // On every open: the saved addresses again (no plex.tv call), so the phone moves to the home address when it is home
  // and to the public one when it is out, without waiting for a request to fail. Never in the middle of playback.
  function recheckConn() {
    var srv = SRV;
    if (!srv) return;
    // saved by an older version, without the list of addresses: look them up once
    if (!srv.conns || !srv.conns.length) { if (USER_TOKEN) findServer().catch(function () {}); return; }
    pickConn(srv.conns, srv.token).then(function (c) {
      if (SRV !== srv || c.uri === srv.base || HERE || NOW) return;
      srv.base = c.uri; srv.local = c.local;
      localStorage.setItem('ps.server', JSON.stringify(srv));
    }).catch(function () {});
  }

  // ---------- start ----------
  function boot() {
    finishLogin().then(function () {
      if (!USER_TOKEN) {
        setTitle('Plex Sleek', false);
        return message('Iniciá sesión con tu cuenta de Plex para ver tu biblioteca y castearla a la tele.', 'Iniciar sesión', startLogin);
      }
      if (SRV) { render(); recheckConn(); return; }
      message('Buscando tu servidor de Plex…');
      return findServer().then(render).catch(function (e) {
        message('No se encontró el servidor: ' + e.message, 'Reintentar', boot);
      });
    });
  }
  boot();
})();
