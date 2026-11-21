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
