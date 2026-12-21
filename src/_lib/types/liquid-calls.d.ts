import type { getBySlug } from "#eleventy/collection-lookup.js";
import type { fileInfo } from "#eleventy/file-info.js";
import type {
  BaseItemData,
  GuideCategoryCollectionItem,
  ReviewCollectionItem,
} from "#lib/types/eleventy.d.ts";
import type { normalizeImageUrl } from "#media/image-utils.js";
import type { imageShortcode } from "#media/image.js";
import type { getBlockContainerWidth, getBlockTemplate } from "#utils/block-schema.js";
import type { filterItems } from "#utils/collection-filter.js";
import type { formatPrice } from "#utils/format-price.js";
import type { datesFor, formatIso } from "#utils/git-dates.js";
import type {
  isBunnyVideo,
  isYouTubeId,
  videoEmbedUrl,
  videoThumbnail,
} from "#utils/video.js";

type Nil = null | undefined;
type Scalar = string | number | boolean | Nil;
type NamedItem = { url: string; data: Pick<BaseItemData, "name"> };

/** Liquid passes the resolved result of each filter to the next one. */
export type Filters = {
  append(value: Scalar, suffix: Scalar): string;
  default<T, F, Allow extends boolean = false>(
    value: T, fallback: F, option?: ["allow_false", Allow],
  ): Exclude<T, Nil | "" | (true extends Allow ? never : false)> | F;
  first<T>(items: readonly T[] | Nil): T | undefined;
  first(text: string | Nil): string | undefined;
  last<T>(items: readonly T[] | Nil): T | undefined;
  last(text: string | Nil): string | undefined;
  map<T, K extends keyof T & string>(items: readonly T[], key: K): T[K][];
  replace(value: Scalar, pattern: string, replacement: Scalar): string;
  slice<T>(items: readonly T[], start: number, length?: number): T[];
  slice(text: string, start: number, length?: number): string;
  // Liquid stringifies the input, including object-or-string rows in stats.
  split(value: unknown, separator: string): string[];
  strip(value: Scalar, chars?: string): string;
  upcase(value: Scalar): string;

  blockContainerWidth: typeof getBlockContainerWidth;
  blockTemplate: typeof getBlockTemplate;
  cacheBust(url: string): string;
  canonicalUrl(path: string | Nil): string;
  // The JS memoizer erases the return shape of fileInfo.
  fileInfo(...args: Parameters<typeof fileInfo>): {
    size: number;
    sizeHuman: string;
    extension: string;
    icon: string;
  };
  formatPrice: typeof formatPrice;
  gitDates: typeof datesFor;
  isoDate: typeof formatIso;
  markdown(text: string | Nil): string;
  removePattern(text: string, pattern: string | Nil): string;
  renderContent(content: string | Nil, syntax: "md"): string;
  snippet_blocks(name: string, language?: string): { type: string }[];

  // Selection and sorting keep the original collection's item fields.
  filterItems<T extends object>(
    items: readonly T[],
    filter: Partial<Parameters<typeof filterItems>[1]> | Nil,
  ): T[];
  generalGuides<T extends GuideCategoryCollectionItem>(items: readonly T[]): T[];
  getBySlug: typeof getBySlug;
  getItemsByPath<T extends NamedItem>(
    items: readonly T[],
    paths: readonly string[] | Nil,
  ): T[];
  guidesByCategory<T extends GuideCategoryCollectionItem>(
    items: readonly T[],
    category: string,
  ): T[];
  guidesForProperty<T extends GuideCategoryCollectionItem>(
    items: readonly T[],
    property: string | Nil,
  ): T[];
  minimumRating<T extends ReviewCollectionItem>(
    reviews: readonly T[],
    rating: number | undefined,
  ): T[];
  prepareItemsTextList(
    items: readonly NamedItem[] | Nil,
    currentUrl: string,
  ): { url: string; name: string; separator: string }[];
  sortItems<T extends NamedItem>(items: readonly T[]): T[];

  isBunnyVideo: typeof isBunnyVideo;
  isYouTubeId: typeof isYouTubeId;
  normalizeImageUrl: typeof normalizeImageUrl;
  renderIcon(icon: string | Nil): string;
  videoEmbedUrl: typeof videoEmbedUrl;
  videoThumbnail(...args: Parameters<typeof videoThumbnail>): string;
};

// Alt text may come from an optional block field. Keep the remaining
// positional options in sync with the registered image shortcode.
type ImageOptions = Parameters<typeof imageShortcode> extends [
  string,
  string,
  ...infer Options,
] ? Options : never;

export type Shortcodes = {
  image(name: string, alt: string | Nil, ...options: ImageOptions): string;
  render_snippet(name: string, fallback?: string, language?: string): string;
};
