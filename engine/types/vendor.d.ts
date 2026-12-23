declare module "markdown-it" {
  export interface MarkdownToken {
    type: string;
    content: string;
    children: MarkdownToken[] | null;
  }
  interface MarkdownRuleState {
    parentType: string;
    listIndent: number;
  }
  type MarkdownBlockRuleFn = (
    state: MarkdownRuleState,
    startLine: number,
    endLine: number,
    silent: boolean,
  ) => boolean;
  interface MarkdownRuleEntry {
    fn: MarkdownBlockRuleFn;
    alt: string[];
  }
  interface MarkdownItOptions {
    html?: boolean;
    breaks?: boolean;
    linkify?: boolean;
    [key: string]: unknown;
  }
  interface MarkdownIt {
    core: {
      ruler: {
        after(
          afterName: string,
          ruleName: string,
          fn: (state: { tokens: MarkdownToken[] }) => void,
        ): void;
      };
    };
    block: {
      ruler: {
        __rules__: MarkdownRuleEntry[];
        __find__(name: string): number;
        at(
          name: string,
          fn: MarkdownBlockRuleFn,
          options?: { alt?: string[] },
        ): void;
      };
    };
    render(src: string, env?: Record<string, unknown>): string;
    disable(rules: string | readonly string[], ignoreInvalid?: boolean): MarkdownIt;
  }
  const MarkdownIt: {
    new (options?: MarkdownItOptions): MarkdownIt;
    (options?: MarkdownItOptions): MarkdownIt;
  };
  export default MarkdownIt;
}

declare module "picomatch" {
  interface PicomatchOptions {
    dot?: boolean;
    nocase?: boolean;
    posix?: boolean;
  }
  interface Picomatch {
    (
      glob: string | readonly string[],
      options?: PicomatchOptions,
    ): (input: string) => boolean;
    scan(input: string): { base: string };
  }
  const picomatch: Picomatch;
  export default picomatch;
}

declare module "parse-srcset" {
  export interface SrcsetCandidate {
    url: string;
    w?: number;
    d?: number;
    h?: number;
  }
  export default function parseSrcset(input: string): SrcsetCandidate[];
}

declare module "range-parser" {
  export interface Range {
    start: number;
    end: number;
  }
  export interface Ranges extends Array<Range> {
    type: string;
  }
  export default function rangeParser(
    size: number,
    str: string,
    options?: { combine?: boolean },
  ): Ranges | -1 | -2;
}
