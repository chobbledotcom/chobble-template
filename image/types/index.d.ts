import type { Sharp } from "sharp";

export type ImageFormat = "webp" | "jpeg";
export type ImageSourceType = "image/webp" | "image/jpeg";

export interface ImageVariant {
  format: ImageFormat;
  width: number;
  height: number;
  url: string;
  sourceType: ImageSourceType;
  srcset: string;
  filename: string;
  outputPath: string;
  size: number;
}

export type ImageMetadata = Partial<Record<ImageFormat, ImageVariant[]>>;

export interface ImageOptions {
  widths?: (string | number)[];
  formats?: ImageFormat[];
  outputDir?: string;
  urlPath?: string;
  useCache?: boolean;
  fixOrientation?: boolean;
  manualCacheKey?: string | number;
  filenameFormat?: (id: string, src: string, width: number, format: ImageFormat, options: ImageOptions) => string;
  transform?: (image: Sharp, target: Pick<ImageVariant, "width" | "height" | "format">) => void;
  [key: string]: unknown;
}

export default function queueImage(src: string | Buffer, options?: ImageOptions): Promise<ImageMetadata>;
export function generateHTML(
  metadata: ImageMetadata,
  attributes: { alt: string | null; [key: string]: string | null | undefined },
  options?: { pictureAttributes?: Record<string, string>; whitespaceMode?: "inline" | "block" },
): string;
export function setupLogger(config: {
  on(event: string, callback: () => void): void;
  logger?: { logWithOptions(options: Record<string, unknown>): void };
}): void;
