type Fields = Record<string, any>;

/** Preserve the original header text for tools that need source locations. */
export function splitFrontMatter(source: string): { content: string; header?: string; language?: string };

/** Read YAML or JSON metadata without evaluating template code. */
export function parseFrontMatter(source: string): { content: string; data: Fields };
export function stringifyFrontMatter(content: string, data: Fields): string;
