/**
 * Linking a phone to a TV without the QR: both meet in a relay lobby that only devices of the same house share
 * (same Plex server and same public IP). Shared by the TV and the phone (ES5: the TV runs Chromium 53).
 *
 *   TV    {t:'tv', id, name, pub, tag}       announced when it joins and whenever a phone asks
 *   phone {t:'hi'}                            "any TV here?", sent when the page opens
 *   phone {t:'claim', to, from, pub}          key exchange (ECDH P-256): both sides get the same secret
 *   TV    {t:'pair', to, iv, d}               the pairing (room, key, name), encrypted with that secret
 *
 * The relay passes the frames along; the pairing key itself never crosses it in the clear.
 */
(function () {
  'use strict';
  var S = window.crypto && window.crypto.subtle;
  var EC = { name: 'ECDH', namedCurve: 'P-256' };

  function b64u(bytes) {
    bytes = new Uint8Array(bytes);
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(str) {
    var s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function utf8(str) { return new TextEncoder().encode(str); }
  function concat(a, b) { var o = new Uint8Array(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; }
  function hex(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return s;
  }

  var Link = {
    ok: !!(S && window.TextEncoder),
    b64u: b64u, unb64u: unb64u,
    id: function () { return b64u(crypto.getRandomValues(new Uint8Array(9))); },
    sha: function (str) { return S.digest('SHA-256', utf8(str)).then(hex); },
    keypair: function () { return S.generateKey(EC, false, ['deriveBits']); },
    // "x.y" of the public point (JWK: Chromium 53 can't export EC keys raw)
    pub: function (kp) { return S.exportKey('jwk', kp.publicKey).then(function (j) { return j.x + '.' + j.y; }); },
    // -> {aes}: the key the pairing travels under. extra (the code on the TV's screen, for the sign-in) goes into it:
    // a device that hasn't seen the screen can't make or open what travels under it
    derive: function (kp, peerPub, extra) {
      var xy = String(peerPub).split('.');
      return S.importKey('jwk', { kty: 'EC', crv: 'P-256', x: xy[0], y: xy[1], ext: true }, EC, false, []).then(function (peer) {
        return S.deriveBits({ name: 'ECDH', public: peer }, kp.privateKey, 256);
      }).then(function (bits) {
        bits = new Uint8Array(bits);
        return S.digest('SHA-256', concat(bits, utf8('plexsleek-link' + (extra ? ':' + String(extra).toUpperCase() : ''))));
      }).then(function (k) {
        return S.importKey('raw', new Uint8Array(k).slice(0, 16), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      }).then(function (aes) { return { aes: aes }; });
    },
    seal: function (keys, obj) {
      var iv = crypto.getRandomValues(new Uint8Array(12));
      return S.encrypt({ name: 'AES-GCM', iv: iv }, keys.aes, utf8(JSON.stringify(obj))).then(function (c) {
        return { iv: b64u(iv), d: b64u(c) };
      });
    },
    open: function (keys, iv, d) {
      return S.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, keys.aes, unb64u(d)).then(function (p) {
        return JSON.parse(new TextDecoder().decode(p));
      });
    },
    // the lobby of a Plex server: a hash, so the relay never sees the server's id
    serverKey: function (srvId) { return Link.sha('plexsleek-lobby:' + srvId); },
    // lets a phone skip TVs it already has without the TV revealing its room
    roomTag: function (room) { return Link.sha('plexsleek-room:' + room).then(function (h) { return h.slice(0, 16); }); }
  };
  window.Link = Link;
})();
