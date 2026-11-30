/* Checks docs/m4a.js (cutting an M4A recording into parts without decoding it).
   The test builds its own M4A-shaped files in several layouts, so it knows exactly where every frame is,
   then checks that the cutter finds the same frames and that every part it writes is a complete, correct file.
   Run: node tools/m4a-test.js */
const path = require('path'), assert = require('assert');
const M4A = require(path.join(__dirname, '..', 'docs', 'm4a.js'));
let pass = 0;
const ok = async (name, fn) => { await fn(); pass++; console.log('✓ ' + name); };

/* ---------- a small, separate writer and reader for the test (does not use the cutter's own code) ---------- */
const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; };
const u64 = v => { const b = Buffer.alloc(8); b.writeUInt32BE(Math.floor(v / 4294967296)); b.writeUInt32BE(v >>> 0, 4); return b; };
const bx = (type, ...kids) => { const body = Buffer.concat(kids); return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'latin1'), body]); };
const fb = (type, flags, ...kids) => bx(type, u32(flags), ...kids);
const fill = at => (at * 31 + 7 + Math.floor(at / 251)) & 255;   // every byte of the sound area depends on where it sits in the file

function stsdBox(codec) { return fb('stsd', 0, u32(1), bx(codec, Buffer.from('000000000000000100000000000000000001001000000000bb800000', 'hex'), bx('esds', Buffer.from('00000000031980800000', 'hex')))); }

// Lays out a made-up recording. Returns {size, read, truth: {sizes, offsets, deltas, timescale}, reads}
function makeFile(o) {
  const n = o.n, timescale = o.timescale || 48000, sizes = new Array(n), deltas = new Array(n), offsets = new Array(n);
  let seed = o.seed || 1; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < n; i++) { sizes[i] = o.same || (o.small ? 1 + Math.floor(rnd() * 14) : 90 + Math.floor(rnd() * 300)); deltas[i] = o.delta ? o.delta(i) : 1024; }
  // groups ("chunks") of frames, with other data between some of them, as when a video track is mixed in
  const chunks = [], stsc = []; let s = 0, per = 0;
  while (s < n) {
    const want = o.per ? o.per(chunks.length) : 1 + Math.floor(rnd() * 9), take = Math.min(want, n - s);
    if (want !== per) { stsc.push([chunks.length + 1, want, o.desc || 1]); per = want; }
    chunks.push({first: s, count: take}); s += take;
  }
  const ftyp = bx('ftyp', Buffer.from('M4A \0\0\0\0M4A isommp42', 'latin1')), free = bx('free', Buffer.alloc(o.pad || 24));
  const mdatHead = o.big ? 16 : 8, moovFirst = !!o.moovFirst;
  function build(base) {   // base = where the sound area starts
    let at = base; const co = [];
    chunks.forEach((c, ci) => { if (o.gaps && ci % 3 === 1) at += 500 + (ci % 7) * 13; co.push(at); for (let i = c.first; i < c.first + c.count; i++) { offsets[i] = at; at += sizes[i]; } });
    return {co, end: at};
  }
  function moovBox(co) {
    const runs = []; deltas.forEach(d => { if (runs.length && runs[runs.length - 1][1] === d) runs[runs.length - 1][0]++; else runs.push([1, d]); });
    const stts = fb('stts', 0, u32(runs.length), ...runs.map(r => Buffer.concat([u32(r[0]), u32(r[1])])));
    const stscB = fb('stsc', 0, u32(stsc.length), ...stsc.map(r => Buffer.concat([u32(r[0]), u32(r[1]), u32(r[2])])));
    let stsz;
    if (o.same) stsz = fb('stsz', 0, u32(o.same), u32(n));
    else if (o.stz2) { const f = o.stz2, body = Buffer.alloc(Math.ceil(n * f / 8)); sizes.forEach((z, i) => { if (f === 16) body.writeUInt16BE(z, i * 2); else if (f === 8) body[i] = z; else body[i >> 1] |= i % 2 ? z : z << 4; }); stsz = fb('stz2', 0, u32(f), u32(n), body); }
    else { const tb = Buffer.alloc(n * 4); sizes.forEach((z, i) => tb.writeUInt32BE(z, i * 4)); stsz = fb('stsz', 0, u32(0), u32(n), tb); }
    const cb = Buffer.alloc(co.length * (o.co64 ? 8 : 4)); co.forEach((v, i) => { if (o.co64) { cb.writeUInt32BE(Math.floor(v / 4294967296), i * 8); cb.writeUInt32BE(v >>> 0, i * 8 + 4); } else cb.writeUInt32BE(v, i * 4); });
    const coB = fb(o.co64 ? 'co64' : 'stco', 0, u32(co.length), cb);
    const total = deltas.reduce((a, b) => a + b, 0);
    const mdhd = o.v1 ? fb('mdhd', 0x01000000, u64(0), u64(0), u32(timescale), u64(total), u32(0x55C40000)) : fb('mdhd', 0, u32(0), u32(0), u32(timescale), u32(total), u32(0x55C40000));
    const sound = bx('trak', fb('tkhd', 7, Buffer.alloc(80)), bx('edts', fb('elst', 0, u32(1), u32(total), u32(2112), u32(0x10000))),
      bx('mdia', mdhd, fb('hdlr', 0, u32(0), Buffer.from('soun'), Buffer.alloc(12), Buffer.from('Core Media Audio\0')),
        bx('minf', fb('smhd', 0, u32(0)), bx('dinf', fb('dref', 0, u32(1), fb('url ', 1))), bx('stbl', o.stsd || stsdBox(o.codec || 'mp4a'), stts, stscB, stsz, coB, fb('sgpd', 0x01000000, Buffer.alloc(12))))));
    const video = bx('trak', fb('tkhd', 7, Buffer.alloc(80)), bx('mdia', fb('mdhd', 0, u32(0), u32(0), u32(600), u32(6000), u32(0)), fb('hdlr', 0, u32(0), Buffer.from('vide'), Buffer.alloc(12), Buffer.from('v\0')),
      bx('minf', bx('stbl', fb('stsd', 0, u32(0)), fb('stts', 0, u32(0)), fb('stsc', 0, u32(0)), fb('stsz', 0, u32(0), u32(0)), fb('stco', 0, u32(0))))));
    return bx('moov', fb('mvhd', 0, Buffer.alloc(96)), ...(o.video ? [video, sound] : [sound]), bx('udta', bx('meta', Buffer.alloc(40))));
  }
  let moov, base, lay;
  if (moovFirst) {   // the list comes before the sound: its own length moves the sound, so lay out twice
    base = ftyp.length + free.length + moovBox(build(0).co).length + mdatHead; lay = build(base); moov = moovBox(lay.co);
  } else { base = ftyp.length + free.length + mdatHead; lay = build(base); moov = moovBox(lay.co); }
  const mdatLen = mdatHead + (lay.end - base), mdatHdr = o.big ? Buffer.concat([u32(1), Buffer.from('mdat'), u64(mdatLen)]) : Buffer.concat([u32(mdatLen), Buffer.from('mdat')]);
  const headBufs = moovFirst ? [ftyp, free, moov, mdatHdr] : [ftyp, free, mdatHdr], headBuf = Buffer.concat(headBufs), tail = moovFirst ? Buffer.alloc(0) : moov;
  const size = (o.cut ? -o.cut : 0) + headBuf.length + (lay.end - base) + tail.length, reads = {bytes: 0, calls: 0};
  return {size, reads, truth: {sizes, offsets, deltas, timescale, n}, moovLen: moov.length,
    read: async (off, len) => {
      len = Math.max(0, Math.min(len, size - off)); reads.bytes += len; reads.calls++;
      const out = Buffer.alloc(len);
      for (let i = 0; i < len; i++) { const at = off + i; out[i] = at < headBuf.length ? headBuf[at] : at < lay.end ? fill(at) : tail[at - lay.end]; }
      return new Uint8Array(out);
    }};
}
// a plain reader of the boxes in one written part: {type: Buffer} for the first box of each kind, at any depth
function boxes(buf, from, to, out) {
  out = out || {}; let p = from === undefined ? 0 : from; to = to === undefined ? buf.length : to;
  while (p + 8 <= to) {
    const size = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8);
    assert(size >= 8 && p + size <= to, 'box ' + type + ' has a wrong length');
    if (!out[type]) out[type] = {at: p, body: buf.subarray(p + 8, p + size)};
    if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf'].includes(type)) boxes(buf, p + 8, p + size, out);
    p += size;
  }
  assert.equal(p, to, 'boxes do not fill their parent exactly');
  return out;
}
// write every part of a file and check each one fully; returns the parts
async function cutAndCheck(f, opt) {
  const idx = await M4A.index(f), t = f.truth;
  assert.equal(idx.n, t.n); assert.equal(idx.timescale, t.timescale);
  assert.deepEqual(Array.from(idx.sizes), t.sizes, 'frame sizes'); assert.deepEqual(Array.from(idx.offsets), t.offsets, 'frame places'); assert.deepEqual(Array.from(idx.deltas), t.deltas, 'frame lengths');
  const parts = M4A.plan(idx, opt); let next = 0, units = 0;
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k], head = Buffer.from(M4A.head(idx, p)), rs = M4A.ranges(idx, p);
    assert.equal(p.from, next, 'parts follow each other with no frame skipped or repeated'); next = p.to;
    const data = Buffer.concat(await Promise.all(rs.map(r => f.read(r[0], r[1])))), file = Buffer.concat([head, data]);
    const b = boxes(file), count = p.to - p.from, want = t.sizes.slice(p.from, p.to), sum = want.reduce((a, c) => a + c, 0);
    assert.equal(file.toString('latin1', 4, 8), 'ftyp');
    ['moov', 'mvhd', 'trak', 'tkhd', 'mdia', 'mdhd', 'hdlr', 'minf', 'smhd', 'dref', 'stbl', 'stsd', 'stts', 'stsc', 'stsz', 'stco', 'mdat'].forEach(x => assert(b[x], 'part has no ' + x));
    assert.equal(b.hdlr.body.toString('latin1', 8, 12), 'soun');
    assert.equal(b.mdhd.body.readUInt32BE(12), t.timescale); assert.equal(b.mvhd.body.readUInt32BE(12), t.timescale);
    assert.equal(b.mdhd.body.readUInt32BE(16), p.units); assert.equal(b.mvhd.body.readUInt32BE(16), p.units); assert.equal(b.tkhd.body.readUInt32BE(20), p.units);
    assert(Buffer.from(idx.stsd).equals(file.subarray(b.stsd.at, b.stsd.at + 8 + b.stsd.body.length)), 'sound description copied as it is');
    const runs = b.stts.body.readUInt32BE(4), got = [];
    for (let r = 0; r < runs; r++) for (let c = 0, cnt = b.stts.body.readUInt32BE(8 + r * 8); c < cnt; c++) got.push(b.stts.body.readUInt32BE(12 + r * 8));
    assert.deepEqual(got, t.deltas.slice(p.from, p.to), 'frame lengths in the part');
    assert.deepEqual([1, 1, count, 1], [0, 1, 2, 3].map(i => b.stsc.body.readUInt32BE(4 + i * 4)));
    assert.equal(b.stsz.body.readUInt32BE(4), 0); assert.equal(b.stsz.body.readUInt32BE(8), count);
    assert.deepEqual(want, want.map((_, i) => b.stsz.body.readUInt32BE(12 + i * 4)), 'frame sizes in the part');
    assert.equal(b.stco.body.readUInt32BE(4), 1); assert.equal(b.stco.body.readUInt32BE(8), head.length, 'the part points at its own first frame');
    assert.equal(b.mdat.at + 8, head.length); assert.equal(b.mdat.body.length, sum); assert.equal(p.bytes, sum); assert.equal(file.length, head.length + sum);
    let at = head.length;   // every byte of every frame is the byte the original file had at that frame's place
    for (let i = p.from; i < p.to; i++) { for (const j of [0, t.sizes[i] >> 1, t.sizes[i] - 1]) assert.equal(file[at + j], fill(t.offsets[i] + j), 'frame ' + i + ' copied from the right place'); at += t.sizes[i]; }
    assert.equal(p.units, t.deltas.slice(p.from, p.to).reduce((a, c) => a + c, 0)); units += p.units;
    if (opt && opt.maxBytes && !(k === parts.length - 1 && parts.length > 1)) assert(p.bytes <= opt.maxBytes, 'part within the size limit');
    if (opt && opt.maxSecs && !(k === parts.length - 1)) assert(p.secs <= opt.maxSecs + 1e-9, 'part within the time limit');
    // the written part reads back as a correct recording of its own
    const again = await M4A.index({size: file.length, read: async (o, l) => new Uint8Array(file.subarray(o, o + l))});
    assert.equal(again.n, count); assert.equal(again.units, p.units); assert.equal(again.offsets[0], head.length);
  }
  assert.equal(next, t.n, 'every frame is in exactly one part'); assert.equal(units, idx.units);
  return {idx, parts};
}
const fails = async (f, code) => { let got = ''; try { await M4A.index(f); } catch (e) { got = e.m4a; } assert.equal(got, code); };

(async () => {
  await ok('Voice Memos shape (sound first, list at the end): frames found exactly, 20-second parts are complete files', async () => {
    const f = makeFile({n: 5000, per: () => 1, seed: 3});
    const r = await cutAndCheck(f, {maxSecs: 20});
    assert.equal(r.parts.length, Math.ceil(5000 * 1024 / 48000 / 20 - 1e-9));
    assert(f.reads.bytes < f.moovLen * 60, 'only the list was read, not the sound');
  });
  await ok('list at the start, frames grouped unevenly, other data between groups, a video track first', async () => {
    const f = makeFile({n: 3211, moovFirst: true, gaps: true, video: true, seed: 9});
    const r = await cutAndCheck(f, {maxSecs: 13, maxBytes: 90000});
    assert(r.parts.some(p => M4A.ranges(r.idx, p).length > 1), 'a part made of several stretches of the file');
  });
  await ok('big-file form (64-bit places and lengths, version 1 header), frame lengths that change', async () => {
    await cutAndCheck(makeFile({n: 2500, co64: true, big: true, v1: true, timescale: 44100, delta: i => i < 2 ? 2112 : i % 500 === 499 ? 512 : 1024, seed: 5}), {maxSecs: 7});
  });
  await ok('Apple Lossless, same-size frames, compact size lists (16, 8 and 4 bit)', async () => {
    await cutAndCheck(makeFile({n: 900, codec: 'alac', delta: () => 4096, seed: 2}), {maxSecs: 15, maxBytes: 40000});
    await cutAndCheck(makeFile({n: 1200, same: 417, per: i => 3 + (i % 4)}), {maxSecs: 9});
    await cutAndCheck(makeFile({n: 700, stz2: 16, seed: 4}), {maxSecs: 5});
    await cutAndCheck(makeFile({n: 700, stz2: 8, small: true, seed: 6}), {maxSecs: 5});
    await cutAndCheck(makeFile({n: 701, stz2: 4, small: true, seed: 7}), {maxSecs: 5});
  });
  await ok('a 4-hour recording: 48 five-minute parts, each under 6 MB, and only the list is read into memory', async () => {
    const n = Math.round(4 * 3600 * 48000 / 1024), f = makeFile({n, per: () => 1, seed: 11});
    const idx = await M4A.index(f), parts = M4A.plan(idx, {maxSecs: 300, maxBytes: 6 * 1024 * 1024});
    assert.equal(parts.length, 48); assert(Math.abs(idx.secs - 4 * 3600) < 0.05);
    assert(parts.every((p, i) => p.secs <= (i === 47 ? 302 : 300) && p.bytes < 6 * 1024 * 1024 && M4A.ranges(idx, p).length === 1));   // the last part also takes the half-second tail
    assert(f.size > 150e6 && f.reads.bytes < f.moovLen + 4096, 'read ' + f.reads.bytes + ' bytes of a ' + f.size + ' byte file');
    const p = parts[31], head = Buffer.from(M4A.head(idx, p)), r = M4A.ranges(idx, p)[0];
    assert(head.length < 80000); assert.equal(r[0], f.truth.offsets[p.from]); assert.equal(r[1], p.bytes);
    assert.equal(parts.reduce((a, x) => a + (x.to - x.from), 0), n);
  });
  await ok('a tail under 2 seconds joins the part before it; one short recording stays one part', async () => {
    const f = makeFile({n: 47 * 20 + 30, per: () => 4}), idx = await M4A.index(f), parts = M4A.plan(idx, {maxSecs: 47 * 20 * 1024 / 48000});
    assert.equal(parts.length, 1); assert.equal(parts[0].to, idx.n);
    assert.equal(M4A.plan(await M4A.index(makeFile({n: 40})), {maxSecs: 300}).length, 1);
  });
  await ok('says no clearly: not M4A, saved in fragments, unknown sound type, file cut short, two sound descriptions', async () => {
    await fails({size: 5000, read: async (o, l) => new Uint8Array(Buffer.alloc(Math.min(l, 5000 - o), 0x41))}, 'm4a_no_moov');
    await fails({size: 3, read: async () => new Uint8Array(3)}, 'm4a_no_moov');
    await fails(makeFile({n: 0}), 'm4a_empty');
    await fails(makeFile({n: 50, codec: 'samr'}), 'm4a_codec');
    await fails(makeFile({n: 500, moovFirst: true, cut: 900}), 'm4a_cut_short');
    await fails(makeFile({n: 500, cut: 40}), 'm4a_cut_short');   // the list itself is cut off
    await fails(makeFile({n: 50, desc: 2}), 'm4a_tables');
  });
  console.log('\nAll ' + pass + ' M4A cutter checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
