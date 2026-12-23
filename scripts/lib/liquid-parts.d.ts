export type Target = "Image" | "Thumbnail" | "Download" | "Snippet" | "Include" | "RenderFile" | "Category" | "Item" | "Collection" | "Layout";
export type Targets = Record<Target, string> & {
  embedded: string;
  paths: ReadonlySet<string>;
  inputPrefix: string;
  excluded: string[];
  tagCollections: string;
  customCollections: string;
};

export type Span = {
  text: string;
  start: number;
  length: number;
  kind: 0 | 1;
  target?: Target;
};

export type Offset = (index: number) => number;
export type Fragment = { content: string; offset: Offset; block: boolean; field?: string };
export type Part = string | Span | Part[] | { parts: Part; offset: Offset };
