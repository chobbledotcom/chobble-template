declare module "player.js" {
  export interface Player {
    loaded: boolean;
    on(event: string, callback: () => void): void;
    mute(): void;
    play(): void;
  }
  const playerjs: {
    Player: new (iframe: HTMLIFrameElement) => Player;
  };
  export default playerjs;
}

declare module "uwrap" {
  export function varPreLine(ctx: CanvasRenderingContext2D): {
    count(text: string, width: number): number;
  };
}

declare module "instant.page";
declare module "@botpoison/browser";

interface PagefindResultData {
  url: string;
  excerpt?: string;
  meta: {
    title: string;
    image?: string;
  };
}

interface PagefindSearchResult {
  data(): Promise<PagefindResultData>;
}

interface Pagefind {
  options(config: { baseUrl: string }): Promise<void>;
  init(): Promise<void>;
  search(query: string): Promise<{ results: PagefindSearchResult[] }>;
}

interface Window {
  pagefind?: Pagefind;
}

interface Element {
  _updateSliderState?: () => void;
}
