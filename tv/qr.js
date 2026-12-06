/**
 * Minimal QR code encoder (byte mode, error correction level L, versions 1-10: up to 271 bytes).
 * Used for the phone pairing code, which carries a secret key: generated here so it never goes through a service.
 *
 *   window.QR.matrix(text) -> array of rows, each an array of 0/1 (1 = dark module), without the quiet zone
 *   window.QR.svg(text, px) -> SVG markup with a 4-module quiet zone
 */
(function () {
  'use strict';
  // per version (L): [total codewords, ec codewords per block, [blocks, data codewords]...]
  var VERS = [null,
    [26, 7, [1, 19]], [44, 10, [1, 34]], [70, 15, [1, 55]], [100, 20, [1, 80]], [134, 26, [1, 108]],
    [172, 18, [2, 68]], [196, 20, [2, 78]], [242, 24, [2, 97]], [292, 30, [2, 116]], [346, 18, [2, 68], [2, 69]]];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

  // GF(256) with the QR polynomial 0x11d
  var EXP = [], LOG = [];
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
    for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  function mul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function rsGen(n) {
    var g = [1];
    for (var i = 0; i < n; i++) {
      var ng = [];
      for (var j = 0; j <= g.length; j++) ng[j] = (g[j] || 0) ^ (j ? mul(g[j - 1], EXP[i]) : 0);
      g = ng;
    }
    return g; // g[0] = x^n coefficient ... highest first
  }
  function rsEc(data, n) {
    var g = rsGen(n), res = data.slice();
    for (var i = 0; i < n; i++) res.push(0);
    for (i = 0; i < data.length; i++) {
      var c = res[i];
      if (c) for (var j = 0; j < g.length; j++) res[i + j] ^= mul(g[j], c);
    }
    return res.slice(data.length);
  }

  function utf8(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63);
      else out.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return out;
  }

  function codewords(bytes, ver) {
    var info = VERS[ver], groups = info.slice(2), dataLen = 0, g;
    for (g = 0; g < groups.length; g++) dataLen += groups[g][0] * groups[g][1];
    var bits = [], countBits = ver < 10 ? 8 : 16;
    function put(v, n) { for (var i = n - 1; i >= 0; i--) bits.push(v >> i & 1); }
    put(4, 4); put(bytes.length, countBits);
    for (var i = 0; i < bytes.length; i++) put(bytes[i], 8);
    put(0, Math.min(4, dataLen * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    var data = [];
    for (i = 0; i < bits.length; i += 8) { var b = 0; for (var k = 0; k < 8; k++) b = b << 1 | bits[i + k]; data.push(b); }
    for (var pad = 0; data.length < dataLen; pad++) data.push(pad % 2 ? 0x11 : 0xec);
    // split into blocks, add EC, interleave
    var blocks = [], ecs = [], pos = 0;
    for (g = 0; g < groups.length; g++) for (var bI = 0; bI < groups[g][0]; bI++) {
      var blk = data.slice(pos, pos + groups[g][1]); pos += groups[g][1];
      blocks.push(blk); ecs.push(rsEc(blk, info[1]));
    }
    var out = [], maxLen = 0;
    blocks.forEach(function (b) { maxLen = Math.max(maxLen, b.length); });
    for (i = 0; i < maxLen; i++) blocks.forEach(function (b) { if (i < b.length) out.push(b[i]); });
    for (i = 0; i < info[1]; i++) ecs.forEach(function (e) { out.push(e[i]); });
    return out;
  }

  function bch(value, poly, polyBits) {
    var v = value << (polyBits - 1);
    for (var i = 31; i >= polyBits - 1; i--) if (v >> i & 1) v ^= poly << (i - polyBits + 1);
    return v;
  }

  function build(ver, cws, mask) {
    var n = ver * 4 + 17, m = [], fn = [], r, c, i;
    for (r = 0; r < n; r++) { m.push([]); fn.push([]); for (c = 0; c < n; c++) { m[r].push(0); fn[r].push(false); } }
    function set(r, c, v) { m[r][c] = v ? 1 : 0; fn[r][c] = true; }
    function finder(r0, c0) {
      for (var dr = -1; dr <= 7; dr++) for (var dc = -1; dc <= 7; dc++) {
        var rr = r0 + dr, cc = c0 + dc;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        var inRing = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        set(rr, cc, inRing);
      }
    }
    finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
    for (i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    var al = ALIGN[ver];
    for (var a = 0; a < al.length; a++) for (var b = 0; b < al.length; b++) {
      var ar = al[a], ac = al[b];
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === n - 7) || (ar === n - 7 && ac === 6)) continue;
      for (var dr = -2; dr <= 2; dr++) for (var dc = -2; dc <= 2; dc++)
        set(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
    // format info (level L = 01) and dark module
    var fmt = ((1 << 3 | mask) << 10 | bch(1 << 3 | mask, 0x537, 11)) ^ 0x5412;
    // first copy around the top-left finder (column 8 going down, then row 8 going left, skipping the timing line)
    for (i = 0; i <= 5; i++) set(i, 8, fmt >> i & 1);
    set(7, 8, fmt >> 6 & 1);
    set(8, 8, fmt >> 7 & 1);
    set(8, 7, fmt >> 8 & 1);
    for (i = 9; i < 15; i++) set(8, 14 - i, fmt >> i & 1);
    // second copy: row 8 under the top-right finder, column 8 beside the bottom-left one
    for (i = 0; i < 8; i++) set(8, n - 1 - i, fmt >> i & 1);
    for (i = 8; i < 15; i++) set(n - 15 + i, 8, fmt >> i & 1);
    set(n - 8, 8, 1); // the dark module
    if (ver >= 7) {
      var vi = ver << 12 | bch(ver, 0x1f25, 13);
      for (i = 0; i < 18; i++) {
        var vb = vi >> i & 1, rr2 = Math.floor(i / 3), cc2 = n - 11 + i % 3;
        set(rr2, cc2, vb); set(cc2, rr2, vb);
      }
    }
    // data, zigzag from the bottom right, two columns at a time
    var bitIdx = 0, total = cws.length * 8, up = true;
    for (c = n - 1; c > 0; c -= 2) {
      if (c === 6) c--;
      for (var k = 0; k < n; k++) {
        r = up ? n - 1 - k : k;
        for (var j = 0; j < 2; j++) {
          var col = c - j;
          if (fn[r][col]) continue;
          var v = bitIdx < total ? (cws[bitIdx >> 3] >> (7 - (bitIdx & 7)) & 1) : 0;
          bitIdx++;
          if (maskBit(mask, r, col)) v ^= 1;
          m[r][col] = v;
        }
      }
      up = !up;
    }
    return m;
  }
  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return (r * c) % 2 + (r * c) % 3 === 0;
      case 6: return ((r * c) % 2 + (r * c) % 3) % 2 === 0;
      default: return ((r + c) % 2 + (r * c) % 3) % 2 === 0;
    }
  }
  // standard penalty score (lower is easier to scan)
  function penalty(m) {
    var n = m.length, p = 0, r, c, i;
    function runs(get) {
      for (var a = 0; a < n; a++) {
        var len = 1;
        for (var b = 1; b <= n; b++) {
          if (b < n && get(a, b) === get(a, b - 1)) len++;
          else { if (len >= 5) p += len - 2; len = 1; }
        }
      }
    }
    runs(function (a, b) { return m[a][b]; });
    runs(function (a, b) { return m[b][a]; });
    for (r = 0; r < n - 1; r++) for (c = 0; c < n - 1; c++) {
      var v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) p += 3;
    }
    var pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (r = 0; r < n; r++) for (c = 0; c <= n - 11; c++) {
      var h1 = true, h2 = true, v1 = true, v2 = true;
      for (i = 0; i < 11; i++) {
        if (m[r][c + i] !== pat1[i]) h1 = false;
        if (m[r][c + i] !== pat2[i]) h2 = false;
        if (m[c + i][r] !== pat1[i]) v1 = false;
        if (m[c + i][r] !== pat2[i]) v2 = false;
      }
      p += 40 * ((h1 ? 1 : 0) + (h2 ? 1 : 0) + (v1 ? 1 : 0) + (v2 ? 1 : 0));
    }
    var dark = 0;
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) dark += m[r][c];
    p += Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
    return p;
  }

  function matrix(text) {
    var bytes = utf8(text), ver;
    for (ver = 1; ver <= 10; ver++) {
      var info = VERS[ver], cap = 0;
      for (var g = 2; g < info.length; g++) cap += info[g][0] * info[g][1];
      if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) break;
    }
    if (ver > 10) throw new Error('QR: text too long');
    var cws = codewords(bytes, ver), best = null, bestP = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      var m = build(ver, cws, mask), p = penalty(m);
      if (p < bestP) { bestP = p; best = m; }
    }
    return best;
  }

  function svg(text, px) {
    var m = matrix(text), n = m.length, q = 4, size = n + 2 * q, d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (m[r][c]) d += 'M' + (c + q) + ' ' + (r + q) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + px + '" height="' + px + '" viewBox="0 0 ' + size + ' ' + size +
      '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>';
  }

  var api = { matrix: matrix, svg: svg };
  if (typeof window !== 'undefined') window.QR = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
