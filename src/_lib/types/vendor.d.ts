/**
 * Shorthand ambient declarations for vendor packages that ship no types.
 * Imports from these modules type as `any` until given a typed declaration.
 */

declare module "markdown-it";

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
