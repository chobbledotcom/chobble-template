/**
 * Media/image processing types
 *
 * Types for the image processing pipeline using @chobble/image.
 */

/**
 * Props for the image shortcode/function
 */
export type ImageProps = ComputeImageProps & {
  returnElement?: boolean;
  document?: import("./dom.d.ts").HappyDOMDocument | null;
};

/**
 * Props for computing image output (after initial validation)
 */
export type ComputeImageProps = {
  imageName: string;
  alt: string | null;
  classes?: string | null;
  sizes?: string | null;
  widths?: string | string[] | null;
  aspectRatio?: string | null;
  loading?: string | null;
  fetchpriority?: string | null;
  noLqip?: boolean;
  skipMaxWidth?: boolean;
};

/**
 * Props specifically for the HTML transform pipeline
 * All values come from element attributes (guaranteed by selector)
 */
export type ImageTransformOptions = {
  imageName: string;
  alt: string | null;
  classes: string | null;
  sizes: string | null;
  widths: string | null;
  aspectRatio: string | null;
  loading: string | null;
  fetchpriority: string | null;
  noLqip: boolean;
  returnElement: true;
  document: import("./dom.d.ts").HappyDOMDocument;
};

/**
 * Function signature for processing images in transforms
 */
export type ProcessImageFn = (
  options: ImageTransformOptions,
) => Promise<string | import("./dom.d.ts").HappyDOMElement>;
