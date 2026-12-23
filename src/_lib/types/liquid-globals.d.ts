import type altTagsLookup from "#data/altTagsLookup.js";
import type fonts from "#data/fonts.json";
import type headerDecorations from "#data/header-decorations.json";
import type headingDecorations from "#data/heading-decorations.json";
import type lineStyles from "#data/line-styles.json";
import type strings from "#data/strings.js";
import type textDecoration from "#data/text-decoration.json";
import type themeSource from "#data/themeSource.js";
import type { SiteConfig } from "#lib/types/config.js";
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
import type { SchemaOrgMeta } from "#lib/types/schema.js";
import type { Language } from "#lib/types/utils.js";
import type { ColumnLayout } from "#utils/block-columns.js";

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

type DocReference = {
  slug: string;
  name: string;
  subtitle: string;
  category: string;
  blocks: Blocks;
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

type SocialMeta = {
  title: string | undefined;
  description?: string;
  url: string;
  image?: string;
  type: "article" | "website";
};

type ComputedFields = Required<Pick<
  EleventyComputedData,
  "description" | "faqs" | "order" | "languages" | "translations"
>> & {
  thumbnail: string | null;
  pagefind_body: boolean;
  pageLanguage: Language;
  pageTranslation: NonNullable<EleventyComputedData["translations"]>[number] | null;
  meta?: SchemaOrgMeta;
  socialMeta: SocialMeta;
};

// The engine evaluates data factories and exposes their results alongside
// plain JS and JSON exports under the corresponding file names.
type LoadedData<Files> = {
  [K in keyof Files]: Files[K] extends () => infer Value ? Awaited<Value> : Files[K];
};

type DataFiles = LoadedData<{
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
  docsReferences: DocReference[];
  navigationLinks: {
    hasSearch: boolean;
    menus: Record<string, NavigationEntry[] | undefined>;
  };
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
  config: SiteConfig;
  pathPrefix: string;
  production: boolean;
  encryptKey: string;
  footerColumns: SiteConfig["footer_columns"];
  listItemFields: SiteConfig["list_item_fields"];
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
