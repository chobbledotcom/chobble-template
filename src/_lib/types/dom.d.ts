/**
 * DOM utility types
 *
 * Types for DOM manipulation and element creation utilities.
 */

/**
 * Attributes that can be set on an element
 */
export type ElementAttributes = Record<string, string | null>;

/**
 * Valid children for element creation
 */
export type ElementChildren = string | Element | Element[];

/**
 * Happy-DOM types (re-exported for server-side DOM transforms)
 */
export type {
  Document as HappyDOMDocument,
  Element as HappyDOMElement,
  HTMLElement as HappyDOMHTMLElement,
  Node as HappyDOMNode,
  Text as HappyDOMText,
  TreeWalker as HappyDOMTreeWalker,
  Window as HappyDOMWindow,
} from 'happy-dom';

/**
 * DOM wrapper with window and serialization
 */
export type DOM = {
  window: import('happy-dom').Window;
  serialize: () => string;
};
