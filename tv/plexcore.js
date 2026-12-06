/**
 * Plex logic shared by the TV app (core/app.js) and the phone app (mobile/app.js): what a file is, how to name its
 * tracks, where to resume, which episode comes next, what the server can do. No screen code here, and plain
 * ES5 so the oldest TV browser (Chromium 53 on webOS) runs it.
 *
 *   var PC = PlexCore.make({ api: fn(path, params) -> Promise<MediaContainer>, t: fn(key, vars), hasText: fn(key),
 *                           caps: fn() -> { hdr, dv }, owned: fn() -> bool,
 *                           send: fn(method, path, params) -> Promise (rejects when the server says no),
 *                           profile: fn() -> Promise<plex.tv /api/v2/user/profile> (the account's subtitle preferences) });
 *
 * Texts come from the lang-*.js files both apps load (window.I18N), through the t() each app passes in.
 */
(function () {
  'use strict';

  function make(d) {
    var t = d.t, api = d.api;
    function caps() { return (d.caps && d.caps()) || {}; }

    function fmtTime(ms) {
      var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
      s = s % 60;
      return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }
    function fmtDate(sec) { var x = new Date(sec * 1000); return x.getDate() + ' ' + t('date.months').split(',')[x.getMonth()] + ' ' + x.getFullYear(); }

    function partOf(it) { return ((((it && it.Media) || [])[0] || {}).Part || [])[0] || {}; }
    function streams(part, type) { return ((part && part.Stream) || []).filter(function (s) { return s.streamType === type; }); }
    function selected(part, type) { return streams(part, type).filter(function (s) { return s.selected; })[0] || null; }
    function isImageSub(s) { return !!s && /pgs|vobsub|dvd_subtitle|hdmv/i.test(s.codec || ''); }

    // HDR flavour of the file's video; dv5: Dolby Vision profile 5, which only a DV decoder shows right
    function hdrInfo(part) {
      var v = streams(part, 1)[0], c = caps();
      if (!v) return null;
      var dv = v.DOVIPresent ? (parseInt(v.DOVIProfile, 10) || 0) : 0;
      if (dv === 5) return { label: 'Dolby Vision 5', dv5: !c.dv, hdr: !!c.dv };
      if (v.colorTrc === 'smpte2084') return { label: dv ? 'HDR10 (DV' + dv + ')' : 'HDR10', hdr: true };
      if (v.colorTrc === 'arib-std-b67') return { label: 'HLG', hdr: true };
      if (dv) return { label: 'Dolby Vision ' + dv, dv5: !c.dv && dv !== 8 && dv !== 7, hdr: !!c.dv };
      return null;
    }

    // track language in the UI language ("English (SRT)" -> "Inglés (SRT)"); names live in lang-*.js as lang.<ISO 639-2>
    function langName(s) {
      var tag = s.languageTag || '';
      if (/^es-(419|[A-Z]{2})$/.test(tag) && tag !== 'es-ES') return t('lang.esLatam');
      return s.languageCode && d.hasText('lang.' + s.languageCode) ? t('lang.' + s.languageCode) : '';
    }
    function streamLabel(s) {
      if (!s) return t('subs.off');
      var name = s.displayTitle || s.extendedDisplayTitle || s.language || t('player.track', { n: s.index });
      var ln = langName(s);
      if (ln && s.language && name.indexOf(s.language) === 0) name = ln + name.slice(s.language.length);
      else if (ln && name === (s.languageCode || '')) name = ln;
      return s.title && s.displayTitle && s.displayTitle.indexOf(s.title) < 0 ? name + ' · ' + s.title : name;
    }
    function audioCodecName(codec) {
      var c = (codec || '').toLowerCase();
      return { dca: 'DTS', truehd: 'TrueHD', eac3: 'Dolby Digital+', ac3: 'Dolby Digital', aac: 'AAC' }[c] || c.toUpperCase();
    }
    function channelsLabel(n) { return !n ? '' : n > 2 ? (n - 1) + '.1' : n === 2 ? t('status.stereo') : t('status.mono'); }
    function resolutionLabel(media) {
      var vr = media.videoResolution;
      return vr === '4k' ? '4K' : vr ? vr + (/^\d+$/.test(vr) ? 'p' : '') : '';
    }

    // where to resume: a few seconds before the saved point, more if it was watched long ago
    function resumeAt(it) {
      if (!it.viewOffset) return 0;
      var ago = it.lastViewedAt ? Date.now() - it.lastViewedAt * 1000 : 0;
      return Math.max(0, it.viewOffset - (ago > 6 * 3600000 ? 10000 : 3000));
    }
    // the episode to play for a show or season: the one in progress, else the first unseen, else the first
    function nextToWatch(eps) {
      var i;
      for (i = 0; i < eps.length; i++) if (eps[i].viewOffset) return eps[i];
      for (i = 0; i < eps.length; i++) if (!eps[i].viewCount) return eps[i];
      return eps[0] || null;
    }
    // what Play does on a movie, show or season: the item itself, or its episode to watch
    function playable(it) {
      if (it.type === 'movie' || it.type === 'episode') return Promise.resolve(it);
      var path = '/library/metadata/' + it.ratingKey + (it.type === 'show' ? '/allLeaves' : '/children');
      return api(path).then(function (mc) { return nextToWatch(mc.Metadata || []); });
    }

    // the episodes around one, rolling over into the next / previous season (specials don't roll either way)
    function neighbors(it) {
      function near(list, rk, step) {
        for (var i = 0; i < list.length; i++) if (String(list[i].ratingKey) === String(rk)) return list[i + step] || null;
        return null;
      }
      if (it.type !== 'episode') return Promise.resolve({ next: null, prev: null });
      var seasons = null;
      function showSeasons() {
        if (!seasons) seasons = api('/library/metadata/' + it.grandparentRatingKey + '/children').then(function (sc) { return sc.Metadata || []; });
        return seasons;
      }
      return api('/library/metadata/' + it.parentRatingKey + '/children').then(function (mc) {
        var eps = mc.Metadata || [], n = near(eps, it.ratingKey, 1), p = near(eps, it.ratingKey, -1);
        var nextP = n || !it.parentIndex ? Promise.resolve(n) : showSeasons().then(function (ss) {
          var s = near(ss, it.parentRatingKey, 1);
          return s ? api('/library/metadata/' + s.ratingKey + '/children').then(function (nc) { return (nc.Metadata || [])[0] || null; }) : null;
        });
        var prevP = p || !it.parentIndex ? Promise.resolve(p) : showSeasons().then(function (ss) {
          var s = near(ss, it.parentRatingKey, -1);
          if (!s || !s.index) return null;
          return api('/library/metadata/' + s.ratingKey + '/children').then(function (pc) { var l = pc.Metadata || []; return l[l.length - 1] || null; });
        });
        return Promise.all([nextP.catch(function () { return null; }), prevP.catch(function () { return null; })]);
      }).then(function (r) { return { next: r[0] || null, prev: r[1] || null }; });
    }

    // Max quality: above the limit the server converts the video down
    var QUALITIES = [{ label: t('quality.original') }, { label: '20 Mbps 1080p', kbps: 20000, res: '1920x1080' },
      { label: '12 Mbps 1080p', kbps: 12000, res: '1920x1080' }, { label: '8 Mbps 1080p', kbps: 8000, res: '1920x1080' },
      { label: '4 Mbps 720p', kbps: 4000, res: '1280x720' }, { label: '2 Mbps 720p', kbps: 2000, res: '1280x720' }];

    // Plex Pass audio enhancements need server 1.43.4+ owned by a Plex Pass account; asked once per server
    function fxSupported() {
      return api('/').then(function (mc) {
        var v = String(mc.version || '').split(/[.-]/).map(Number), f = ',' + (mc.ownerFeatures || '') + ',';
        var newEnough = v[0] > 1 || (v[0] === 1 && (v[1] > 43 || (v[1] === 43 && v[2] >= 4)));
        return newEnough && f.indexOf(',pass,') >= 0;
      });
    }
    // the transcode flags for them; boost always, normalize only on tracks the server has analysed
    function fxParams(prefs, audio, ok) {
      var p = {};
      if (!ok) return p;
      if (prefs.boostDialog) p.boostDialog = 1;
      if (prefs.normalizeLoudness && audio && audio.canNormalizeLoudness) p.normalizeLoudness = 1;
      if (p.boostDialog || p.normalizeLoudness) p.directStreamAudio = 0;
      return p;
    }

    // Info e historial: what the file is, then the owner's past plays of it
    function infoLines(it, part, audio) {
      var media = (it.Media || [])[0] || {};
      part = part || partOf(it);
      var lines = [], v = streams(part, 1)[0] || null, na = streams(part, 2).length, ns = streams(part, 3).length;
      if (part.file) lines.push(t('info.file', { v: String(part.file).split(/[\\/]/).pop() }));
      lines.push(t('info.container', { v: [(part.container || media.container || '').toUpperCase(),
        part.size ? (part.size / 1073741824).toFixed(2) + ' GB' : '', fmtTime(media.duration || it.duration || 0)].filter(Boolean).join(' · ') }));
      var h = hdrInfo(part);
      lines.push(t('info.video', { v: [(media.videoCodec || '').toUpperCase(), v && v.width ? v.width + 'x' + v.height : media.videoResolution,
        v && v.frameRate ? Math.round(v.frameRate * 100) / 100 + ' fps' : (media.videoFrameRate || ''), h ? h.label : '',
        media.bitrate ? (media.bitrate / 1000).toFixed(1) + ' Mbps' : ''].filter(Boolean).join(' · ') }));
      var a = audio || selected(part, 2) || streams(part, 2)[0];
      if (a) lines.push(t('info.audio', { v: streamLabel(a) + (na > 1 ? ' · ' + t('info.tracks', { n: na }) : '') }));
      lines.push(t('info.subs', { n: ns }));
      if (it.addedAt) lines.push(t('info.added', { v: fmtDate(it.addedAt) }));
      lines.push(it.viewCount ? t('info.views', { n: it.viewCount }) + (it.lastViewedAt ? ' · ' + t('info.last', { v: fmtDate(it.lastViewedAt) }) : '') : t('info.never'));
      var params = { metadataItemID: it.ratingKey, sort: 'viewedAt:desc', 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 20 };
      if (d.owned && d.owned()) params.accountID = 1; // the owner's own plays
      return api('/status/sessions/history/all', params).then(function (mc) {
        var hs = (mc.Metadata || []).filter(function (x) { return x.viewedAt; });
        if (hs.length) {
          lines.push(t('info.history'));
          hs.forEach(function (x) {
            var dt = new Date(x.viewedAt * 1000);
            lines.push('   ' + fmtDate(x.viewedAt) + '  ' + dt.getHours() + ':' + ('0' + dt.getMinutes()).slice(-2));
          });
        }
        return lines;
      }).catch(function () { return lines; });
    }

    // How the server is handling a stream, from its transcode decision: one line each for video, audio, subtitles
    function decisionLines(dec) {
      var mc = (dec && dec.MediaContainer) || dec || {}, part = ((((mc.Metadata || [])[0] || {}).Media || [])[0] || {}).Part;
      var ss = ((part && part[0]) || {}).Stream || [], out = [];
      function how(s) { return s.decision === 'copy' ? t('how.copy') : s.decision === 'burn' ? t('how.burn') : t('how.convert'); }
      ss.forEach(function (s) {
        if (s.streamType === 1) out.push(t('how.video', { v: [(s.codec || '').toUpperCase(), s.width ? s.width + 'x' + s.height : ''].filter(Boolean).join(' '), how: how(s) }));
        else if (s.streamType === 2) out.push(t('how.audio', { v: [audioCodecName(s.codec), channelsLabel(s.channels)].filter(Boolean).join(' '), how: how(s) }));
        else if (s.streamType === 3 && s.decision === 'burn') out.push(t('how.subs', { v: streamLabel(s) }));
      });
      if (mc.transcodeDecisionText && /transcode|convert/i.test(mc.generalDecisionText || '')) out.push(t('how.reason', { v: mc.transcodeDecisionText }));
      return out;
    }

    // Home: the movie/show libraries, Continue watching, and the official apps' rows (per-library recently added,
    // recently aired, collections), titles translated by the server
    function home(lang) {
      return api('/library/sections').then(function (secs) {
        var libs = (secs.Directory || []).filter(function (x) { return x.type === 'movie' || x.type === 'show'; });
        return Promise.all([libs,
          api('/library/onDeck', { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 20 }).catch(function () { return {}; }),
          api('/hubs/promoted', { contentDirectoryID: libs.map(function (x) { return x.key; }).join(','), count: 20, excludeFields: 'summary', 'X-Plex-Language': lang })
            .catch(function () { return {}; })]);
      }).then(function (r) {
        var hubs = (r[2].Hub || []).filter(function (h) { return (h.Metadata || []).length && !/^home\.(continue|ondeck)/.test(h.hubIdentifier || ''); });
        // the server's Spanish says "Añadido Recientemente"; Rioplatense says "Agregado recientemente"
        if (lang === 'es') hubs.forEach(function (h) { h.title = String(h.title || '').replace(/^Añadido Recientemente/, t('home.recentlyAdded')); });
        return { libs: r[0], deck: r[1].Metadata || [], hubs: hubs };
      });
    }

    // Online subtitles, the way Plex Web does them (its SubtitlesModal): the server searches OpenSubtitles with the
    // account's subtitle preferences (language, hearing impaired, forced), optionally under another title, and
    // downloads the picked one next to the video as an external track, already selected.
    // Plex Web's language list (ISO 639-1, a few regional), shown by name (sublang.* texts)
    var SUB_LANGS = ['af', 'sq', 'ar', 'an', 'hy', 'az', 'eu', 'be', 'bn', 'bs', 'br', 'bg', 'my', 'ca', 'zh', 'zh-TW', 'cs', 'da', 'nl', 'en',
      'en-GB', 'eo', 'et', 'fi', 'fr', 'fr-CA', 'ka', 'de', 'gl', 'el', 'he', 'hi', 'hr', 'hu', 'is', 'id', 'it', 'ja', 'kn', 'kk', 'km', 'ko',
      'ku', 'lv', 'lt', 'lb', 'mk', 'ml', 'ms', 'mn', 'no', 'oc', 'fa', 'pl', 'pt', 'pt-BR', 'ro', 'ru', 'sr', 'si', 'sk', 'sl', 'es', 'sw',
      'sv', 'ta', 'te', 'tl', 'th', 'tr', 'uk', 'ur', 'vi'];
    function subLangName(code) { return d.hasText && d.hasText('sublang.' + code) ? t('sublang.' + code) : code; }
    // the list sorted by name in the UI language
    function subLangs() {
      return SUB_LANGS.slice().sort(function (a, b) { return subLangName(a).localeCompare(subLangName(b)); });
    }
    // the account's subtitle preferences (plex.tv profile), asked once; {} when it can't be had
    var PROFILE = null;
    function subProfile() {
      if (!PROFILE) PROFILE = (d.profile ? d.profile() : Promise.resolve({})).then(function (p) { return p || {}; }, function () { PROFILE = null; return {}; });
      return PROFILE;
    }
    // where a search starts: the account's subtitle language (Plex Web's rule: itself, its base language, else English),
    // or the app's own when there is no account answer
    function subLangFor(code) {
      if (!code) return '';
      if (SUB_LANGS.indexOf(code) >= 0) return code;
      var base = String(code).split('-')[0].toLowerCase();
      return SUB_LANGS.indexOf(base) >= 0 ? base : 'en';
    }
    function subDefaultLang(fallback) {
      return subProfile().then(function (p) { return subLangFor(p.defaultSubtitleLanguage) || subLangFor(fallback) || 'en'; });
    }
    // o: { language, title }; title empty = the item's own
    function subSearch(it, o) {
      return subProfile().then(function (p) {
        var q = { language: o.language };
        if (o.title) q.title = o.title;
        if (p.defaultSubtitleAccessibility != null) q.hearingImpaired = p.defaultSubtitleAccessibility;
        if (p.defaultSubtitleForced != null) q.forced = p.defaultSubtitleForced;
        return api('/library/metadata/' + it.ratingKey + '/subtitles', q);
      }).then(function (mc) {
        // the server's order (best score first); the ones named after another title go last, flagged
        var want = squash(o.title || it.grandparentTitle || it.title);
        var list = (mc.Stream || []).map(function (s, i) { s.otherTitle = !matchesTitle(s, want); s._i = i; return s; });
        return list.sort(function (a, b) { return (a.otherTitle ? 1 : 0) - (b.otherTitle ? 1 : 0) || a._i - b._i; });
      });
    }
    // OpenSubtitles sometimes answers with another show's file: its name doesn't carry the searched title
    function squash(x) { return String(x || '').toLowerCase().replace(/\(\d{4}\)/g, '').replace(/[^a-z0-9]/g, ''); }
    function matchesTitle(s, want) {
      var got = squash(s.title);
      return !want || !got || got.indexOf(want) >= 0 || got.indexOf(want.replace(/^the/, '')) >= 0;
    }
    // what a result shows, as in Plex Web: its title (the release it fits), the track name under it, the score with a
    // star when it is a perfect match, and whether it is already downloaded
    function subResult(s) {
      var name = String(s.title || s.displayTitle || '').replace(/\.(srt|ass|ssa|vtt|sub)$/i, '');
      return { label: name || streamLabel(s), sub: [s.otherTitle ? t('subsearch.otherTitle') : '', s.displayTitle, s.providerTitle]
        .filter(Boolean).join(' · '), score: s.score != null && s.score !== '' ? String(Math.round(+s.score)) : '',
        perfect: !!s.perfectMatch, downloaded: !!s.downloaded };
    }
    // the file name a search runs under by default (Plex Web shows it, cut to 55 characters, as the title placeholder)
    function subFileName(it) {
      var f = String((partOf(it) || {}).file || '').split(/[\\/]/).pop();
      return f.length > 55 ? f.slice(0, 26) + '…' + f.slice(-26) : f;
    }
    // download one, sending what Plex Web sends; resolves with the refreshed item and its new track once the server
    // has added it (a second or two)
    function subFetch(it, s) {
      var key = it.ratingKey, had = {};
      var q = { key: s.key, codec: s.codec, language: s.languageCode, hearingImpaired: s.hearingImpaired ? 1 : 0,
        forced: s.forced ? 1 : 0, providerTitle: s.providerTitle };
      // the tracks as the server has them now (not as `it` had them: an earlier slow download may have landed since)
      return api('/library/metadata/' + key).then(function (mc) {
        streams(partOf((mc.Metadata || [])[0] || it), 3).forEach(function (x) { had[x.id] = 1; });
        return d.send('PUT', '/library/metadata/' + key + '/subtitles', q);
      }).then(function () {
        return new Promise(function (ok, fail) {
          var tries = 0;
          (function poll() {
            api('/library/metadata/' + key, { includeMarkers: 1, includeChapters: 1 }).then(function (mc) {
              var fresh = (mc.Metadata || [])[0] || {};
              var added = streams(partOf(fresh), 3).filter(function (x) { return !had[x.id]; })[0];
              if (added) return ok({ item: fresh, stream: added });
              if (++tries >= 20) return fail(new Error(t('subsearch.slow')));
              setTimeout(poll, 750);
            }).catch(fail);
          })();
        });
      });
    }
    // subtitle tracks that are a separate file: the ones Plex Web offers to delete ("Delete Subtitle")
    function subFiles(it) { return streams(partOf(it), 3).filter(function (x) { return !!x.key; }); }
    // deletes the file from the server's disk (Plex Web asks first: so must the apps)
    function subDelete(s) { return d.send('DELETE', s.key); }

    return { home: home, fmtTime: fmtTime, SUB_LANGS: SUB_LANGS, subLangs: subLangs, subLangName: subLangName, subDefaultLang: subDefaultLang, subSearch: subSearch,
      subResult: subResult, subFileName: subFileName, subFetch: subFetch, subFiles: subFiles, subDelete: subDelete, fmtDate: fmtDate, partOf: partOf, streams: streams, selected: selected, isImageSub: isImageSub,
      hdrInfo: hdrInfo, langName: langName, streamLabel: streamLabel, audioCodecName: audioCodecName, channelsLabel: channelsLabel,
      resolutionLabel: resolutionLabel, resumeAt: resumeAt, nextToWatch: nextToWatch, playable: playable, neighbors: neighbors,
      QUALITIES: QUALITIES, fxSupported: fxSupported, fxParams: fxParams, infoLines: infoLines, decisionLines: decisionLines
    };
  }

  var PlexCore = { make: make };
  if (typeof window !== 'undefined') window.PlexCore = PlexCore;
  if (typeof module !== 'undefined') module.exports = PlexCore;
})();
