import type { ImageAttachment } from '../types';

export const MAX_IMAGES_PER_MESSAGE = 20;
export const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const MAX_DIMENSION_PX = 1280;
const JPEG_QUALITY = 0.84;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image data.'));
      }
    };
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function compressDataUrl(
  dataUrl: string,
  originalMime: string
): Promise<{ dataUrl: string; mimeType: ImageAttachment['mimeType']; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      // Preserve GIFs and small PNGs untouched
      if (originalMime === 'image/gif' || (w <= MAX_DIMENSION_PX && h <= MAX_DIMENSION_PX && dataUrl.length < 480_000)) {
        resolve({
          dataUrl,
          mimeType: (ALLOWED_IMAGE_MIMES.has(originalMime)
            ? originalMime
            : 'image/jpeg') as ImageAttachment['mimeType'],
          width: w,
          height: h,
        });
        return;
      }

      const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(w, h));
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({
          dataUrl,
          mimeType: (ALLOWED_IMAGE_MIMES.has(originalMime)
            ? originalMime
            : 'image/jpeg') as ImageAttachment['mimeType'],
          width: w,
          height: h,
        });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const outMime: ImageAttachment['mimeType'] = originalMime === 'image/webp' ? 'image/webp' : 'image/jpeg';
      const compressed = canvas.toDataURL(outMime, JPEG_QUALITY);
      resolve({
        dataUrl: compressed,
        mimeType: outMime,
        width: targetW,
        height: targetH,
      });
    };
    img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    img.src = dataUrl;
  });
}

export async function processImageFiles(
  files: File[],
  existingCount: number
): Promise<{ accepted: ImageAttachment[]; warnings: string[] }> {
  const warnings: string[] = [];
  const availableSlots = Math.max(0, MAX_IMAGES_PER_MESSAGE - existingCount);

  if (availableSlots === 0) {
    return {
      accepted: [],
      warnings: [`Maximum limit reached (${MAX_IMAGES_PER_MESSAGE} images per message). Remove an image to add another.`],
    };
  }

  const imageFiles = files.filter((file) => {
    const ok = ALLOWED_IMAGE_MIMES.has(file.type);
    if (!ok) {
      warnings.push(`Skipped "${file.name}" (unsupported image type: ${file.type || 'unknown'}).`);
    }
    return ok;
  });

  if (imageFiles.length > availableSlots) {
    warnings.push(
      `Only added ${availableSlots} of ${imageFiles.length} image(s) to respect the ${MAX_IMAGES_PER_MESSAGE}-image per message cap.`
    );
  }

  const slice = imageFiles.slice(0, availableSlots);
  const accepted: ImageAttachment[] = [];

  for (const file of slice) {
    try {
      const rawUrl = await readFileAsDataUrl(file);
      const optimized = await compressDataUrl(rawUrl, file.type);
      const commaIdx = optimized.dataUrl.indexOf(',');
      const base64Data = commaIdx !== -1 ? optimized.dataUrl.slice(commaIdx + 1) : optimized.dataUrl;
      const estimatedBytes = Math.round((base64Data.length * 3) / 4);

      accepted.push({
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        mimeType: optimized.mimeType,
        data: base64Data,
        previewUrl: optimized.dataUrl,
        sizeBytes: estimatedBytes,
        width: optimized.width,
        height: optimized.height,
      });
    } catch (err) {
      warnings.push(
        `Failed to load "${file.name}": ${err instanceof Error ? err.message : 'unknown error'}`
      );
    }
  }

  return { accepted, warnings };
}
