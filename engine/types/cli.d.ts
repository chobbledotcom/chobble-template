/** True after a successful initial build. Failures set a nonzero exit code; informational flags return false. */
export function run(args: string[]): Promise<boolean>;
