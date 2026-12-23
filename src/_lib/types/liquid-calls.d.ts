import type { FILTERS } from "#eleventy/filters.js";
import type {
  BaseItemData,
  GuideCategoryCollectionItem,
  ReviewCollectionItem,
} from "#lib/types/eleventy.js";
import type { Blocks, Globals } from "#lib/types/liquid-globals.js";
import type { ArrayEntry } from "#lib/types/liquid-scope.js";
import type { PageSchema } from "#lib/types/schema.js";
import type { normalizeImageUrl } from "#media/image-utils.js";
import type { imageShortcode } from "#media/image.js";
import type { filterItems } from "#utils/collection-filter.js";

type Nil = null | undefined;
type Scalar = string | number | boolean | Nil;
type NamedItem = { url: string; data: Pick<BaseItemData, "name"> };

type LiquidCallable<F> = F extends (...args: infer A) => infer R
  ? (...args: A) => Awaited<R>
  : F;

// Derive standalone filter signatures directly from src/_lib/eleventy/filters.js
// so additions, renames, and parameter changes cannot drift silently.
type RegisteredFilters = {
  [K in keyof typeof FILTERS]: LiquidCallable<(typeof FILTERS)[K]>;
};

// Polymorphic overrides where templates need generic element/block preservation
// or narrower return shapes than the untyped JS helper can express.
type FilterOverrides = {
  splitBlocksForColumns<T extends Blocks[number]>(
    blocks: readonly T[] | Nil,
    tags: Globals["tags"] | undefined,
    layouts: Globals["blockLayouts"] | undefined,
  ): { before: T[]; columns: T[][] | null; rest: T[] };
  withSchemaLanguage(
    meta: Globals["meta"],
    language: Globals["pageLanguage"],
  ): PageSchema;
  withSchemaBreadcrumbs(
    meta: PageSchema,
    showBreadcrumbs: boolean,
    ...args: Parameters<RegisteredFilters["breadcrumbsFilter"]>
  ): PageSchema;
  filterItems<T extends object>(
    items: readonly T[],
    filter: Partial<Parameters<typeof filterItems>[1]> | Nil,
  ): T[];
  generalGuides<T extends GuideCategoryCollectionItem>(items: readonly T[]): T[];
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
  sortItems<T extends NamedItem>(items: readonly T[]): T[];
};

/** Liquid passes the resolved result of each filter to the next one. */
export type Filters = Omit<RegisteredFilters, keyof FilterOverrides> &
  FilterOverrides & {
    // LiquidJS standard filters
    append(value: Scalar, suffix: Scalar): string;
    capitalize(value: Scalar): string;
    downcase(value: Scalar): string;
    join(items: readonly Scalar[], separator?: string): string;
    minus(value: number | string, amount: number | string): number;
    plus(value: number | string, amount: number | string): number;
    prepend(value: Scalar, prefix: Scalar): string;
    date<T extends Date | string | number | Nil>(
      value: T,
      format?: string,
      timezoneOffset?: number | string,
    ): T extends Nil ? T : string;
    default<T, F, Allow extends boolean = false>(
      value: T,
      fallback: F,
      option?: ["allow_false", Allow],
    ): Exclude<T, Nil | "" | (true extends Allow ? never : false)> | F;
    escape(value: Scalar): string;
    first<T extends readonly unknown[]>(items: T | Nil): ArrayEntry<T> | undefined;
    first(text: string | Nil): string | undefined;
    json(value: unknown, space?: string | number): string | undefined;
    last<T extends readonly unknown[]>(items: T | Nil): ArrayEntry<T> | undefined;
    last(text: string | Nil): string | undefined;
    map<T extends readonly unknown[], K extends keyof ArrayEntry<T> & string>(
      items: T,
      key: K,
    ): ArrayEntry<T>[K][];
    replace(value: Scalar, pattern: string, replacement: Scalar): string;
    size(value: string | readonly unknown[] | object | Nil): number;
    slice<T>(items: readonly T[], start: number, length?: number): T[];
    slice(text: string, start: number, length?: number): string;
    // Liquid stringifies the input, then drops trailing empty fields. Even a
    // non-empty input like "/" can produce an empty array and no last element.
    split(value: unknown, separator: string): string[];
    strip(value: Scalar, chars?: string): string;
    strip_html(value: Scalar): string;
    truncate(value: Scalar, length?: number, ellipsis?: string): string;
    upcase(value: Scalar): string;

    // Engine & subsystem filters registered outside FILTERS
    htmlBaseUrl(url: string, base: string): string;
    markdown(text: string | Nil): string;
    normalizeImageUrl: typeof normalizeImageUrl;
    render_block_liquid<T extends Blocks[number]>(blocks: readonly T[] | Nil): T[];
    renderContent(content: string, syntax: "md"): string;
    renderFile(path: string, data?: object): string;
    snippet_blocks(name: string, language?: string): Blocks;
    snippet_data(name: string, language?: string): { blocks?: Blocks };
    transformWithHtmlBase(html: string, base: string, pageUrl: string): string;
    url(path: string): string;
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
