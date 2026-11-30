/* M4A cutter: cuts an M4A / MP4 sound recording (iPhone Voice Memos, most phone recorders) into short, complete M4A files
   WITHOUT decoding it. The compressed sound is copied as it is, so a 3-hour recording needs very little memory on the phone,
   keeps its quality, and every part stays small to send.

   How: the recording's own list of sound frames (where each one sits in the file, how big, how long) is read from its "moov"
   box; frames are grouped into parts; each part gets a new small header in front of the untouched frames.
   It works on a "reader" {size, read(offset, length) -> Promise<Uint8Array>}, so the same code runs in the app (a File)
   and in the tests (Node). Anything it is not sure about throws, and the app then falls back to its older way. */
var M4A = (function () {
  var MAX_MOOV = 64 * 1024 * 1024, MAX_FRAMES = 3000000;

  function bad(code) { var e = new Error(code); e.m4a = code; return e; }
  function u32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
  function u64(b, o) { return u32(b, o) * 4294967296 + u32(b, o + 4); }
  function tag(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }

  /* ---------- reading ---------- */
  // the boxes directly inside b[from, to)
  function kids(b, from, to) {
    var out = [], p = from;
    while (p + 8 <= to) {
      var size = u32(b, p), head = 8;
      if (size === 1) { if (p + 16 > to) break; size = u64(b, p + 8); head = 16; }
      else if (size === 0) size = to - p;
      if (size < head || p + size > to) break;
      out.push({type: tag(b, p + 4), at: p, from: p + head, to: p + size});
      p += size;
    }
    return out;
  }
  function kid(b, parent, type) { var k = kids(b, parent.from, parent.to); for (var i = 0; i < k.length; i++) if (k[i].type === type) return k[i]; return null; }

  // walk the top of the file box by box (only 16 bytes are read per box) until the "moov" box
  async function findMoov(reader) {
    var p = 0, guard = 0;
    while (p + 8 <= reader.size && guard++ < 100000) {
      var h = await reader.read(p, Math.min(16, reader.size - p)), size = u32(h, 0), type = tag(h, 4), head = 8;
      if (size === 1) { if (h.length < 16) break; size = u64(h, 8); head = 16; }
      else if (size === 0) size = reader.size - p;
      if (size < head) break;
      if (type === 'moov') { if (p + size > reader.size) throw bad('m4a_cut_short'); return {at: p, size: size}; }
      p += size;
    }
    throw bad('m4a_no_moov');
  }

  // -> everything needed to cut the first sound track
  async function index(reader) {
    var mv = await findMoov(reader);
    if (mv.size > MAX_MOOV) throw bad('m4a_big_moov');
    var b = await reader.read(mv.at, mv.size);
    if (b.length !== mv.size) throw bad('m4a_cut_short');
    var traks = kids(b, u32(b, 0) === 1 ? 16 : 8, b.length).filter(function (k) { return k.type === 'trak'; });
    for (var t = 0; t < traks.length; t++) {
      var mdia = kid(b, traks[t], 'mdia'); if (!mdia) continue;
      var hdlr = kid(b, mdia, 'hdlr'); if (!hdlr || tag(b, hdlr.from + 8) !== 'soun') continue;
      var mdhd = kid(b, mdia, 'mdhd'), minf = kid(b, mdia, 'minf'), stbl = minf && kid(b, minf, 'stbl');
      if (!mdhd || !stbl) continue;
      return readTrack(b, mdhd, stbl, reader.size);
    }
    throw bad('m4a_no_sound');
  }

  function readTrack(b, mdhd, stbl, fileSize) {
    var timescale = u32(b, mdhd.from + (b[mdhd.from] === 1 ? 20 : 12));
    if (!timescale) throw bad('m4a_tables');
    var stsd = kid(b, stbl, 'stsd'), stts = kid(b, stbl, 'stts'), stsc = kid(b, stbl, 'stsc'), stsz = kid(b, stbl, 'stsz'), stz2 = kid(b, stbl, 'stz2'),
      stco = kid(b, stbl, 'stco'), co64 = kid(b, stbl, 'co64'), co = stco || co64;
    if (!stsd || !stts || !stsc || !(stsz || stz2) || !co) throw bad('m4a_tables');
    if (stsd.to - stsd.from < 16 || u32(b, stsd.from + 4) < 1) throw bad('m4a_tables');
    var codec = tag(b, stsd.from + 12);
    if (codec !== 'mp4a' && codec !== 'alac') throw bad('m4a_codec');   // AAC (the usual one) or Apple Lossless

    // how big each frame is
    var n, sizes, i;
    if (stsz) {
      var same = u32(b, stsz.from + 4); n = u32(b, stsz.from + 8);
      if (n > MAX_FRAMES) throw bad('m4a_too_many');
      sizes = new Uint32Array(n);
      if (same) { for (i = 0; i < n; i++) sizes[i] = same; }
      else { if (stsz.from + 12 + n * 4 > stsz.to) throw bad('m4a_tables'); for (i = 0; i < n; i++) sizes[i] = u32(b, stsz.from + 12 + i * 4); }
    } else {
      var field = b[stz2.from + 7], q = stz2.from + 12; n = u32(b, stz2.from + 8);
      if (n > MAX_FRAMES) throw bad('m4a_too_many');
      if ((field !== 4 && field !== 8 && field !== 16) || q + Math.ceil(n * field / 8) > stz2.to) throw bad('m4a_tables');
      sizes = new Uint32Array(n);
      for (i = 0; i < n; i++) sizes[i] = field === 16 ? (b[q + i * 2] << 8) | b[q + i * 2 + 1] : field === 8 ? b[q + i] : (i % 2 ? b[q + (i >> 1)] & 15 : b[q + (i >> 1)] >> 4);
    }
    if (!n) throw bad('m4a_empty');   // nothing listed (for example a recording saved in fragments)

    // where each group ("chunk") of frames starts in the file, and how many frames each group holds
    var cn = u32(b, co.from + 4), chunk = new Float64Array(cn);
    if (co.from + 8 + cn * (stco ? 4 : 8) > co.to) throw bad('m4a_tables');
    for (i = 0; i < cn; i++) chunk[i] = stco ? u32(b, co.from + 8 + i * 4) : u64(b, co.from + 8 + i * 8);
    var en = u32(b, stsc.from + 4), offsets = new Float64Array(n), s = 0;
    if (stsc.from + 8 + en * 12 > stsc.to) throw bad('m4a_tables');
    for (var e = 0; e < en && s < n; e++) {
      var at = stsc.from + 8 + e * 12, first = u32(b, at), per = u32(b, at + 4), desc = u32(b, at + 8);
      var last = e + 1 < en ? u32(b, at + 12) - 1 : cn;
      if (desc !== 1 || first < 1 || last > cn || !per) throw bad('m4a_tables');
      for (var c = first; c <= last && s < n; c++) {
        var off = chunk[c - 1];
        for (var k = 0; k < per && s < n; k++) { offsets[s] = off; off += sizes[s]; s++; }
      }
    }
    if (s !== n) throw bad('m4a_tables');
    for (i = 0; i < n; i++) if (offsets[i] + sizes[i] > fileSize) throw bad('m4a_cut_short');   // the file is shorter than its own list says

    // how long each frame lasts
    var tn = u32(b, stts.from + 4), deltas = new Uint32Array(n), d = 0, total = 0;
    if (stts.from + 8 + tn * 8 > stts.to) throw bad('m4a_tables');
    for (i = 0, s = 0; i < tn && s < n; i++) {
      var cnt = u32(b, stts.from + 8 + i * 8); d = u32(b, stts.from + 12 + i * 8);
      for (var j = 0; j < cnt && s < n; j++) deltas[s++] = d;
    }
    for (; s < n; s++) deltas[s] = d;
    for (i = 0; i < n; i++) total += deltas[i];
    if (!total) throw bad('m4a_tables');

    return {timescale: timescale, codec: codec, n: n, sizes: sizes, offsets: offsets, deltas: deltas, units: total, secs: total / timescale,
      stsd: b.slice(stsd.at, stsd.to), read: b.length};
  }

  /* ---------- cutting ---------- */
  // group the frames into parts of at most maxSecs and maxBytes; a last part under 2 seconds joins the one before it
  function plan(idx, opt) {
    var maxUnits = ((opt && opt.maxSecs) || 300) * idx.timescale, maxBytes = (opt && opt.maxBytes) || 6 * 1024 * 1024;
    var parts = [], from = 0, units = 0, bytes = 0;
    for (var s = 0; s < idx.n; s++) {
      var d = idx.deltas[s], z = idx.sizes[s];
      if (s > from && (units + d > maxUnits || bytes + z > maxBytes)) { parts.push({from: from, to: s, units: units, bytes: bytes}); from = s; units = 0; bytes = 0; }
      units += d; bytes += z;
    }
    if (idx.n > from) parts.push({from: from, to: idx.n, units: units, bytes: bytes});
    var L = parts.length;
    if (L > 1 && parts[L - 1].units < 2 * idx.timescale) { var z2 = parts.pop(), a = parts[L - 2]; a.to = z2.to; a.units += z2.units; a.bytes += z2.bytes; }
    parts.forEach(function (p) { p.secs = p.units / idx.timescale; });
    return parts;
  }

  // the stretches of the file that hold this part's frames, in order: [[offset, length], ...] (usually just one)
  function ranges(idx, p) {
    var out = [], start = idx.offsets[p.from], end = start + idx.sizes[p.from];
    for (var s = p.from + 1; s < p.to; s++) {
      if (idx.offsets[s] === end) end += idx.sizes[s];
      else { out.push([start, end - start]); start = idx.offsets[s]; end = start + idx.sizes[s]; }
    }
    out.push([start, end - start]);
    return out;
  }

  /* ---------- writing the small header of one part ---------- */
  function cat(list) { var n = 0, i; for (i = 0; i < list.length; i++) n += list[i].length; var out = new Uint8Array(n), p = 0; for (i = 0; i < list.length; i++) { out.set(list[i], p); p += list[i].length; } return out; }
  function nums(a) { var out = new Uint8Array(a.length * 4), v = new DataView(out.buffer); for (var i = 0; i < a.length; i++) v.setUint32(i * 4, a[i] >>> 0); return out; }
  function chars(s) { var out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  function box(type, list) { var body = cat(list); return cat([nums([8 + body.length]), chars(type), body]); }
  function full(type, flags, list) { return box(type, [nums([flags])].concat(list)); }

  // ftyp + moov + the first 8 bytes of mdat; the part's frames follow it untouched
  function head(idx, p) {
    var count = p.to - p.from, runs = [], i, dur = p.units, M = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];
    for (i = p.from; i < p.to; i++) { var d = idx.deltas[i]; if (runs.length && runs[runs.length - 1] === d) runs[runs.length - 2]++; else runs.push(1, d); }
    var ftyp = box('ftyp', [chars('M4A '), nums([0]), chars('M4A mp42isom')]);
    var stbl = box('stbl', [idx.stsd,
      full('stts', 0, [nums([runs.length / 2].concat(runs))]),
      full('stsc', 0, [nums([1, 1, count, 1])]),                                   // one group holding every frame of the part
      full('stsz', 0, [nums([0, count]), nums(idx.sizes.subarray(p.from, p.to))]),
      full('stco', 0, [nums([1, 0])])]);                                           // where the frames start: filled in below
    var minf = box('minf', [full('smhd', 0, [nums([0])]), box('dinf', [full('dref', 0, [nums([1]), full('url ', 1, [])])]), stbl]);
    var mdia = box('mdia', [full('mdhd', 0, [nums([0, 0, idx.timescale, dur, 0x55C40000])]),
      full('hdlr', 0, [nums([0]), chars('soun'), nums([0, 0, 0]), chars('SoundHandler\0')]), minf]);
    var trak = box('trak', [full('tkhd', 7, [nums([0, 0, 1, 0, dur, 0, 0, 0, 0x01000000].concat(M, [0, 0]))]), mdia]);
    var moov = box('moov', [full('mvhd', 0, [nums([0, 0, idx.timescale, dur, 0x00010000, 0x01000000, 0, 0].concat(M, [0, 0, 0, 0, 0, 0, 2]))]), trak]);
    new DataView(moov.buffer).setUint32(moov.length - 4, ftyp.length + moov.length + 8);   // stco is the last thing in moov
    return cat([ftyp, moov, nums([8 + p.bytes]), chars('mdat')]);
  }

  /* ---------- in the app ---------- */
  function reader(file) {
    return {size: file.size, read: function (o, l) {
      var s = file.slice(o, o + l);
      if (s.arrayBuffer) return s.arrayBuffer().then(function (a) { return new Uint8Array(a); });
      return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(new Uint8Array(r.result)); }; r.onerror = function () { rej(r.error); }; r.readAsArrayBuffer(s); });
    }};
  }
  // one part as a file: the new header plus slices of the original file (nothing is copied into memory)
  function blob(file, idx, p) {
    var list = [head(idx, p)], r = ranges(idx, p);
    for (var i = 0; i < r.length; i++) list.push(file.slice(r[i][0], r[i][0] + r[i][1]));
    return new Blob(list, {type: 'audio/mp4'});
  }

  return {index: index, plan: plan, ranges: ranges, head: head, reader: reader, blob: blob};
})();
if (typeof module !== 'undefined') module.exports = M4A;
