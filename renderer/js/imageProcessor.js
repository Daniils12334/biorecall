/**
 * Extracts image blobs from Clipboard / Drag-and-Drop events and compresses
 * them to WebP (max 1600px on the longest edge) using Chromium's built-in canvas.
 */

const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 0.85;

/**
 * Extracts the first image File/Blob from a DataTransfer or ClipboardData object.
 * Checks both .items and .files for cross-desktop compatibility on Linux.
 * @param {DataTransfer | null | undefined} dataTransfer
 * @returns {File | Blob | null}
 */
export function extractImageFromTransfer(dataTransfer) {
  if (!dataTransfer) return null;

  if (dataTransfer.items) {
    for (const item of dataTransfer.items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
  }

  if (dataTransfer.files) {
    for (const file of dataTransfer.files) {
      if (file.type && file.type.startsWith('image/')) {
        return file;
      }
    }
  }

  return null;
}

function guessExtFromMime(mime) {
  const map = {
    'image/webp': 'webp',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
  };
  return map[mime] || 'png';
}

/**
 * Compresses and resizes an image Blob to WebP (preserving SVG/GIF verbatim).
 * @param {Blob} blob
 * @returns {Promise<{ bytes: Uint8Array, ext: string, sizeKb: number }>}
 */
export async function processImageBlob(blob) {
  const mime = blob.type || 'image/png';

  // Keep vector SVGs and animated GIFs untouched
  if (mime === 'image/svg+xml' || mime === 'image/gif') {
    const buf = await blob.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      ext: guessExtFromMime(mime),
      sizeKb: Math.max(1, Math.round(buf.byteLength / 1024)),
    };
  }

  try {
    const bitmap = await createImageBitmap(blob);
    let { width, height } = bitmap;

    const longest = Math.max(width, height);
    if (longest > MAX_DIMENSION) {
      const scale = MAX_DIMENSION / longest;
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const webpBlob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY)
    );

    if (webpBlob && webpBlob.size > 0) {
      const buf = await webpBlob.arrayBuffer();
      return {
        bytes: new Uint8Array(buf),
        ext: 'webp',
        sizeKb: Math.max(1, Math.round(buf.byteLength / 1024)),
      };
    }
  } catch (err) {
    console.warn('[BioRecall] WebP conversion failed, saving original:', err);
  }

  // Fallback to original bytes
  const fallbackBuf = await blob.arrayBuffer();
  return {
    bytes: new Uint8Array(fallbackBuf),
    ext: guessExtFromMime(mime),
    sizeKb: Math.max(1, Math.round(fallbackBuf.byteLength / 1024)),
  };
}