// Adapted from @quasibit/eleventy-plugin-schema 1.14.0 (MIT, LICENSE).
/** @typedef {import("#lib/types/schema.d.ts").PageSchema} PageSchema */

/** @param {PageSchema["organization"]["logo"]} logo */
const schemaLogo = (logo) =>
  typeof logo === "object" && logo
    ? {
        "@type": "ImageObject",
        url: logo.src,
        width: logo.width,
        height: logo.height,
      }
    : logo;

/** @param {PageSchema["organization"]} org */
export const organizationNode = (org) => ({
  "@type": "Organization",
  "@id": `${org.url}#organization`,
  name: org.name,
  description: org.description,
  url: org.url,
  address: org.address && { "@type": "PostalAddress", ...org.address },
  contactPoint: org.contactPoint?.map((point) => ({
    "@type": "ContactPoint",
    ...point,
  })),
  foundingDate: org.foundingDate,
  legalName: org.legalName,
  logo: schemaLogo(org.logo),
  founders: org.founders.map(({ name }) => ({ "@type": "Person", name })),
  sameAs: org.sameAs,
});

/** @param {PageSchema} meta @param {string[]} tags */
export const pageNode = (meta, tags) => {
  const post = tags.includes("news");
  return {
    "@type": post ? "BlogPosting" : "WebPage",
    mainEntityOfPage: { "@type": "WebPage", "@id": meta.url },
    url: meta.url,
    isPartOf: { "@id": `${meta.site.url}#website` },
    headline: meta.title,
    description: meta.description,
    image: meta.image?.src,
    inLanguage: meta.language,
    publisher: {
      "@type": "Organization",
      name: meta.site.name,
      url: `${meta.site.url}#organization`,
      logo: schemaLogo(meta.site.logo),
    },
    ...(post && {
      author: { "@type": "Person", name: meta.author?.name },
      keywords: tags.join(","),
      datePublished: meta.published,
    }),
  };
};

/** @param {NonNullable<PageSchema["breadcrumbs"]>} breadcrumbs */
export const breadcrumbNode = (breadcrumbs) => ({
  "@type": "BreadcrumbList",
  itemListElement: breadcrumbs.map(({ position, url, name }) => ({
    "@type": "ListItem",
    position,
    item: { "@id": url, name },
  })),
});

/** @param {NonNullable<PageSchema["faq"]>} faq */
export const faqNode = (faq) => ({
  "@type": "FAQPage",
  mainEntity: faq.map(({ question, answer }) => ({
    "@type": "Question",
    name: question,
    acceptedAnswer: { "@type": "Answer", text: answer },
  })),
});
