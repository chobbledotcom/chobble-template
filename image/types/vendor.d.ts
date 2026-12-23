declare module "@11ty/eleventy-fetch" {
  export interface AssetCache {
    queue(): Promise<Buffer>;
    wasLastFetchCacheHit(): boolean;
  }
  export function Fetch(
    url: string,
    options?: Record<string, unknown>,
  ): AssetCache;
}
