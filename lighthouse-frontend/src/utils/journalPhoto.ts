export const MAX_JOURNAL_PHOTO_BYTES = 150 * 1024;
const MAX_SOURCE_FILE_BYTES = 25 * 1024 * 1024;

const RESIZE_PASSES: ReadonlyArray<{ maxDimension: number; qualities: readonly number[] }> = [
  { maxDimension: 960, qualities: [0.82, 0.72, 0.62, 0.52] },
  { maxDimension: 720, qualities: [0.68, 0.56, 0.45] },
  { maxDimension: 540, qualities: [0.58, 0.46, 0.36] },
];

export interface ResizedJournalPhoto {
  blob: Blob;
  width: number;
  height: number;
  size: number;
}

interface DecodedImage {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
}

const decodeWithImageElement = (file: File): Promise<DecodedImage> =>
  new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!width || !height) {
        reject(new Error("Could not read image dimensions."));
        return;
      }
      resolve({
        width,
        height,
        draw: (ctx, targetWidth, targetHeight) => {
          ctx.drawImage(image, 0, 0, targetWidth, targetHeight);
        },
        cleanup: () => {
          image.src = "";
        },
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode that image file. Try a JPEG, PNG, or WebP photo."));
    };
    image.src = objectUrl;
  });

const decodeImage = async (file: File): Promise<DecodedImage> => {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, targetWidth, targetHeight) => {
            ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
          },
          cleanup: () => {
            bitmap.close();
          },
        };
      }
      bitmap.close();
    } catch {
      // Fall back to HTMLImageElement for formats createImageBitmap rejects.
    }
  }
  return decodeWithImageElement(file);
};

const fitDimensions = (width: number, height: number, maxDimension: number) => {
  const longestSide = Math.max(width, height);
  if (longestSide <= maxDimension) {
    return { width, height };
  }
  const scale = maxDimension / longestSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

const canvasToJpegBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Failed to encode JPEG photo."));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });

// Resizes and re-encodes a user-selected image locally as a compact JPEG.
// Re-encoding on canvas also strips EXIF metadata (such as GPS coordinates).
export const resizePhotoToJpeg = async (file: File): Promise<ResizedJournalPhoto> => {
  if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(file.name)) {
    throw new Error("Please select an image file.");
  }
  if (file.size === 0) {
    throw new Error("That file is empty.");
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error("Please choose a photo smaller than 25 MB.");
  }

  const decoded = await decodeImage(file);
  const canvas = document.createElement("canvas");
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Your browser does not support local image resizing.");
    }

    for (const pass of RESIZE_PASSES) {
      const target = fitDimensions(decoded.width, decoded.height, pass.maxDimension);
      canvas.width = target.width;
      canvas.height = target.height;
      // Fill with white so transparent PNG/WebP images convert cleanly to JPEG.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      decoded.draw(ctx, target.width, target.height);

      for (const quality of pass.qualities) {
        const blob = await canvasToJpegBlob(canvas, quality);
        if (blob.type === "image/jpeg" && blob.size > 0 && blob.size <= MAX_JOURNAL_PHOTO_BYTES) {
          return {
            blob,
            width: target.width,
            height: target.height,
            size: blob.size,
          };
        }
      }
    }

    throw new Error("This photo could not be compressed under 150 KB. Try cropping it or choosing a simpler image.");
  } finally {
    decoded.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
};

export const formatByteSize = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};
