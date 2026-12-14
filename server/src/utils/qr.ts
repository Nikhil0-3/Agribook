import QRCode from 'qrcode';
import { env } from '../config/env.js';

/**
 * Builds the verification URL encoded inside statement QR codes.
 */
export function buildStatementVerifyUrl(headHash: string, originOverride?: string): string {
  const cleanHash = encodeURIComponent(headHash.trim());
  const rawOrigin = originOverride?.trim() || env.allowedOrigins[0] || '';
  if (rawOrigin) {
    const normalizedOrigin = rawOrigin.replace(/\/+$/, '');
    return `${normalizedOrigin}/verify/${cleanHash}`;
  }
  return `/verify/${cleanHash}`;
}

/**
 * Generates a PNG buffer for embedding scannable QR codes inside PDFKit documents.
 */
export async function generateQrPngBuffer(content: string, monochrome = false): Promise<Buffer> {
  return QRCode.toBuffer(content, {
    type: 'png',
    width: 144,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: monochrome ? '#000000' : '#10201A',
      light: '#FFFFFF'
    }
  });
}

/**
 * Generates an inline SVG markup string for crisp vector QR printing in HTML print views.
 */
export async function generateQrSvgString(content: string, monochrome = false): Promise<string> {
  return QRCode.toString(content, {
    type: 'svg',
    width: 96,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: monochrome ? '#000000' : '#10201A',
      light: '#FFFFFF'
    }
  });
}
