export type Span = {
  text: string;
  start: number;
  length: number;
  kind: 0 | 1;
};

export type Offset = (index: number) => number;
export type Fragment = { content: string; offset: Offset; block: boolean; field?: string };
export type Part = string | Span | Part[] | { parts: Part; offset: Offset };
