type Fields = Record<string, any>;

/** Read YAML or JSON metadata without evaluating template code. */
export function parseFrontMatter(source: string): { content: string; data: Fields };
export function stringifyFrontMatter(content: string, data: Fields): string;
