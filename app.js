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

  // Chromecast and an https page both need an https server address: the plex.direct connections, local ones first.
  function serverCands(res) {
    var conns = res.connections || [], out = [];
    function add(u) { if (u && out.indexOf(u) < 0) out.push(u); }
    conns.forEach(function (c) { if (c.local && !c.relay && c.protocol === 'https') add(c.uri); });
    conns.forEach(function (c) { if (!c.local && !c.relay && c.protocol === 'https') add(c.uri); });
    if (location.protocol === 'http:') conns.forEach(function (c) { if (c.local && !c.relay) add('http://' + c.address + ':' + c.port); });
    return out;
  }
  function findServer() {
    return ptv('https://clients.plex.tv/api/v2/resources?includeHttps=1', 'GET', USER_TOKEN).then(function (list) {
      var servers = list.filter(function (r) { return /server/.test(r.provides || '') && r.presence; });
      servers.sort(function (a, b) { return (b.owned ? 1 : 0) - (a.owned ? 1 : 0); });
      // Servers advertise addresses that never answer (Docker bridge IPs), so every address of a server is tried at
      // once and the first one to answer wins; servers are tried one after another, the user's own first.
      function probe(res) {
        return Promise.any(serverCands(res).map(function (base) {
          // with the token the server answers with CORS for this page; without it, only for app.plex.tv
          return withTimeout(fetch(base + '/identity?X-Plex-Token=' + encodeURIComponent(res.accessToken || ''), { headers: { Accept: 'application/json' } }), 5000).then(function (r) {
            if (!r.ok) throw new Error(r.status);
            return { base: base, token: res.accessToken, name: res.name, id: res.clientIdentifier };
          });
        }));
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
  function api(path, params) {
    return fetch(url(path, params), { headers: { Accept: 'application/json' } }).then(function (r) {
      if (!r.ok) throw new Error('servidor ' + r.status);
      return r.json();
    }).then(function (j) { return j.MediaContainer || {}; });
  }
  function fire(path, params) { fetch(url(path, params), { headers: { Accept: 'application/json' } }).catch(function () {}); }
  function img(path, w, h) {
    if (!path) return '';
    return url('/photo/:/transcode', { url: path, width: w, height: h, minSize: 1, upscale: 1 });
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
    if (it.type === 'episode') return 'T' + it.parentIndex + ' E' + it.index + ' · ' + it.title;
    if (it.type === 'season') return it.leafCount ? it.leafCount + ' episodios' : '';
    return it.year ? String(it.year) : '';
  }
  function card(it, wide) {
    var c = el('button', 'card' + (wide ? ' wide' : ''));
    var i = el('div', 'img');
    var art = wide ? (it.type === 'episode' ? (it.thumb || it.grandparentArt) : (it.art || it.thumb)) : (it.grandparentThumb && it.type === 'episode' ? it.grandparentThumb : it.thumb);
    if (art) i.style.backgroundImage = 'url("' + img(art, wide ? 440 : 240, wide ? 248 : 360) + '")';
    if (it.viewOffset && it.duration) { var p = el('div', 'prog'); p.style.width = (it.viewOffset / it.duration * 100) + '%'; i.appendChild(p); }
    c.appendChild(i);
    c.appendChild(el('div', 't', it.type === 'episode' ? it.grandparentTitle : it.title));
    c.appendChild(el('div', 's', itemSub(it)));
    c.onclick = function () { go('#/item/' + it.ratingKey); };
    return c;
  }

  function home() {
    setTitle(SRV ? SRV.name : 'Plex Sleek', false);
    clear();
    var cw = el('div'), libsBox = el('div');
    view.appendChild(cw); view.appendChild(libsBox);
    api('/library/onDeck', { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 20 }).then(function (mc) {
      var items = mc.Metadata || [];
      if (!items.length) return;
      cw.appendChild(el('h2', null, 'Seguir viendo'));
      var row = el('div', 'row');
      items.forEach(function (it) { row.appendChild(card(it, true)); });
      cw.appendChild(row);
    }).catch(function () {});
    api('/library/sections').then(function (mc) {
      var libs = (mc.Directory || []).filter(function (d) { return d.type === 'movie' || d.type === 'show'; });
      libsBox.appendChild(el('h2', null, 'Bibliotecas'));
      var g = el('div', 'libs');
      libs.forEach(function (d) {
        var b = el('button', 'lib', d.title);
        b.onclick = function () { go('#/lib/' + d.key + '/' + encodeURIComponent(d.title)); };
        g.appendChild(b);
      });
      libsBox.appendChild(g);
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
        start += (mc.Metadata || []).length || 60;
        loading = false;
        if (document.body.scrollHeight < innerHeight * 2) more();
      }).catch(function () { loading = false; });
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

  function detail(it) {
    setTitle(it.type === 'episode' ? it.grandparentTitle : it.title, true);
    var hero = el('div', 'hero');
    var art = it.type === 'episode' ? (it.thumb || it.grandparentArt) : it.art;
    if (art) hero.style.backgroundImage = 'url("' + img(art, 960, 540) + '")';
    view.appendChild(hero);
    var d = el('div', 'detail');
    d.appendChild(el('h3', null, it.type === 'episode' ? it.title : it.title));
    var meta = [];
    if (it.type === 'episode') meta.push('T' + it.parentIndex + ' E' + it.index);
    if (it.year) meta.push(it.year);
    if (it.duration) meta.push(Math.round(it.duration / 60000) + ' min');
    if (it.contentRating) meta.push(it.contentRating);
    d.appendChild(el('div', 'meta', meta.join(' · ')));
    var acts = el('div', 'actions');
    if (it.viewOffset) {
      var resume = el('button', 'btn primary', 'Castear desde ' + fmt(it.viewOffset));
      resume.onclick = function () { castItem(it, it.viewOffset); };
      acts.appendChild(resume);
      var fromStart = el('button', 'btn', 'Desde el principio');
      fromStart.onclick = function () { castItem(it, 0); };
      acts.appendChild(fromStart);
    } else {
      var play = el('button', 'btn primary', 'Castear');
      play.onclick = function () { castItem(it, 0); };
      acts.appendChild(play);
    }
    if (it.type === 'episode') {
      var toShow = el('button', 'btn', 'Ver la serie');
      toShow.onclick = function () { go('#/item/' + it.grandparentRatingKey); };
      acts.appendChild(toShow);
    }
    d.appendChild(acts);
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
        if (ep.viewOffset && ep.duration) { var p = el('div', 'prog'); p.style.width = (ep.viewOffset / ep.duration * 100) + '%'; i.appendChild(p); }
        var txt = el('div', 'txt');
        txt.appendChild(el('div', 't', ep.index + '. ' + ep.title + (ep.viewCount ? '  ✓' : '')));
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
  function render() {
    route.seq++; route.onScroll = null;
    var h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'lib') return library(h[1], decodeURIComponent(h[2] || ''));
    if (h[0] === 'item') return item(h[1]);
    if (h[0] === 'search') return search();
    if (h[0] === 'account') return account();
    home();
  }
  window.addEventListener('hashchange', function () { if (SRV) render(); });
  window.addEventListener('scroll', function () { if (route.onScroll) route.onScroll(); }, { passive: true });
  $('back').onclick = function () { history.back(); };
  $('search-btn').onclick = function () { go('#/search'); };
  // account: which server it is using, look for it again, or sign out (forgets the token and the server on this phone)
  function signOut() {
    if (CAST.ctl && NOW) { try { CAST.ctl.stop(); } catch (e) {} }
    localStorage.removeItem('ps.userToken'); localStorage.removeItem('ps.server');
    USER_TOKEN = ''; SRV = null;
    history.replaceState(null, '', location.pathname); boot();
  }
  $('acct-btn').onclick = function () { if (USER_TOKEN && SRV) go('#/account'); };
  function account() {
    setTitle('Cuenta', true);
    clear();
    var box = el('div', 'center', SRV ? 'Servidor: ' + SRV.name : 'Sin servidor elegido');
    var again = el('button', 'btn', 'Buscar servidor de nuevo');
    again.onclick = function () { localStorage.removeItem('ps.server'); SRV = null; history.replaceState(null, '', location.pathname); boot(); };
    var out = el('button', 'btn primary', 'Cerrar sesión');
    out.onclick = function () { if (confirm('¿Cerrar sesión de Plex en este celular?')) signOut(); };
    box.appendChild(el('br')); box.appendChild(again); box.appendChild(el('br')); box.appendChild(el('br')); box.appendChild(out);
    view.appendChild(box);
  }

  // ---------- cast ----------
  var CAST = { ctx: null, player: null, ctl: null };
  var NOW = null; // { it, session, offset, base, timer }

  window.__onGCastApiAvailable = function (ok) {
    if (!ok) { $('cast-btn').classList.add('hidden'); return; }
    CAST.ctx = cast.framework.CastContext.getInstance();
    CAST.ctx.setOptions({ receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
    CAST.player = new cast.framework.RemotePlayer();
    CAST.ctl = new cast.framework.RemotePlayerController(CAST.player);
    CAST.ctl.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, onRemoteChange);
  };

  // How to send a file, best first. "direct": the file itself, when it is MP4 with codecs Chromecasts take.
  // "copy": the server repackages it as HLS and keeps the video (HEVC, HDR) untouched, converting only the audio if
  // needed. "convert": the server's web profile, which turns everything into H.264 + AAC/MP3 that every Chromecast
  // plays. Each is tried in turn when the Chromecast refuses the previous one or it doesn't start playing.
  function castModes(it) {
    var m = (it.Media || [])[0] || {}, v = (m.videoCodec || '').toLowerCase(), a = (m.audioCodec || '').toLowerCase();
    var modes = [];
    if (/^(mp4|m4v|mov)$/.test(m.container || '') && /^(h264|hevc|h265)$/.test(v) && /^(aac|mp3|ac3|eac3)$/.test(a)) modes.push('direct');
    if (v && v !== 'h264') modes.push('copy');
    modes.push('convert');
    return modes;
  }
  function transcodeParams(it, offset, session, mode) {
    var p = { path: '/library/metadata/' + it.ratingKey, protocol: 'hls', directPlay: 0, directStream: 1, directStreamAudio: 1,
      fastSeek: 1, mediaIndex: 0, partIndex: 0, session: session, 'X-Plex-Session-Identifier': session,
      // The server's web profile copies H.264/AAC and converts the rest. Its "Chromecast" profile answers "neither
      // direct play nor conversion" for any file.
      'X-Plex-Platform': 'Chrome',
      offset: Math.floor(offset / 1000), videoQuality: 100, maxVideoBitrate: 20000, subtitles: 'none', copyts: 1 };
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

  function castItem(it, offset) {
    if (!CAST.ctx) { toast('Cast no está disponible en este navegador: abrí la página en Chrome.'); return; }
    var s = CAST.ctx.getCurrentSession();
    (s ? Promise.resolve(s) : CAST.ctx.requestSession().then(function () { return CAST.ctx.getCurrentSession(); })).then(function (session) {
      if (!session) throw new Error('sin Chromecast');
      stopNow(false);
      NOW = { it: it, offset: offset, modes: castModes(it), mode: null, session: null, base: null, lastReport: 0, ended: false, started: false };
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
    if (!mode) { stopNow(); toast('El Chromecast no pudo reproducir este video.'); return Promise.resolve(); }
    now.mode = mode; now.base = null; now.started = false; now.loaded = false;
    now.session = Math.random().toString(36).slice(2);
    var it = now.it, ready, mi;
    if (mode === 'direct') {
      var part = (((it.Media || [])[0] || {}).Part || [])[0] || {};
      mi = new chrome.cast.media.MediaInfo(url(part.key), 'video/mp4');
      now.base = 0;
      ready = Promise.resolve();
    } else {
      var p = transcodeParams(it, now.offset, now.session, mode);
      // the server refuses a stream start whose session has no decision yet: ask for it first
      ready = fetch(url('/video/:/transcode/universal/decision', p), { headers: { Accept: 'application/json' } }).then(function (r) {
        if (!r.ok) throw new Error('el servidor no pudo preparar el video (' + r.status + ')');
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
      var req = new chrome.cast.media.LoadRequest(mi);
      req.autoplay = true;
      if (mode === 'direct') req.currentTime = now.offset / 1000;
      // a stream the Chromecast accepts but never starts (unsupported profile) also moves on
      now.watchdog = setTimeout(function () { if (NOW === now && !now.started) castNext(session); }, 25000);
      return session.loadMedia(req).then(function () { now.loaded = true; }, function () { if (NOW === now) return castNext(session); });
    }).catch(function (e) {
      if (NOW !== now) return;
      return castNext(session);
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
      time: Math.floor(state === 'stopped' && NOW.ended ? d : nowPos()), duration: d, 'X-Plex-Session-Identifier': NOW.session });
  }
  function stopNow(hide) {
    if (!NOW) return;
    report('stopped');
    fire('/video/:/transcode/universal/stop', { session: NOW.session });
    clearTimeout(NOW.watchdog);
    NOW = null;
    if (hide !== false) $('remote').classList.add('hidden');
  }

  function onRemoteChange(e) {
    var p = CAST.player;
    if (!NOW) {
      // joined a session started earlier (page reload): show the controls without Plex reporting
      if (p.isMediaLoaded && p.mediaInfo) { $('remote').classList.remove('hidden'); $('r-title').textContent = p.title || ''; updateRemote(); }
      return;
    }
    if (e.field === 'isConnected' && !p.isConnected) { stopNow(); return; }
    if (!NOW.started) {
      if (p.playerState === chrome.cast.media.PlayerState.PLAYING && p.currentTime > 0) {
        NOW.started = true; clearTimeout(NOW.watchdog);
      } else if (e.field === 'playerState' && p.playerState === chrome.cast.media.PlayerState.IDLE && NOW.mode && NOW.loaded) {
        // the Chromecast took the stream but gave up before playing it: try the next mode
        // (loaded: the IDLE that ends whatever was playing before the load doesn't count)
        var mode = NOW.mode; NOW.mode = null;
        if (mode) castNext(CAST.ctx.getCurrentSession());
        return;
      }
    }
    if (e.field === 'playerState' && p.playerState === chrome.cast.media.PlayerState.IDLE && NOW.started) {
      NOW.ended = !p.isMediaLoaded || p.currentTime * 1000 + (NOW.base || 0) > (NOW.it.duration || 0) - 60000;
      stopNow();
      return;
    }
    updateRemote();
    if (Date.now() - NOW.lastReport > 10000 && p.isMediaLoaded) report(p.isPaused ? 'paused' : 'playing');
  }

  function showRemote() {
    var it = NOW.it;
    $('remote').classList.remove('hidden');
    $('r-title').textContent = it.type === 'episode' ? it.grandparentTitle + ' · T' + it.parentIndex + 'E' + it.index : it.title;
    var poster = it.type === 'episode' ? (it.grandparentThumb || it.thumb) : it.thumb;
    $('r-art').style.backgroundImage = poster ? 'url("' + img(poster, 80, 120) + '")' : '';
    $('r-time').textContent = 'Cargando…';
  }
  var seeking = false;
  function updateRemote() {
    var p = CAST.player, d = NOW ? (NOW.it.duration || 0) : p.duration * 1000, pos = NOW ? nowPos() : p.currentTime * 1000;
    $('r-play').innerHTML = p.isPaused ? '&#9654;' : '&#10074;&#10074;';
    $('r-play').setAttribute('aria-label', p.isPaused ? 'Reproducir' : 'Pausa');
    if (!seeking && d) $('r-seek').value = Math.round(pos / d * 1000);
    if (p.isMediaLoaded) $('r-time').textContent = fmt(pos) + ' / ' + fmt(d);
  }
  function seekBy(sec) {
    var p = CAST.player;
    if (!p || !p.isMediaLoaded) return;
    p.currentTime = Math.max(0, p.currentTime + sec);
    CAST.ctl.seek();
  }
  $('r-play').onclick = function () { if (CAST.ctl) CAST.ctl.playOrPause(); };
  $('r-back10').onclick = function () { seekBy(-10); };
  $('r-fwd30').onclick = function () { seekBy(30); };
  $('r-stop').onclick = function () { if (CAST.ctl) CAST.ctl.stop(); stopNow(); };
  $('r-seek').oninput = function () {
    seeking = true;
    var d = NOW ? (NOW.it.duration || 0) : CAST.player.duration * 1000;
    $('r-time').textContent = fmt($('r-seek').value / 1000 * d) + ' / ' + fmt(d);
  };
  $('r-seek').onchange = function () {
    seeking = false;
    var p = CAST.player, d = NOW ? (NOW.it.duration || 0) : p.duration * 1000;
    if (!p || !p.isMediaLoaded || !d) return;
    var target = $('r-seek').value / 1000 * d;
    p.currentTime = Math.max(0, (target - (NOW && NOW.base || 0)) / 1000);
    CAST.ctl.seek();
  };
  window.addEventListener('pagehide', function () { if (NOW) report(CAST.player && CAST.player.isPaused ? 'paused' : 'playing'); });

  // ---------- start ----------
  function boot() {
    finishLogin().then(function () {
      if (!USER_TOKEN) {
        setTitle('Plex Sleek', false);
        return message('Iniciá sesión con tu cuenta de Plex para ver tu biblioteca y castearla a la tele.', 'Iniciar sesión', startLogin);
      }
      if (SRV) return render();
      message('Buscando tu servidor de Plex…');
      return findServer().then(render).catch(function (e) {
        message('No se encontró el servidor: ' + e.message, 'Reintentar', boot);
      });
    });
  }
  boot();
})();
