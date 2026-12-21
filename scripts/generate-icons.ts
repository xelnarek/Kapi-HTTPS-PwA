import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(size: number, maskable: boolean): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = size / 2;
  const cy = size / 2;
  const outerPad = maskable ? size * 0.14 : size * 0.08;
  const boxSize = size - outerPad * 2;
  const halfBox = boxSize / 2;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      // Domyślnie tło Obsidian Steel #0B0E12
      let r = 11;
      let g = 14;
      let b = 18;

      const dx = Math.abs(x - cx);
      const dy = Math.abs(y - cy);

      if (dx <= halfBox && dy <= halfBox) {
        // Karta #141920 + ramka #6B9EC8
        const border = Math.max(2, Math.round(size * 0.025));
        if (dx >= halfBox - border || dy >= halfBox - border) {
          r = 107;
          g = 158;
          b = 200;
        } else {
          r = 20;
          g = 25;
          b = 32;
        }

        // Centralny heksagon / skrzynia #6B9EC8
        const hexDx = dx / (boxSize * 0.34);
        const hexDy = dy / (boxSize * 0.34);
        if (hexDx + hexDy * 0.55 <= 1.0 && hexDx <= 0.88 && hexDy <= 0.92) {
          if (hexDx + hexDy * 0.55 >= 0.84 || hexDx >= 0.74 || Math.abs(y - cy) <= size * 0.015 || (y > cy && dx <= size * 0.015)) {
            r = 107;
            g = 158;
            b = 200;
          } else {
            r = 27;
            g = 34;
            b = 44;
          }
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), encodePng(180, false));
fs.writeFileSync(path.join(outDir, 'pwa-192.png'), encodePng(192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512.png'), encodePng(512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512.png'), encodePng(512, true));
console.log('Generated PWA PNG icons in public/');
