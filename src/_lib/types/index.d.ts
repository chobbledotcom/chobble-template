/**
 * Chobble Template Type Definitions
 *
 * Central export for all type definitions.
 * Import from '#lib/types' to access any type.
 */

// =============================================================================
// Configuration Types
// =============================================================================
export type { ScreenshotConfig, SiteConfig, SiteInfo } from './config.d.ts';
export type { PagesCMSFaq as Faq } from '../../../.pages.yml';

// =============================================================================
// Eleventy Types
// =============================================================================

/** Configuration shared by the local engine and site configurators. */
export type { default as UserConfig } from "@chobble/engine/UserConfig";

export type {
  // Page data
  EleventyNav,
  EleventyPageData,
  EleventyComputedData,
  EleventyCollectionApi,

  // Base types
  BaseItemData,

  // Specific item data types
  ProductItemData,
  ProductOption,
  QuoteItem,
  CategoryItemData,
  EventItemData,
  ReviewItemData,
  PropertyItemData,
  LocationItemData,
  TeamItemData,
  NewsItemData,
  MenuItemData,
  MenuCategoryItemData,

  // Specific collection item types (preferred for type safety)
  ProductCollectionItem,
  CategoryCollectionItem,
  EventCollectionItem,
  ReviewCollectionItem,
  PropertyCollectionItem,
  LocationCollectionItem,
  TeamCollectionItem,
  NewsCollectionItem,
  MenuItemCollectionItem,
  MenuCategoryCollectionItem,

  // Generic collection types
  EleventyCollectionItemData,
  EleventyCollectionItem,
} from './eleventy.d.ts';

// =============================================================================
// Media/Image Types
// =============================================================================
export type {
  ImageProps,
  ComputeImageProps,
  ImageTransformOptions,
  ProcessImageFn,
} from './media.d.ts';

// =============================================================================
// DOM Types
// =============================================================================
export type {
  ElementAttributes,
  ElementChildren,
  HappyDOMDocument,
  HappyDOMElement,
  HappyDOMHTMLElement,
  HappyDOMNode,
  HappyDOMText,
  HappyDOMTreeWalker,
  HappyDOMWindow,
  DOM,
} from './dom.d.ts';

// =============================================================================
// Schema.org Types
// =============================================================================
export type { SchemaOrgMeta } from './schema.d.ts';

// =============================================================================
// Utility Types
// =============================================================================
export type { Language, MemoizeOptions } from './utils.d.ts';

// =============================================================================
// HTML Tokenizer Types
// =============================================================================
export type {
  HtmlAttribute,
  CharsToken,
  CommentToken,
  StartTagToken,
  EndTagToken,
  DoctypeToken,
  HtmlToken,
  HtmlTokenType,
  TokenTransformFn,
} from './html-tokenizer.d.ts';
