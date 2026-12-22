import type { Sharp } from "sharp";

export interface ImageVariant {
  format: string;
  width: number;
  height: number;
  url: string;
  sourceType: string;
  srcset: string;
  filename: string;
  outputPath: string;
  size: number;
}

export type ImageMetadata = Record<string, ImageVariant[]>;

export interface ImageOptions {
  widths?: (string | number)[];
  formats?: ("webp" | "jpeg")[];
  outputDir?: string;
  urlPath?: string;
  useCache?: boolean;
  fixOrientation?: boolean;
  manualCacheKey?: string | number;
  filenameFormat?: (id: string, src: string, width: number, format: string, options: ImageOptions) => string;
  transform?: (image: Sharp, target: Pick<ImageVariant, "width" | "height" | "format">) => void;
}

export default function queueImage(src: string | Buffer, options?: ImageOptions): Promise<ImageMetadata>;
export function generateHTML(
  metadata: ImageMetadata,
  attributes: Record<string, string | null | undefined>,
  options?: { pictureAttributes?: Record<string, string>; whitespaceMode?: "inline" | "block" },
): string;
export function setupLogger(config: {
  on(event: string, callback: () => void): void;
  logger?: { logWithOptions(options: Record<string, unknown>): void };
}): void;
