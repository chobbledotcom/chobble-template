/**
 * Content types
 *
 * Re-exports from PagesCMS-generated types with shorter names,
 * plus additional product/cart types.
 */

// Re-export PagesCMS types with shorter names
export type { PagesCMSFaq as Faq } from './pages-cms-generated.d.ts';
export type { PagesCMSOption as Option } from './pages-cms-generated.d.ts';
export type { PagesCMSFilterAttribute as FilterAttribute } from './pages-cms-generated.d.ts';
export type { PagesCMSOpeningTime as OpeningTime } from './pages-cms-generated.d.ts';
/** Menu options available in front matter in addition to the CMS fields. */
export type EleventyNav = import('./pages-cms-generated.d.ts').PagesCMSEleventyNavigation & {
  parent?: string;
  title?: string;
  pinned?: boolean;
};
export type { PagesCMSSocial as Social } from './pages-cms-generated.d.ts';
export type { PagesCMSOrganization as Organization } from './pages-cms-generated.d.ts';
export type { PagesCMSImage as Image } from './pages-cms-generated.d.ts';
export type { PagesCMSBlock as Block } from './pages-cms-generated.d.ts';

// Also export with PagesCMS prefix for explicit use
export type { PagesCMSEleventyNavigation } from './pages-cms-generated.d.ts';
export type { PagesCMSImage } from './pages-cms-generated.d.ts';
export type { PagesCMSOption } from './pages-cms-generated.d.ts';
export type { PagesCMSFaq } from './pages-cms-generated.d.ts';
export type { PagesCMSFilterAttribute } from './pages-cms-generated.d.ts';
export type { PagesCMSOpeningTime } from './pages-cms-generated.d.ts';
