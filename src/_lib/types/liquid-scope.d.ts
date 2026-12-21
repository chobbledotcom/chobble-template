import type { SiteConfig } from "#lib/types/config.js";
import type {
  BaseItemData,
  EleventyCollectionItem,
  EleventyComputedData,
  EleventyPageData,
  GuideCategoryCollectionItem,
  NewsCollectionItem,
  ProductCollectionItem,
  QuoteItem,
  ReviewCollectionItem,
} from "#lib/types/eleventy.js";
import type { Language } from "#lib/types/utils.js";

/** A string alternative has none of the object's keys, but Liquid can test them. */
export type PipeDelimited<T> = T | (string & { [K in keyof T]?: never });

// Eleventy's generic item data allows arbitrary frontmatter. Expose only
// declared fields so a misspelling in a template is a property error.
type Item = Omit<EleventyCollectionItem, "data"> & { data: BaseItemData };
type ItemCollections = {
  all: Item[];
  pages: Item[];
  products: ProductCollectionItem[];
  news: NewsCollectionItem[];
  reviews: ReviewCollectionItem[];
  "guide-categories": (GuideCategoryCollectionItem & {
    data: { icon?: string };
  })[];
  "guide-pages": (Item & {
    data: { "guide-category"?: string; property?: string };
  })[];
};

type Blocks = { type: string }[];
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
  | "description"
  | "layout"
  | "languages"
  | "quote_item"
  | "property"
>;

type Globals = BaseItemData & PageFields & {
  config: SiteConfig;
  collections: ItemCollections & {
    images: string[];
    docsReferences: DocReference[];
  };
  blocks?: Blocks;
  pageLanguage: Language;
  "guide-category"?: string;
  author?: string;
  _media_loading?: "lazy";
};

// An embedded figure passes its contents directly and hides the outer block.
type CodeArgs = { filename?: string; code: string; language?: string };
type FormArgs = { quote?: boolean };
type Inherited<B> =
  B extends { type: "code-block" } ? Partial<CodeArgs> :
  B extends { type: "icon-links"; items: infer Links } ? { items?: Links } :
  B extends { type: "contact-form" } ? FormArgs : unknown;

export type Scope<B> = Globals & Inherited<B> & {
  // Only item collections can be selected by a collection-driven block.
  block: B extends { collection: string }
    ? B & { collection: keyof ItemCollections }
    : B;
};

type BlockArg<Type extends string> = { block: { type: Type } };
type Background = "image-background" | "video-background";
type Video = { video_id: string; name: string };
type NoArgs = Record<string, never>;

/** Explicit Liquid include arguments. An omitted override inherits the caller's value. */
type IncludeArgs<FormField, Links> = {
  "add-to-quote-button.html": { quote: QuoteItem };
  "gallery-full-size-images.html": { gallery: string[] };
  "get-alt-text.html": { image?: string; fallback?: string };
  "item-title.html": { name?: string; subtitle?: string };
  "items.html": {
    items: Item[];
    horizontal?: boolean;
    masonry?: boolean;
    reviews?: boolean;
    image_aspect_ratio?: string;
  };
  "post-meta-author.html": { author?: string };
  "post-meta-date.html": { page?: EleventyPageData };
  "quote-summary.html": NoArgs;
  "slider-nav.html": NoArgs;
  "design-system/block-content-button.html": { block?: { content?: string } };
  "design-system/block-intro.html": { block?: false | { intro_content?: string } };
  "design-system/blocks.html": { blocks: Blocks };
  "design-system/blocks/code-block.html": BlockArg<"code-block"> | ({ block: false } & CodeArgs);
  "design-system/blocks/contact-form.html": BlockArg<"contact-form" | "quote-form"> & FormArgs;
  "design-system/blocks/icon-links.html": BlockArg<"icon-links"> | { block: false; items: Links };
  "design-system/blocks/markdown.html": { block?: { content: string } };
  "design-system/button.html": {
    text: string;
    href: string;
    variant: string;
    btn_size?: string;
    download?: boolean;
  };
  "design-system/form-field.html": { field: FormField };
  "design-system/hero-content.html": BlockArg<"hero" | Background>;
  "design-system/icon.html": { icon: string };
  "design-system/icon-badge.html": { icon: string; label?: string };
  "design-system/media-background-overlay.html": BlockArg<Background>;
  "design-system/render-items-block.html": BlockArg<"items" | "items-array"> & {
    blockItems?: Item[];
    image_aspect_ratio?: string;
  };
  "design-system/split-article.html": { block?: { content?: string } };
  "design-system/split-figcaption.html": { block?: { figure_caption?: string } };
  "design-system/split-ratio-class.html": { block?: { ratio: string } };
  "design-system/video-facade.html": Video & { thumbnail_url?: string };
  "design-system/video-iframe.html": Video & { mode?: "click" | "autoplay" | "background" };
};

export type Includes<FormField, Links> = {
  [Name in keyof IncludeArgs<FormField, Links>]: (args: IncludeArgs<FormField, Links>[Name]) => void;
};
