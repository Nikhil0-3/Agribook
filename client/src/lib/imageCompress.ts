const DEFAULT_MAX_BYTES = 300 * 1024;
const QUALITY_STEPS = [0.78, 0.65, 0.52, 0.4, 0.3];

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((b64.length * 3) / 4);
}

/**
 * Compresses an uploaded/captured image in the browser using a canvas
 * to at most `maxDimension` px on the longest side and under `maxBytes` (default 300 KB).
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1200,
  initialQuality = 0.78,
  maxBytes = DEFAULT_MAX_BYTES
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected image'));
      el.src = objectUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;

    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    const qualities = [initialQuality, ...QUALITY_STEPS.filter((q) => q < initialQuality)];
    let bestDataUrl = '';

    for (let scalePass = 0; scalePass < 4; scalePass += 1) {
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const q of qualities) {
        const candidate = canvas.toDataURL('image/jpeg', q);
        bestDataUrl = candidate;
        if (estimateDataUrlBytes(candidate) <= maxBytes) {
          return candidate;
        }
      }

      width = Math.max(160, Math.round(width * 0.75));
      height = Math.max(160, Math.round(height * 0.75));
    }

    return bestDataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
