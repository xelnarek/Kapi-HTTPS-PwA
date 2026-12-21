import { PHOTO_LIMITS } from '../config/constants';

export interface CompressedPhotoResult {
  blob: Blob;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: 'image/jpeg';
}

/**
 * Kompresuje obraz przez <canvas> do max 1280px i JPEG 82%.
 */
export async function compressPhotoFile(
  file: Blob,
  maxDimension: number = PHOTO_LIMITS.MAX_DIMENSION_PX,
  quality: number = PHOTO_LIMITS.JPEG_QUALITY,
): Promise<CompressedPhotoResult> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() =>
    createImageBitmap(file),
  );
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Nie można utworzyć kontekstu graficznego do kompresji zdjęcia.');
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Nie udało się zakodować obrazu JPEG.'));
        },
        'image/jpeg',
        quality,
      );
    });

    if (blob.size > PHOTO_LIMITS.MAX_BYTES) {
      throw new Error('Zdjęcie po kompresji nadal przekracza limit 5 MB.');
    }

    return {
      blob,
      width,
      height,
      sizeBytes: blob.size,
      mimeType: 'image/jpeg',
    };
  } finally {
    bitmap.close();
  }
}
