/**
 * Content types
 *
 * Re-exports from PagesCMS-generated types with shorter names,
 * plus additional product/cart types.
 */

import type { PagesCMSEleventyNavigation } from '../../../.pages.yml';

export type {
  PagesCMSFaq, PagesCMSFaq as Faq,
  PagesCMSOption, PagesCMSOption as Option,
  PagesCMSFilterAttribute, PagesCMSFilterAttribute as FilterAttribute,
  PagesCMSOpeningTime, PagesCMSOpeningTime as OpeningTime,
  PagesCMSEleventyNavigation,
  PagesCMSSocial as Social,
  PagesCMSOrganization as Organization,
  PagesCMSImage, PagesCMSImage as Image,
  PagesCMSBlock as Block,
} from '../../../.pages.yml';

/** Menu options available in front matter in addition to the CMS fields. */
export type EleventyNav = PagesCMSEleventyNavigation & {
  parent?: string;
  title?: string;
  pinned?: boolean;
};
