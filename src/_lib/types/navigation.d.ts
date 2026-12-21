/** Resolved menu links, scoped to a single language before nesting. */
export type NavigationLink = {
  key: string;
  title: string;
  url: string | false;
  thumbnail?: string | null;
  parent: string;
  order: number;
  pinned: boolean;
};

export type NavigationEntry = Pick<NavigationLink, 'key' | 'title' | 'url' | 'thumbnail'> & {
  children?: NavigationEntry[];
};
