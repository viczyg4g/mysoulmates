/**
 * Client-side photo processing utility for Profile Form.
 * Resizes images so the longest dimension is <= 1280px,
 * re-encodes as JPEG at quality 0.8 to optimize upload speed and storage,
 * and generates a memory preview URL.
 */

export interface ProcessedPhoto {
  id: string;
  blob: Blob;
  previewUrl: string;
  fileName: string;
  originalSizeBytes: number;
  processedSizeBytes: number;
}

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function processImageFile(file: File): Promise<ProcessedPhoto> {
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('Please select an image file (JPG, PNG, or WebP).');
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('Image file is too large. Please select a photo under 10 MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      const img = new Image();

      img.onload = () => {
        let width = img.width;
        let height = img.height;
        const maxDim = 1280;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Unable to process photo in your browser.'));
          return;
        }

        // Fill background white in case of transparent PNG
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);

        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Failed to encode photo. Please try a different image.'));
              return;
            }

            const previewUrl = URL.createObjectURL(blob);
            resolve({
              id: crypto.randomUUID(),
              blob,
              previewUrl,
              fileName: file.name.replace(/\.[^/.]+$/, '.jpg'),
              originalSizeBytes: file.size,
              processedSizeBytes: blob.size,
            });
          },
          'image/jpeg',
          0.8
        );
      };

      img.onerror = () => {
        reject(new Error('The selected image could not be loaded. It may be corrupted or an unsupported format.'));
      };

      img.src = dataUrl;
    };

    reader.onerror = () => {
      reject(new Error('Error reading image file from your device.'));
    };

    reader.readAsDataURL(file);
  });
}

/*
 * Member uploads
 *
 * Phones now shoot 8–15 MB photos. Uploading those straight to storage costs
 * the member's data and fills the bucket with pixels no screen can show. Every
 * member photo is therefore re-encoded before it leaves the device: longest
 * edge capped at 1600px (a profile card is never wider than that, even on a
 * retina phone) and JPEG quality 0.85, which stays visually identical while
 * typically shrinking the file by 90%+.
 *
 * The original is kept whenever re-encoding would not help, or when the browser
 * cannot decode the format — an upload must never fail because of optimisation.
 */
const UPLOAD_MAX_DIMENSION = 1600;
const UPLOAD_JPEG_QUALITY = 0.85;
/** Already-small, already-small-enough images are passed through untouched. */
const UPLOAD_SKIP_BYTES = 350 * 1024;

function baseFileName(name: string): string {
  return name.replace(/\.[^/.]+$/, '') || 'photo';
}

async function decodeImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      /* HEIC and friends fall through to the <img> decoder */
    }
  }

  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('unreadable image'));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Shrinks a photo for storage without a visible loss of quality. Returns the
 * original file whenever shrinking is impossible or pointless.
 */
export async function compressPhotoForUpload(file: File): Promise<File> {
  if (file.type && !file.type.startsWith('image/')) return file;

  try {
    const source = await decodeImage(file);
    const width = source.width;
    const height = source.height;
    if (!width || !height) return file;

    const longest = Math.max(width, height);
    if (longest <= UPLOAD_MAX_DIMENSION && file.size <= UPLOAD_SKIP_BYTES) return file;

    const scale = Math.min(1, UPLOAD_MAX_DIMENSION / longest);
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // Transparent PNGs stay readable on the app's warm background.
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(source as CanvasImageSource, 0, 0, targetWidth, targetHeight);

    if ('close' in source && typeof source.close === 'function') source.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', UPLOAD_JPEG_QUALITY)
    );

    if (!blob || blob.size >= file.size) return file;

    return new File([blob], `${baseFileName(file.name)}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}
