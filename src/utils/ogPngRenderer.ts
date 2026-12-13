/**
 * Pure TypeScript 1200x630 Raster PNG OpenGraph Card Generator for VZ Convert (convert.vz.gay).
 * Zero native/OS dependencies so it runs identically in Cloudflare Workers and Node.js Express.
 * Uses 8-bit indexed-palette PNG (color type 3) + Web Standard CompressionStream('deflate').
 */

export interface OgPngCardContent {
  kicker: string;
  headline: string;
  subheadline: string;
  badge: string;
  detail: string;
  accentHex?: string;
}

export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

// 16-entry RGBA palette for crisp brand card rendering
const PALETTE_RGB: ReadonlyArray<readonly [number, number, number]> = [
  [11, 13, 17],    // 0: #0B0D11 outer bg
  [19, 22, 28],    // 1: #13161C main card
  [24, 28, 36],    // 2: #181C24 inner panel
  [35, 39, 50],    // 3: #232732 border
  [29, 78, 216],   // 4: #1D4ED8 deep blue
  [37, 99, 235],   // 5: #2563EB primary blue
  [59, 130, 246],  // 6: #3B82F6 bright blue
  [96, 165, 250],  // 7: #60A5FA sky blue accent
  [52, 211, 153],  // 8: #34D399 emerald accent
  [251, 191, 36],  // 9: #FBBF24 amber accent
  [192, 132, 252], // 10: #C084FC purple accent
  [255, 255, 255], // 11: #FFFFFF crisp white
  [241, 245, 249], // 12: #F1F5F9 soft white
  [203, 213, 225], // 13: #CBD5E1 slate-300
  [148, 163, 184], // 14: #94A3B8 slate-400
  [100, 116, 139], // 15: #64748B slate-500
];

// Compact 5x7 uppercase/ASCII bitmap font (each char = 7 rows of 5-bit masks)
const FONT_5X7: Record<string, readonly number[]> = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '"': [10, 10, 4, 0, 0, 0, 0],
  '#': [10, 31, 10, 10, 31, 10, 0],
  '&': [12, 18, 20, 8, 21, 18, 13],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '*': [0, 10, 4, 31, 4, 10, 0],
  '+': [0, 4, 4, 31, 4, 4, 0],
  ',': [0, 0, 0, 0, 4, 4, 8],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  '/': [1, 2, 2, 4, 8, 8, 16],
  ':': [0, 12, 12, 0, 12, 12, 0],
  '=': [0, 0, 31, 0, 31, 0, 0],
  '>': [16, 8, 4, 2, 4, 8, 16],
  '·': [0, 0, 0, 12, 12, 0, 0],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 18, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  a: [0, 0, 14, 1, 15, 17, 15],
  b: [16, 16, 30, 17, 17, 17, 30],
  c: [0, 0, 14, 17, 16, 17, 14],
  d: [1, 1, 15, 17, 17, 17, 15],
  e: [0, 0, 14, 17, 31, 16, 14],
  f: [6, 9, 8, 28, 8, 8, 8],
  g: [0, 0, 15, 17, 15, 1, 14],
  h: [16, 16, 30, 17, 17, 17, 17],
  i: [4, 0, 12, 4, 4, 4, 14],
  j: [2, 0, 6, 2, 2, 18, 12],
  k: [16, 16, 18, 20, 24, 20, 18],
  l: [12, 4, 4, 4, 4, 4, 14],
  m: [0, 0, 26, 21, 21, 17, 17],
  n: [0, 0, 30, 17, 17, 17, 17],
  o: [0, 0, 14, 17, 17, 17, 14],
  p: [0, 0, 30, 17, 30, 16, 16],
  q: [0, 0, 15, 17, 15, 1, 1],
  r: [0, 0, 22, 24, 16, 16, 16],
  s: [0, 0, 15, 16, 14, 1, 30],
  t: [8, 8, 28, 8, 8, 9, 6],
  u: [0, 0, 17, 17, 17, 19, 13],
  v: [0, 0, 17, 17, 17, 10, 4],
  w: [0, 0, 17, 17, 21, 21, 10],
  x: [0, 0, 17, 10, 4, 10, 17],
  y: [0, 0, 17, 17, 15, 1, 14],
  z: [0, 0, 31, 2, 4, 8, 31],
};

function sanitizeOgAscii(input: string): string {
  return input
    .replace(/→/g, '->')
    .replace(/↔/g, '<->')
    .replace(/—|–/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function accentColorIndex(hex?: string): number {
  switch ((hex || '').toUpperCase()) {
    case '#34D399':
      return 8;
    case '#FBBF24':
      return 9;
    case '#C084FC':
      return 10;
    default:
      return 7;
  }
}

class IndexedCanvas {
  readonly width = OG_IMAGE_WIDTH;
  readonly height = OG_IMAGE_HEIGHT;
  readonly pixels = new Uint8Array(OG_IMAGE_WIDTH * OG_IMAGE_HEIGHT);

  fillRect(x: number, y: number, w: number, h: number, colorIdx: number): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    for (let py = y0; py < y1; py++) {
      this.pixels.fill(colorIdx, py * this.width + x0, py * this.width + x1);
    }
  }

  fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fillIdx: number,
    borderIdx?: number,
    borderWidth = 2
  ): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    const radius = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
    const rSq = radius * radius;
    const innerR = Math.max(0, radius - borderWidth);
    const innerRSq = innerR * innerR;

    for (let py = y0; py < y1; py++) {
      const rowOffset = py * this.width;
      const dyTop = y0 + radius - py - 0.5;
      const dyBot = py + 0.5 - (y1 - radius);
      const dy = dyTop > 0 ? dyTop : dyBot > 0 ? dyBot : 0;

      for (let px = x0; px < x1; px++) {
        const dxLeft = x0 + radius - px - 0.5;
        const dxRight = px + 0.5 - (x1 - radius);
        const dx = dxLeft > 0 ? dxLeft : dxRight > 0 ? dxRight : 0;

        if (dx > 0 && dy > 0 && dx * dx + dy * dy > rSq) {
          continue;
        }

        if (borderIdx !== undefined) {
          const nearEdge =
            px - x0 < borderWidth ||
            x1 - 1 - px < borderWidth ||
            py - y0 < borderWidth ||
            y1 - 1 - py < borderWidth ||
            (dx > 0 && dy > 0 && dx * dx + dy * dy > innerRSq);
          this.pixels[rowOffset + px] = nearEdge ? borderIdx : fillIdx;
        } else {
          this.pixels[rowOffset + px] = fillIdx;
        }
      }
    }
  }

  drawThickLine(x0: number, y0: number, x1: number, y1: number, thickness: number, colorIdx: number): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1) * 2;
    const half = thickness / 2;
    for (let i = 0; i <= steps; i++) {
      const cx = x0 + (dx * i) / steps;
      const cy = y0 + (dy * i) / steps;
      this.fillRect(Math.round(cx - half), Math.round(cy - half), thickness, thickness, colorIdx);
    }
  }

  drawText(
    rawText: string,
    x: number,
    y: number,
    scale: number,
    colorIdx: number,
    maxWidthPx?: number
  ): void {
    const text = sanitizeOgAscii(rawText);
    const charAdvance = 6 * scale;
    const maxChars = maxWidthPx ? Math.max(4, Math.floor(maxWidthPx / charAdvance)) : text.length;
    const finalText =
      text.length > maxChars ? `${text.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...` : text;

    let cursorX = Math.floor(x);
    for (let idx = 0; idx < finalText.length; idx++) {
      const ch = finalText[idx];
      const glyph = FONT_5X7[ch] || FONT_5X7[ch.toUpperCase()] || FONT_5X7[' '];
      for (let row = 0; row < 7; row++) {
        const mask = glyph[row];
        if (mask === 0) continue;
        for (let col = 0; col < 5; col++) {
          if ((mask & (1 << (4 - col))) !== 0) {
            this.fillRect(cursorX + col * scale, y + row * scale, scale, scale, colorIdx);
          }
        }
      }
      cursorX += charAdvance;
    }
  }
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function buildStoredZlibStream(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const out = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let offset = 2;
  let pos = 0;
  while (pos < raw.length || pos === 0) {
    const len = Math.min(maxBlock, raw.length - pos);
    const isFinal = pos + len >= raw.length ? 1 : 0;
    out[offset++] = isFinal;
    out[offset++] = len & 0xff;
    out[offset++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    out[offset++] = nlen & 0xff;
    out[offset++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(pos, pos + len), offset);
    offset += len;
    pos += len;
    if (raw.length === 0) break;
  }
  const adler = adler32(raw);
  out[offset++] = (adler >>> 24) & 0xff;
  out[offset++] = (adler >>> 16) & 0xff;
  out[offset++] = (adler >>> 8) & 0xff;
  out[offset++] = adler & 0xff;
  return out.subarray(0, offset);
}

async function compressZlib(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'function') {
    try {
      const stream = new CompressionStream('deflate');
      const writer = stream.writable.getWriter();
      const copy = new Uint8Array(raw.byteLength);
      copy.set(raw);
      void writer.write(copy).then(() => writer.close());
      const compressedBuf = await new Response(stream.readable).arrayBuffer();
      return new Uint8Array(compressedBuf);
    } catch {
      // Fallback to stored zlib block stream
    }
  }
  return buildStoredZlibStream(raw);
}

export async function renderDynamicOgCardPng(content: OgPngCardContent): Promise<Uint8Array> {
  const canvas = new IndexedCanvas();
  const accentIdx = accentColorIndex(content.accentHex);

  // Outer card background & subtle border
  canvas.fillRect(0, 0, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT, 0);
  canvas.fillRoundedRect(40, 40, 1120, 550, 22, 1, 3, 2);

  // Header monogram box + VZ Convert identity
  canvas.fillRoundedRect(88, 80, 74, 74, 16, 5, 6, 2);
  canvas.drawThickLine(104, 108, 114, 134, 5, 11);
  canvas.drawThickLine(114, 134, 124, 108, 5, 11);
  canvas.drawThickLine(130, 110, 148, 110, 5, 11);
  canvas.drawThickLine(148, 110, 130, 134, 5, 11);
  canvas.drawThickLine(130, 134, 149, 134, 5, 11);

  canvas.drawText('VZ Convert', 182, 86, 4, 12);
  canvas.drawText(content.kicker, 182, 126, 2, 7, 920);

  // Main headline & subheadline
  canvas.drawText(content.headline, 88, 194, 5, 11, 1024);
  canvas.drawText(content.subheadline, 88, 250, 3, 14, 1024);

  // Feature highlight card
  canvas.fillRoundedRect(88, 304, 1024, 92, 14, 2, 3, 2);
  canvas.fillRect(88, 304, 8, 92, accentIdx);
  canvas.drawText(content.badge, 114, 322, 2, accentIdx, 980);
  canvas.drawText(content.detail, 114, 354, 3, 13, 980);

  // 4-Capability product summary cards (<=16 chars per line so zero truncation occurs)
  const cards: Array<{ tag: string; title: string; sub: string; color: number }> = [
    { tag: '286 FORMAT', title: 'Dokumen & RAW', sub: 'DOCX, CDR, DWG', color: 7 },
    { tag: 'PDF STUDIO', title: 'OCR 2-Mode', sub: 'Searchable & PIN', color: 8 },
    { tag: 'MEDIA LITE', title: 'Crop & Trim AV', sub: 'studio.vz.gay', color: 9 },
    { tag: 'PRIVASI 1-3J', title: 'Auto-Hapus', sub: 'Lokal & Aman', color: 10 },
  ];
  cards.forEach((card, i) => {
    const bx = 88 + i * 260;
    canvas.fillRoundedRect(bx, 420, 244, 92, 12, 2, 3, 2);
    canvas.drawText(card.tag, bx + 16, 436, 2, card.color, 212);
    canvas.drawText(card.title, bx + 16, 462, 2, 12, 212);
    canvas.drawText(card.sub, bx + 16, 488, 2, 14, 212);
  });

  // Footer
  canvas.drawText(
    'convert.vz.gay  |  286 Format  |  PDF Studio & OCR  |  Media Studio Lite',
    88,
    544,
    2,
    15,
    1024
  );

  // Build PNG scanlines (filter byte 0 per row)
  const stride = 1 + OG_IMAGE_WIDTH;
  const rawScanlines = new Uint8Array(stride * OG_IMAGE_HEIGHT);
  for (let y = 0; y < OG_IMAGE_HEIGHT; y++) {
    rawScanlines[y * stride] = 0;
    rawScanlines.set(
      canvas.pixels.subarray(y * OG_IMAGE_WIDTH, (y + 1) * OG_IMAGE_WIDTH),
      y * stride + 1
    );
  }

  const compressed = await compressZlib(rawScanlines);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, OG_IMAGE_WIDTH, false);
  ihdrView.setUint32(4, OG_IMAGE_HEIGHT, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // indexed-color palette
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const plte = new Uint8Array(PALETTE_RGB.length * 3);
  PALETTE_RGB.forEach(([r, g, b], idx) => {
    plte[idx * 3] = r;
    plte[idx * 3 + 1] = g;
    plte[idx * 3 + 2] = b;
  });

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const plteChunk = makePngChunk('PLTE', plte);
  const idatChunk = makePngChunk('IDAT', compressed);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(
    signature.length + ihdrChunk.length + plteChunk.length + idatChunk.length + iendChunk.length
  );
  let pos = 0;
  for (const part of [signature, ihdrChunk, plteChunk, idatChunk, iendChunk]) {
    png.set(part, pos);
    pos += part.length;
  }
  return png;
}
