const DEFAULT_MAX_BYTES = 300 * 1024;
const QUALITY_STEPS = [0.8, 0.65, 0.5, 0.35];

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to encode compressed image blob'));
        }
      },
      'image/jpeg',
      quality
    );
  });
}

async function compressViaImageFallback(
  file: File,
  maxDimension: number,
  initialQuality: number,
  maxBytes: number
): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode selected image'));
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
    let bestBlob: Blob | null = null;

    for (let scalePass = 0; scalePass < 4; scalePass += 1) {
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const q of qualities) {
        const candidate = await canvasToJpegBlob(canvas, q);
        bestBlob = candidate;
        if (candidate.size <= maxBytes) {
          return candidate;
        }
      }

      width = Math.max(160, Math.round(width * 0.75));
      height = Math.max(160, Math.round(height * 0.75));
    }

    if (!bestBlob) {
      throw new Error('Image compression produced an empty result');
    }
    return bestBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Downscales before decoding with `createImageBitmap(file, { resizeWidth: 1200, ... })`
 * so full-resolution camera photos never materialise on mobile, draws at the bitmap size,
 * exports a compressed JPEG Blob (`canvas.toBlob`), and calls `bitmap.close()` immediately.
 * Keeps the `<img>` object-URL path only as a fallback when resize options are unavailable.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1200,
  initialQuality = 0.8,
  maxBytes = DEFAULT_MAX_BYTES
): Promise<Blob> {
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    let resizeSupported = true;
    try {
      bitmap = await createImageBitmap(file, {
        resizeWidth: maxDimension,
        resizeHeight: undefined,
        resizeQuality: 'medium'
      });
    } catch (err) {
      if (err instanceof TypeError) {
        resizeSupported = false;
      } else {
        throw err;
      }
    }

    if (resizeSupported && bitmap) {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        bitmap.close();
        throw new Error('Canvas 2D context unavailable');
      }

      try {
        canvas.width = Math.max(1, bitmap.width);
        canvas.height = Math.max(1, bitmap.height);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {
        bitmap.close();
      }

      const qualities = [initialQuality, ...QUALITY_STEPS.filter((q) => q < initialQuality)];
      let bestBlob: Blob | null = null;
      for (const q of qualities) {
        const candidate = await canvasToJpegBlob(canvas, q);
        bestBlob = candidate;
        if (candidate.size <= maxBytes) {
          return candidate;
        }
      }
      if (!bestBlob) {
        throw new Error('Image compression produced an empty result');
      }
      return bestBlob;
    }
  }

  return compressViaImageFallback(file, maxDimension, initialQuality, maxBytes);
}
