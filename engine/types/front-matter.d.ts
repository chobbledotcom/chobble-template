type Fields = Record<string, unknown>;

/** Preserve the original header text for tools that need source locations. */
export function splitFrontMatter(source: string): { content: string; header?: string; language?: string };

/** Allow a source-aware YAML reader without changing language or root validation. */
export function parseFrontMatterData(language: string | undefined, header: string | undefined, readYaml?: (header: string) => unknown): Fields;

/** Read YAML or JSON metadata without evaluating template code. */
export function parseFrontMatter(source: string): { content: string; data: Fields };
export function stringifyFrontMatter(content: string, data: Fields): string;
