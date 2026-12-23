import type { navigationLinks } from "#collections/navigation.js";
import type altTagsLookup from "#data/altTagsLookup.js";
import type config from "#data/config.js";
import type eleventyComputed from "#data/eleventyComputed.js";
import type encryptKey from "#data/encryptKey.js";
import type fonts from "#data/fonts.json";
import type footerColumns from "#data/footerColumns.js";
import type headerDecorations from "#data/header-decorations.json";
import type headingDecorations from "#data/heading-decorations.json";
import type lineStyles from "#data/line-styles.json";
import type listItemFields from "#data/listItemFields.js";
import type production from "#data/production.js";
import type strings from "#data/strings.js";
import type textDecoration from "#data/text-decoration.json";
import type themeSource from "#data/themeSource.js";
import type {
  BaseItemData,
  EleventyCollectionItem,
  EleventyComputedData,
  GuideCategoryCollectionItem,
  NewsCollectionItem,
  ProductCollectionItem,
  ReviewCollectionItem,
} from "#lib/types/eleventy.js";
import type { NavigationEntry } from "#lib/types/navigation.js";
import type { Language } from "#lib/types/utils.js";
import type { ColumnLayout } from "#utils/block-columns.js";
import type { buildDocsReferences } from "#utils/docs-references.js";
import type { buildSocialMeta } from "#utils/schema-helper.js";

export type { NavigationEntry };

export type Blocks = { type: string; dark?: boolean; compact?: boolean }[];

// Eleventy's generic item data allows arbitrary frontmatter. A list card
// only sees the common fields and the optional news and product details.
export type Item = Omit<EleventyCollectionItem, "data"> & {
  data: BaseItemData & Pick<EleventyComputedData, "date" | "quote_item">;
};

// The engine supplies the source path, resolved date and rendered body on
// collection entries, in addition to the fields used by collection filters.
type Rendered<T> = T & {
  inputPath: string;
  date: Date;
  content: string;
  data: { blocks?: Blocks };
};

export type Review = Rendered<ReviewCollectionItem>;

export type ItemCollections = {
  all: Rendered<Item>[];
  pages: Rendered<Item>[];
  products: Rendered<ProductCollectionItem>[];
  news: Rendered<NewsCollectionItem>[];
  reviews: Review[];
  "guide-categories": Rendered<GuideCategoryCollectionItem & {
    data: { icon?: string };
  }>[];
  "guide-pages": Rendered<Item & {
    data: { "guide-category"?: string; property?: string };
  }>[];
};

type PageFields = Pick<
  EleventyComputedData,
  | "page"
  | "site"
  | "meta_title"
  | "layout"
  | "quote_item"
  | "property"
  | "gallery"
>;

type ComputedFields = Required<Pick<
  EleventyComputedData,
  "languages" | "translations"
>> & {
  description: ReturnType<typeof eleventyComputed.description>;
  faqs: ReturnType<typeof eleventyComputed.faqs>;
  order: ReturnType<typeof eleventyComputed.order>;
  thumbnail: ReturnType<typeof eleventyComputed.thumbnail>;
  pagefind_body: ReturnType<typeof eleventyComputed.pagefind_body>;
  pageLanguage: Language;
  pageTranslation: NonNullable<EleventyComputedData["translations"]>[number] | null;
  meta: ReturnType<typeof eleventyComputed.meta>;
  socialMeta: ReturnType<typeof buildSocialMeta>;
};

// The engine evaluates data factories and exposes their results alongside
// plain JS and JSON exports under the corresponding file names.
type LoadedData<Files> = {
  [K in keyof Files]: Files[K] extends () => infer Value ? Awaited<Value> : Files[K];
};

type DataFiles = LoadedData<{
  config: typeof config;
  encryptKey: typeof encryptKey;
  footerColumns: typeof footerColumns;
  listItemFields: typeof listItemFields;
  production: typeof production;
  strings: typeof strings;
  altTagsLookup: typeof altTagsLookup;
  fonts: typeof fonts;
  "header-decorations": typeof headerDecorations;
  "heading-decorations": typeof headingDecorations;
  "line-styles": typeof lineStyles;
  "text-decoration": typeof textDecoration;
  themeSource: typeof themeSource;
}>;

type BuiltInCustomCollections = {
  images: string[];
  docsReferences: ReturnType<typeof buildDocsReferences>;
  navigationLinks: ReturnType<typeof navigationLinks>;
};

type BuiltInCollections = ItemCollections & BuiltInCustomCollections;

// Arbitrary addCollection() callbacks can return arrays, records, or custom
// objects without running site config; keep them distinct from tag arrays.
type CustomCollection = readonly unknown[] | { readonly [key: string]: unknown };

export type ProjectCollections<
  TagNames extends string = keyof ItemCollections,
  CustomNames extends string = keyof BuiltInCustomCollections,
> = {
  [K in TagNames | CustomNames]: K extends keyof BuiltInCollections
    ? BuiltInCollections[K]
    : K extends CustomNames
      ? CustomCollection
      : Rendered<Item>[];
};

export type ItemCollectionNames<
  TagNames extends string = keyof ItemCollections,
  CustomNames extends string = keyof BuiltInCustomCollections,
> =
  | Extract<TagNames | CustomNames, keyof ItemCollections>
  | Exclude<TagNames, keyof BuiltInCollections | CustomNames>;

export type Globals<
  TagNames extends string = keyof ItemCollections,
  CustomNames extends string = keyof BuiltInCustomCollections,
> = Omit<BaseItemData, keyof ComputedFields> & PageFields & ComputedFields & DataFiles & {
  pathPrefix: string;
  blockLayouts: Record<string, ColumnLayout | string>;
  collections: ProjectCollections<TagNames, CustomNames>;
  navigationParent?: string | null;
  no_navigation?: boolean;
  no_breadcrumbs?: boolean;
  "guide-category"?: string;
  author?: string;
  content: string;
  blocks?: Blocks;
  _media_loading?: "eager" | "lazy";
};
