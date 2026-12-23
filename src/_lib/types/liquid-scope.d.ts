import type { EleventyPageData, QuoteItem } from "#lib/types/eleventy.js";
import type {
  Blocks,
  Globals,
  Item,
  ItemCollectionNames,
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

type IncludeName<P> =
  P extends `./${infer Name}` ? IncludeName<Name> :
  P extends `_includes/${infer Name}` | `../_includes/${infer Name}` ? Name : P;

export type Includes<S extends Shared, Paths extends string> = {
  [P in Paths]: IncludeName<P> extends keyof Inputs<S> ? Inputs<S>[IncludeName<P>] : unknown;
};

// Embedded figures pass individual fields instead of the outer split block.
type BlockScope<B, TagNames extends string, CustomNames extends string> = {
  block: B extends { collection: string }
    ? B & { collection: ItemCollectionNames<TagNames, CustomNames> }
    : B;
} & (B extends { type: "code-block" } ? Partial<CodeArgs> :
  B extends { type: "icon-links"; items: infer Links } ? { items?: Links } :
  B extends { type: "contact-form" } ? FormArgs : unknown);

type PageInputs = {
  "_layouts/base.html": { layout: string; content: string };
  "utils/redirects.html": { redirect: { from: string; to: string } };
};

// Only object branches inherit sibling fields. A page, alias or computed
// value can replace a leaf without intersecting it with its previous type.
type Overlay<Base, Value> =
  Base extends readonly unknown[] ? Value :
  Value extends readonly unknown[] ? Value :
  [Base, Value] extends [object, object] ? Omit<Base, keyof Value> & {
    [K in keyof Value]: K extends keyof Base ? Overlay<NonNullable<Base[K]>, Value[K]> : Value[K];
  } : Value;

// The mapper passes the engine's pathParts, including quoted keys and indices.
type Path = readonly string[];
type Lookup<Data, Key extends string> =
  Key extends keyof Data ? Data[Key] :
  Key extends `${infer Index extends number}` ? Index extends keyof Data ? Data[Index] : unknown :
  unknown;

type ReadPath<Data, Parts extends Path> =
  Parts extends readonly [infer Key extends string, ...infer Rest extends Path]
    ? ReadPath<Lookup<Data, Key>, Rest>
    : Data;

// Preserve authored array positions without treating text and numeric
// fields as constants. Pagination still needs its literal size and source.
type Authored<T, Computed extends boolean = false> =
  T extends string ? string : T extends number ? number : T extends boolean ? boolean :
  T extends object ? {
    -readonly [K in keyof T]: K extends "type" | "kind"
      ? Computed extends true
        ? T[K] extends `${string}{${"{" | "%"}${string}` ? string : T[K]
        : T[K]
      : Authored<T[K], Computed>
  } : T;

type PageData<
  F,
  TagNames extends string,
  CustomNames extends string,
> = Overlay<Globals<TagNames, CustomNames>, {
  [K in keyof F]: K extends "pagination" ? F[K] : Authored<F[K]>;
}>;

// Appending preserves the tuple. A sparse write must not instantiate a
// tuple proportional to the (potentially very large) requested index.
type ExtendIndex<Base extends readonly unknown[], Key extends string, Entry> =
  Key extends `${Base["length"]}` ? [...Base, Entry] :
  [...Base, ...(Entry | undefined)[]] & { [K in Key]: Entry };

type WriteIndex<Base extends readonly unknown[], Key extends string, Rest extends Path, Value> =
  Key extends keyof Base
    ? { [I in keyof Base]: I extends Key ? WritePath<Rest, Value, Base[I]> : Base[I] }
    : ExtendIndex<Base, Key, WritePath<Rest, Value>>;

type WriteProperty<Base, Key extends string, Rest extends Path, Value> =
  (Base extends object ? Omit<Base, Key> : unknown) &
  { [K in Key]: WritePath<Rest, Value, Lookup<Base, K>> };

// An indexed write changes a field of the existing element. Only assigning
// an array to the leaf itself replaces the entire array.
type WritePath<Parts extends Path, Value, Base = unknown> =
  Parts extends readonly [infer Key extends string, ...infer Rest extends Path]
    ? Base extends readonly unknown[] ? WriteIndex<Base, Key, Rest, Value>
      : Base extends object ? WriteProperty<Base, Key, Rest, Value>
      : Key extends `-${string}` ? WriteProperty<Base, Key, Rest, Value>
      : Key extends `${bigint}` ? ExtendIndex<[], Key, WritePath<Rest, Value>>
      : WriteProperty<Base, Key, Rest, Value>
    : Value;

// getData checks for a literal own key before traversing the path. Pagination
// precedes computed fields, so neither an alias nor a computed result is a source.
type Source<Data, Parts extends Path> = (
  Data extends { pagination: { data: infer Key extends keyof Data } } ? Data[Key] : ReadPath<Data, Parts>
) extends infer Items extends readonly unknown[] ? Items : unknown;

export type PaginationSource<
  FrontMatter,
  SourcePath extends Path,
  TagNames extends string = never,
  CustomNames extends string = never,
> = Source<PageData<FrontMatter, TagNames, CustomNames>, SourcePath>;

// A loop binding or alias can refer to any authored row. Keep the tuple
// intact for indexed reads, which know exactly which fields are present.
type RowKeys<V> = V extends Record<string, unknown> ? keyof V : never;
type RowField<V, K extends PropertyKey> = V extends unknown ? K extends keyof V ? V[K] : never : never;
type Row<V, Alternatives = V> =
  V extends Record<string, unknown>
    ? { [K in keyof V]: Row<V[K], RowField<Alternatives, K>> } &
      { [K in Exclude<RowKeys<Alternatives>, keyof V>]?: never }
    : V;
// Keep named, homogeneous element types intact, including in diagnostics.
type HasAlternatives<V, All = V> = V extends unknown ? [All] extends [V] ? false : true : never;
export type ArrayEntry<T extends readonly unknown[]> =
  true extends HasAlternatives<T[number]> ? Row<T[number]> : T[number];

type PageItem<Data, Parts extends Path> =
  Source<Data, Parts> extends infer Rows extends readonly unknown[] ? ArrayEntry<Rows> : unknown;

type Pagination<Data, Item, Size, Alias extends Path, Page = Size extends 1 ? Item : Item[],
  Variant = Overlay<Data, { pagination: { items: Item[]; pages: Page[]; pageNumber: number } }>
> = Alias extends readonly [] ? Variant : WritePath<Alias, Page, Variant>;

type Paginated<Data, SourcePath extends Path, AliasPath extends Path> =
  Data extends { pagination: { size: infer Size } }
    ? Pagination<Data, PageItem<Data, SourcePath>, Size, AliasPath>
    : Data;

// Keep the YAML key path distinct from the output path parsed by setData.
// Excluding the current definition leaves its original value in Data.
type Definition = { key: string; source: Path; target: Path };

type WithComputed<Data, Fields extends Definition[], Self extends string, Source> =
  Fields extends [infer Field extends Definition, ...infer Rest extends Definition[]]
    ? WithComputed<
        Field["key"] extends Self ? Data :
          WritePath<Field["target"], ReadPath<Source, Field["source"]>, Data>,
        Rest, Self, Source
      >
    : Data;

type TemplateInputs<P extends string, I> =
  P extends `_includes/${infer Name extends keyof I & string}` ? I[Name] :
  P extends keyof PageInputs ? PageInputs[P] : unknown;

export type Scope<
  P extends string, I, B, FrontMatter,
  SourcePath extends Path, AliasPath extends Path, Fields extends Definition[], Self extends string,
  TagNames extends string = never, CustomNames extends string = never,
> = WithComputed<Paginated<PageData<FrontMatter, TagNames, CustomNames>, SourcePath, AliasPath>,
      Fields, Self, Authored<Lookup<FrontMatter, "eleventyComputed">, true>> &
  ([B] extends [never] ? TemplateInputs<P, I> : BlockScope<B, TagNames, CustomNames>);
