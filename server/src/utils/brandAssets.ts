import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves an asset path across compiled dist/ and source src/ layouts.
 */
export function resolveServerAssetPath(...segments: string[]): string {
  const candidates = [
    path.resolve(currentDir, '../assets', ...segments),
    path.resolve(process.cwd(), 'src/assets', ...segments),
    path.resolve(process.cwd(), 'server/src/assets', ...segments)
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Missing required server asset: ${segments.join('/')}`);
}

let cachedLogoBuffer: Buffer | null = null;
let cachedLogoDataUri: string | null = null;

export function resolveBrandLogoPath(): string {
  return resolveServerAssetPath('brand', 'logo.png');
}

export function getBrandLogoBuffer(): Buffer {
  if (!cachedLogoBuffer) {
    cachedLogoBuffer = fs.readFileSync(resolveBrandLogoPath());
  }
  return cachedLogoBuffer;
}

export function getBrandLogoDataUri(): string {
  if (!cachedLogoDataUri) {
    cachedLogoDataUri = `data:image/png;base64,${getBrandLogoBuffer().toString('base64')}`;
  }
  return cachedLogoDataUri;
}
