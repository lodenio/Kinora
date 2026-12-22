function renderCompressedDataUrl(
  img: HTMLImageElement,
  maxWidth: number,
  maxHeight: number,
  quality: number
): string {
  let width = img.width;
  let height = img.height;

  // Calculate aspect-ratio preserved dimensions
  if (width > height) {
    if (width > maxWidth) {
      height = Math.round((height * maxWidth) / width);
      width = maxWidth;
    }
  } else {
    if (height > maxHeight) {
      width = Math.round((width * maxHeight) / height);
      height = maxHeight;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable');
  }

  ctx.drawImage(img, 0, 0, width, height);

  // Use WebP when supported; fall back to JPEG if the browser encodes PNG instead
  const webpUrl = canvas.toDataURL('image/webp', quality);
  if (webpUrl.startsWith('data:image/webp')) {
    return webpUrl;
  }

  // Composite over white before JPEG encoding so transparent PNGs don't turn black
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load image for compression'));
      img.src = readerEvent.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses an uploaded image file using an HTML5 Canvas to a lightweight WebP/JPEG data URL.
 */
export async function compressImage(
  file: File,
  maxWidth = 1200,
  maxHeight = 1200,
  quality = 0.82
): Promise<string> {
  const img = await loadImageFromFile(file);
  return renderCompressedDataUrl(img, maxWidth, maxHeight, quality);
}

/**
 * Compresses a memory photo once into both a display-sized image and a lightweight card thumbnail.
 */
export async function compressMemoryPhoto(
  file: File
): Promise<{ imageUrl: string; thumbnailUrl: string }> {
  const img = await loadImageFromFile(file);
  const imageUrl = renderCompressedDataUrl(img, 1400, 1400, 0.85);
  const thumbnailUrl = renderCompressedDataUrl(img, 480, 480, 0.78);
  return { imageUrl, thumbnailUrl };
}
