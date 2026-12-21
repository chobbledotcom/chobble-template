import type { EleventyPageData, QuoteItem } from "#lib/types/eleventy.js";
import type {
  Blocks,
  Globals,
  Item,
  ItemCollections,
  NavigationEntry,
  Review,
} from "#lib/types/liquid-globals.js";

/** A string alternative has none of the object's keys, but Liquid can test them. */
export type PipeDelimited<T> = T | (string & { [K in keyof T]?: never });

type CodeArgs = { filename?: string; code: string; language?: string };
type FormArgs = { quote?: boolean };
type BlockArg<Type extends string> = { block: { type: Type } };
type Background = "image-background" | "video-background";
type Video = { video_id: string; name: string };
type Thumbnail = { image_aspect_ratio?: string };
type ListItem = { item: Item };
type Cards = Thumbnail & { horizontal?: boolean; masonry?: boolean } & (
  | { reviews: true; items: Review[] }
  | { reviews?: false; items: Item[] }
);
type Control = { id: string; label: string; type?: string; step?: number | string };

/** Fields shared between block schemas and the partials they call. */
type Shared = {
  formField: object;
  links: object[];
  hero: object;
  split: object;
  items: object;
};

/** Required names may be explicit parameters or inherited from the caller. */
type Inputs<S extends Shared> = {
  "add-to-quote-button.html": { quote: QuoteItem };
  "gallery-full-size-images.html": { gallery: string[] };
  "get-alt-text.html": { image: string; fallback?: string };
  "hashtag-text.html": { text: string };
  "item-title.html": { name?: string; subtitle?: string };
  "items.html": Cards;
  "language-switcher.html": { placement: "header" | "footer" };
  "list-item.html": ListItem & Thumbnail;
  "list-item-date.html": ListItem;
  "list-item-link.html": ListItem;
  "list-item-subtitle.html": ListItem;
  "list-item-thumbnail.html": ListItem & Thumbnail;
  "navigation-items.html": {
    entries: NavigationEntry[];
    nested: boolean;
    anchoredUrl: string;
    activeKey: string | null | undefined;
  };
  "news-post-gallery.html": { gallery?: string[] };
  "post-meta-author.html": { author?: string };
  "post-meta-date.html": { page?: EleventyPageData };
  "quote-summary.html": { block: { content?: string } };
  "redirect-page.html": { redirect_url: string };
  "review-list-item.html": { review: Review };
  "search-box.html": { placeholder?: string; button_icon?: string };
  "form/field.html": Control & {
    options?: { value: string; label: string }[];
    placeholder?: string;
    readonly?: boolean;
    help?: string;
  };
  "form/scoped-border.html": { scope?: string; label?: string };
  "form/scoped-colors.html": { scope: string };
  "form/scoped-field.html": Control & { scope: string };
  "design-system/block-content-button.html": { block: Pick<S["split"], Extract<"content" | "button", keyof S["split"]>> };
  "design-system/block-intro.html": { block: { intro_content?: string } };
  "design-system/blocks.html": { blocks: Blocks };
  "design-system/blocks/code-block.html": BlockArg<"code-block"> | ({ block: false } & CodeArgs);
  "design-system/blocks/contact-form.html": BlockArg<"contact-form" | "quote-form"> & FormArgs;
  "design-system/blocks/icon-links.html": BlockArg<"icon-links"> | { block: false; items: S["links"] };
  "design-system/blocks/markdown.html": { block: { content?: string } };
  "design-system/button.html": {
    text: string;
    href: string;
    variant: string;
    btn_size?: string;
    download?: boolean;
  };
  "design-system/form-field.html": { field: S["formField"] };
  "design-system/hero-content.html": BlockArg<"hero" | Background> & { block: S["hero"] };
  "design-system/icon.html": { icon: string };
  "design-system/icon-badge.html": { icon: string; label?: string };
  "design-system/media-background-overlay.html": BlockArg<Background> & { block: S["hero"] };
  "design-system/render-block.html": { block: Blocks[number] };
  "design-system/render-full-width-block.html": { block: Blocks[number] };
  "design-system/render-items-block.html": BlockArg<"items" | "items-array"> & Thumbnail & {
    block: S["items"];
    blockItems: Item[];
  };
  "design-system/split-article.html": { block: S["split"] };
  "design-system/split-figcaption.html": { block: { figure_caption?: string } };
  "design-system/split-ratio-class.html": { block: { ratio: string } };
  "design-system/video-facade.html": Video & { thumbnail_url?: string };
  "design-system/video-iframe.html": Video & { mode?: "click" | "autoplay" | "background" };
};

/** Only files present in the include directory are valid static targets. */
export type Includes<S extends Shared, Paths extends string> = {
  [P in Paths]: P extends keyof Inputs<S> ? Inputs<S>[P] : unknown;
};

// Embedded figures pass individual fields instead of the outer split block.
type BlockScope<B> = {
  block: B extends { collection: string } ? B & { collection: keyof ItemCollections } : B;
} & (B extends { type: "code-block" } ? Partial<CodeArgs> :
  B extends { type: "icon-links"; items: infer Links } ? { items?: Links } :
  B extends { type: "contact-form" } ? FormArgs : unknown);

type PageInputs = {
  "_layouts/base.html": { layout: string; content: string };
  "utils/redirects.html": { redirect: { from: string; to: string } };
};

export type Scope<P extends string, I, B, FrontMatter> =
  Omit<Globals, keyof FrontMatter> & FrontMatter & (
    [B] extends [never]
      ? P extends keyof I ? I[P] : P extends keyof PageInputs ? PageInputs[P] : unknown
      : BlockScope<B>
  );
