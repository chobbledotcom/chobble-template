/**
 * Schema.org types
 *
 * Types for generating structured data (JSON-LD).
 */

import type {
  PagesCMSFaq,
  PagesCMSOrganization,
  PagesCMSOrganizationFounder,
} from '../../../.pages.yml';

type Logo = { src: string; width: number; height: number };

/** Metadata after site defaults, language and breadcrumbs are resolved. */
export type PageSchema = SchemaOrgMeta & {
  site: { name: string; url: string; description?: string; logo?: Logo };
  language: string;
  organization: PagesCMSOrganization & {
    name: string;
    url: string;
    logo?: string | Logo;
    founders: PagesCMSOrganizationFounder[];
    sameAs: string[];
  };
};

/**
 * Schema.org metadata for a page
 */
export type SchemaOrgMeta = {
  url?: string;
  title?: string;
  description?: string;
  image?: { src: string };
  faq?: PagesCMSFaq[];
  breadcrumbs?: Array<{ name: string; url: string; position: number }>;
  name?: string;
  brand?: string;
  offers?: Record<string, unknown>;
  reviews?: Record<string, unknown>[];
  rating?: Record<string, unknown>;
  published?: string;
  author?: Record<string, unknown>;
  organization?: Record<string, unknown>;
};
