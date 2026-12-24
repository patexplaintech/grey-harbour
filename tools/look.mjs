// Looks closer at screenshots.
//   node tools/look.mjs crop in.png x y width height out.png    the piece, twice as large
//   node tools/look.mjs sheet out.png in.png ...               all of them small on one sheet, four in a row
//   node tools/look.mjs colour in.png ...                       where the strongest colours are, and how bright the picture is
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

export function readPng(file) {
  const f = readFileSync(file), data = [];
  let w = 0, h = 0, size = 0;
  for (let at = 8; at < f.length;) {
    const n = f.readUInt32BE(at), type = f.toString('latin1', at + 4, at + 8), body = f.subarray(at + 8, at + 8 + n);
    if (type === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); size = { 2: 3, 6: 4 }[body[9]]; if (body[8] !== 8 || !size || body[12]) throw new Error(file + ': only plain 8 bit RGB or RGBA'); }
    if (type === 'IDAT') data.push(body);
    at += n + 12;
  }
  const raw = inflateSync(Buffer.concat(data)), row = w * size, px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const how = raw[y * (row + 1)], from = y * (row + 1) + 1;
    for (let i = 0; i < row; i++) {
      const a = i >= size ? px[y * row + i - size] : 0, b = y ? px[(y - 1) * row + i] : 0, c = i >= size && y ? px[(y - 1) * row + i - size] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      px[y * row + i] = raw[from + i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][how];
    }
  }
  return { w, h, at: (x, y) => px.subarray((y * w + x) * size, (y * w + x) * size + 3) };
}
function writePng(file, w, h, at) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(at(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const part = (type, body) => { const b = Buffer.concat([Buffer.from(type, 'latin1'), body]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(body.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]));
}

// Colour strength as the eye takes it: the difference between the channels, not the ratio, so a black does not count.
export function colours(file) {
  const p = readPng(file), sums = { boat: [0, 0], other: [0, 0] }, light = [];
  let strongest = [0, 0, 0], bright = 0;
  for (let y = 0; y < p.h - 40; y++) {
    for (let x = 0; x < p.w; x++) {
      const [r, g, b] = p.at(x, y), c = Math.max(r, g, b) - Math.min(r, g, b);
      light.push(0.2126 * r + 0.7152 * g + 0.0722 * b); if (r > 250 && g > 250 && b > 250) bright++;
      // Orange to amber, near the middle: the boat.
      const mine = r > g && g >= b * 0.8 && r - b > 40 && Math.abs(x - p.w / 2) < p.w * 0.17;
      const s = sums[mine ? 'boat' : 'other']; s[0]++; s[1] += c;
      if (!mine && c > strongest[0]) strongest = [c, x, y];
      if (mine) s[2] = Math.max(s[2] || 0, c);
    }
  }
  light.sort((a, b) => a - b);
  const q = (v) => Math.round(light[Math.floor(v * (light.length - 1))]);
  return { boatMax: sums.boat[2] || 0, boatMean: +(sums.boat[1] / (sums.boat[0] || 1)).toFixed(0), boatShare: +(100 * sums.boat[0] / light.length).toFixed(1), otherMean: +(sums.other[1] / sums.other[0]).toFixed(0), otherMax: strongest, dark: q(0.05), middle: q(0.5), light: q(0.95), clipped: +(100 * bright / light.length).toFixed(2) };
}

const [what, ...rest] = process.argv.slice(2);
if (what === 'crop') {
  const [file, x, y, w, h, out] = [rest[0], ...rest.slice(1, 5).map(Number), rest[5]], p = readPng(file);
  writePng(out, w * 2, h * 2, (i, j) => p.at(Math.min(p.w - 1, x + (i >> 1)), Math.min(p.h - 1, y + (j >> 1))));
} else if (what === 'sheet') {
  const [out, ...files] = rest, k = 3, across = 4, all = files.map(readPng), w = Math.floor(all[0].w / k), h = Math.floor(all[0].h / k);
  writePng(out, w * across, h * Math.ceil(files.length / across), (x, y) => {
    const p = all[Math.floor(y / h) * across + Math.floor(x / w)], sum = [0, 0, 0];
    if (!p) return sum;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) p.at((x % w) * k + i, (y % h) * k + j).forEach((v, c) => { sum[c] += v / (k * k); });
    return sum;
  });
} else if (what === 'colour') for (const file of rest) console.log(file.split('/').slice(-2).join('/'), JSON.stringify(colours(file)));
