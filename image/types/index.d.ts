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
  filenameFormat?: ((id: string, src: string, width: number, format: ImageFormat, options: ImageOptions) => string) | null;
  transform?: (image: Sharp, target: Pick<ImageVariant, "width" | "height" | "format">) => void;
  [key: string]: unknown;
}

export interface ResolvedImageOptions extends ImageOptions {
  widths: (string | number)[];
  formats: ImageFormat[];
  concurrency: number;
  urlPath: string;
  outputDir: string;
  svgAllowUpscale: boolean;
  sharpOptions: import("sharp").SharpOptions;
  sharpWebpOptions: import("sharp").WebpOptions;
  sharpJpegOptions: import("sharp").JpegOptions;
  sharpPngOptions: import("sharp").PngOptions;
  sharpAvifOptions: import("sharp").AvifOptions;
  cacheOptions: Record<string, unknown>;
  filenameFormat: ((id: string, src: string, width: number, format: ImageFormat, options: ImageOptions) => string) | null;
  useCache: boolean;
  hashLength: number;
  fixOrientation: boolean;
  minimumThreshold: number;
}

export default function queueImage(src: string | Buffer, options?: ImageOptions): Promise<ImageMetadata>;
export function generateHTML(
  metadata: ImageMetadata,
  attributes: { alt: string | null; [key: string]: string | null | undefined },
  options?: { pictureAttributes?: Record<string, string>; whitespaceMode?: "inline" | "block" },
): string;
export interface LoggerHost {
  on(event: string, callback: () => void): void;
  logger?: { logWithOptions(options: Record<string, unknown>): void };
}

export function setupLogger(config: LoggerHost): void;
