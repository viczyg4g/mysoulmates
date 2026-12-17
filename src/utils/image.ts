/**
 * Photo preparation for every member upload.
 *
 * Phones are inconsistent about what they hand a browser: iPhones send HEIC,
 * Samsung galleries sometimes send a file with an empty MIME type, and any
 * camera can send a 10 MB photo rotated by EXIF metadata. The bucket only
 * accepts JPEG/PNG/WEBP, so anything that reached storage unconverted was
 * rejected — and on the profile form a rejected photo used to block the whole
 * profile.
 *
 * Every file now goes through one path before it is uploaded:
 *   1. the real format is detected from the file's first bytes (not the name
 *      or the sometimes-empty `file.type`);
 *   2. HEIC/HEIF is decoded to a bitmap in the browser;
 *   3. EXIF rotation is applied by the decoder;
 *   4. the long side is capped at 1080px and the image is re-encoded as JPEG
 *      at ~80% quality, stepping down until it is under 300 KB.
 *
 * The result is always a JPEG File named `<uuid>.jpg`, which is what the
 * uploader expects.
 */

export interface ProcessedPhoto {
  id: string;
  blob: Blob;
  previewUrl: string;
  fileName: string;
  originalSizeBytes: number;
  processedSizeBytes: number;
}

const MAX_INPUT_BYTES = 20 * 1024 * 1024; // 20 MB input; output is always small
const TARGET_MAX_BYTES = 300 * 1024;
const MAX_DIMENSION = 1080;
const JPEG_QUALITY = 0.8;

type SniffedType = 'jpeg' | 'png' | 'webp' | 'heic' | 'gif' | 'bmp' | null;

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

/** Reads the real image format from the file's leading bytes. */
async function sniffType(file: File): Promise<SniffedType> {
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (head.length < 12) return null;

  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head[0] === 0x89 && ascii(head, 1, 3) === 'PNG') return 'png';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') return 'webp';
  if (ascii(head, 0, 3) === 'GIF') return 'gif';
  if (ascii(head, 0, 2) === 'BM') return 'bmp';

  // HEIC/HEIF is ISO-BMFF: the brand sits at bytes 8-12 ("ftypheic",
  // "ftypheix", "ftypmif1", "ftypmsf1", "ftypavif" etc.).
  if (ascii(head, 4, 4) === 'ftyp') {
    const brand = ascii(head, 8, 4).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'].includes(brand)) {
      return 'heic';
    }
  }
  return null;
}

function declaredHeic(file: File): boolean {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return (
    type.includes('heic') ||
    type.includes('heif') ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

async function decode(file: File, sniffed: SniffedType): Promise<ImageSource> {
  // HEIC first: no browser outside Safari can paint it with <img>.
  if (sniffed === 'heic' || (!sniffed && declaredHeic(file))) {
    // Dynamic import keeps the ~1 MB decoder out of the main bundle.
    const mod: any = await import('heic2any');
    const convert = mod.default || mod;
    const converted = await convert({ blob: file, toType: 'image/jpeg', quality: 0.9 });
    const blob: Blob = Array.isArray(converted) ? converted[0] : converted;
    return decodeBlob(blob);
  }

  if (sniffed && sniffed !== 'jpeg' && sniffed !== 'png' && sniffed !== 'webp') {
    throw new Error('unsupported-format');
  }

  // Modern browsers apply EXIF orientation themselves when asked to.
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
    } catch {
      /* some browsers reject the option; fall back to <img> */
    }
  }
  return decodeBlob(file);
}

async function decodeBlob(blob: Blob): Promise<ImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' } as any);
    } catch {
      /* fall through */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('unreadable-image'));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

type ImageSource = ImageBitmap | HTMLImageElement;

function encode(source: ImageSource, width: number, height: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Transparent screenshots stay readable on the app's warm background.
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * Full pipeline. Throws a user-facing Error when the file cannot be read at
 * all, so callers can show plain English without technical codes.
 */
export async function preparePhoto(file: File): Promise<{ blob: Blob; fileName: string }> {
  if (!file || file.size === 0) throw new Error('empty-file');
  if (file.size > MAX_INPUT_BYTES) throw new Error('too-large');

  const sniffed = await sniffType(file);
  let source: ImageSource;
  try {
    source = await decode(file, sniffed);
  } catch (error: any) {
    if (error?.message === 'unsupported-format') throw new Error('unsupported-format');
    throw new Error('unreadable-image');
  }

  const sourceWidth = source.width;
  const sourceHeight = source.height;
  if (!sourceWidth || !sourceHeight) throw new Error('unreadable-image');

  const longest = Math.max(sourceWidth, sourceHeight);
  const scale = Math.min(1, MAX_DIMENSION / longest);
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  let blob = await encode(source, width, height, JPEG_QUALITY);
  // Shrink further only when the first pass is still heavy.
  for (const quality of [0.7, 0.6, 0.5]) {
    if (!blob || blob.size <= TARGET_MAX_BYTES) break;
    blob = await encode(source, width, height, quality);
  }

  if ('close' in source && typeof (source as ImageBitmap).close === 'function') {
    (source as ImageBitmap).close();
  }

  if (!blob) throw new Error('encode-failed');

  return { blob, fileName: `${crypto.randomUUID()}.jpg` };
}

const MESSAGES: Record<string, string> = {
  'empty-file': 'That file is empty. Please choose another photo.',
  'too-large': 'That photo is too large. Please choose one under 20 MB.',
  'unsupported-format':
    'That file is not a photo we can read. Please choose a JPG, PNG, WEBP or HEIC picture.',
  'unreadable-image': 'We could not open that photo. Please try a different one.',
  'encode-failed': 'We could not prepare that photo. Please try a different one.',
};

export function photoErrorMessage(error: unknown): string {
  const key = error instanceof Error ? error.message : '';
  return MESSAGES[key] || 'We could not prepare that photo. Please try a different one.';
}

/** Convenience wrapper used by the confidential profile form. */
export async function processImageFile(file: File): Promise<ProcessedPhoto> {
  const { blob, fileName } = await preparePhoto(file).catch((error) => {
    throw new Error(photoErrorMessage(error));
  });

  return {
    id: crypto.randomUUID(),
    blob,
    previewUrl: URL.createObjectURL(blob),
    fileName,
    originalSizeBytes: file.size,
    processedSizeBytes: blob.size,
  };
}

/**
 * Member photo path: always uploads a JPEG, whatever the phone sent.
 */
export async function compressPhotoForUpload(file: File): Promise<File> {
  try {
    const { blob, fileName } = await preparePhoto(file);
    return new File([blob], fileName, { type: 'image/jpeg', lastModified: Date.now() });
  } catch (error) {
    throw new Error(photoErrorMessage(error));
  }
}
