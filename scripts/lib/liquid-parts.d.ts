export type Span = {
  text: string;
  start: number;
  length: number;
  kind: 0 | 1;
};

export type Part = string | Span | Part[];
