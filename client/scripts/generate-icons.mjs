import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SOURCE_PATH = path.join(ROOT, 'client/public/brand/logo-source.png');
const ICONS_DIR = path.join(ROOT, 'client/public/icons');
const BRAND_DIR = path.join(ROOT, 'client/public/brand');
const SERVER_BRAND_PATH = path.join(ROOT, 'server/src/assets/brand/logo.png');

const BRAND_SAND_HEX = '#FAF8F3';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Removes the textured off-white background from logo-source.png into smooth
 * anti-aliased transparency and trims uniform border whitespace.
 */
async function extractCleanTrimmedMark() {
  const { data, info } = await sharp(SOURCE_PATH)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Measured from logo-source.png: cream background (#F8F8F3) vs forest green mark (#245B3B).
  const bgR = 248;
  const bgG = 248;
  const bgB = 243;
  const fgR = 36;
  const fgG = 91;
  const fgB = 59;
  const denom = (bgR - fgR) + (bgG - fgG) + (bgB - fgB);

  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const diff = (bgR - r) + (bgG - g) + (bgB - b);
    const rawT = diff / denom;
    // Suppress faint cream paper grain (< 7%) and snap full-ink interior (> 93%).
    const t = clamp((rawT - 0.07) / (0.93 - 0.07), 0, 1);
    const alpha = Math.round(t * 255);

    if (alpha === 0) {
      out[i] = fgR;
      out[i + 1] = fgG;
      out[i + 2] = fgB;
      out[i + 3] = 0;
    } else if (alpha === 255) {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    } else {
      // Un-premultiply edge pixels against background so no cream fringe remains.
      const inv = 1 - t;
      out[i] = Math.round(clamp((r - inv * bgR) / t, 0, 255));
      out[i + 1] = Math.round(clamp((g - inv * bgG) / t, 0, 255));
      out[i + 2] = Math.round(clamp((b - inv * bgB) / t, 0, 255));
      out[i + 3] = alpha;
    }
  }

  return sharp(out, {
    raw: { width: info.width, height: info.height, channels: 4 }
  })
    .trim({ threshold: 2 })
    .png()
    .toBuffer();
}

async function renderTransparentIcon(trimmedMark, size, markScale) {
  const innerSize = Math.round(size * markScale);
  const resized = await sharp(trimmedMark)
    .resize(innerSize, innerSize, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .toBuffer();

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    }
  })
    .composite([{ input: resized, gravity: 'center' }])
    .png()
    .toBuffer();
}

async function renderOpaqueSandIcon(trimmedMark, size, markScale) {
  const innerSize = Math.round(size * markScale);
  const resized = await sharp(trimmedMark)
    .resize(innerSize, innerSize, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .toBuffer();

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: BRAND_SAND_HEX
    }
  })
    .composite([{ input: resized, gravity: 'center' }])
    .flatten({ background: BRAND_SAND_HEX })
    .removeAlpha()
    .png()
    .toBuffer();
}

function buildMultiSizeIco(entries) {
  const count = entries.length;
  const headerSize = 6;
  const dirEntrySize = 16;
  const dirSize = headerSize + count * dirEntrySize;

  let offset = dirSize;
  const dirBuffers = [];
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  for (const { size, png } of entries) {
    const entry = Buffer.alloc(dirEntrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2); // color palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirBuffers.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...entries.map((e) => e.png)]);
}

async function main() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  fs.mkdirSync(BRAND_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(SERVER_BRAND_PATH), { recursive: true });

  const trimmedMark = await extractCleanTrimmedMark();
  const trimmedMeta = await sharp(trimmedMark).metadata();
  console.log('Trimmed mark:', trimmedMeta.width, 'x', trimmedMeta.height);

  // Transparent mark for UI header/login placements & server PDF/print brand asset
  const mark512 = await renderTransparentIcon(trimmedMark, 512, 0.88);
  fs.writeFileSync(path.join(BRAND_DIR, 'logo-mark.png'), mark512);
  fs.writeFileSync(SERVER_BRAND_PATH, mark512);

  // Icons in client/public/icons/
  const fav16 = await renderTransparentIcon(trimmedMark, 16, 0.88);
  const fav32 = await renderTransparentIcon(trimmedMark, 32, 0.88);
  const fav48 = await renderTransparentIcon(trimmedMark, 48, 0.88);
  const icoBuf = buildMultiSizeIco([
    { size: 16, png: fav16 },
    { size: 32, png: fav32 },
    { size: 48, png: fav48 }
  ]);

  const apple180 = await renderOpaqueSandIcon(trimmedMark, 180, 0.72);
  const icon192 = await renderTransparentIcon(trimmedMark, 192, 0.8);
  const icon512 = await renderTransparentIcon(trimmedMark, 512, 0.8);
  const maskable512 = await renderOpaqueSandIcon(trimmedMark, 512, 0.6);
  const icon1024 = await renderTransparentIcon(trimmedMark, 1024, 0.8);

  const outputs = [
    ['favicon-32.png', fav32],
    ['favicon-48.png', fav48],
    ['favicon.ico', icoBuf],
    ['apple-touch-icon-180.png', apple180],
    ['icon-192.png', icon192],
    ['icon-512.png', icon512],
    ['icon-maskable-512.png', maskable512],
    ['icon-1024.png', icon1024]
  ];

  // Clean up old stale maskable filename if present
  const oldMaskable = path.join(ICONS_DIR, 'icon-512-maskable.png');
  if (fs.existsSync(oldMaskable)) {
    fs.unlinkSync(oldMaskable);
  }

  for (const [name, buf] of outputs) {
    const dest = path.join(ICONS_DIR, name);
    fs.writeFileSync(dest, buf);
    if (name.endsWith('.png')) {
      const m = await sharp(dest).metadata();
      console.log(`${name}: ${m.width}x${m.height} channels=${m.channels} hasAlpha=${m.hasAlpha} (${buf.length} bytes)`);
    } else {
      console.log(`${name}: multi-size ICO (${buf.length} bytes)`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
