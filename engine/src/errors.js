import { debuglog } from "node:util";

const debug = debuglog("chobble:errors");

/**
 * @typedef {{ message?: unknown, name?: unknown, stack?: unknown, cause?: unknown, originalError?: unknown }} ErrorLike
 * @typedef {{ enabled: boolean, (msg: string, ...args: unknown[]): void }} DebugLog
 */

export class BuildError extends Error {
  /**
   * @param {string} message
   * @param {unknown} [cause]
   */
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = new.target.name;
  }
}

export class TemplateContentPrematureUseError extends BuildError {
  /**
   * @param {string} message
   * @param {Record<string, unknown>} page
   */
  constructor(message, page) {
    super(message);
    this.page = page;
  }
}

// Liquid wraps exceptions in originalError. The engine uses native Error.cause.
// Neither a frozen error nor a cycle in its causes should mask the failure.
/**
 * @param {unknown} error
 * @returns {Generator<unknown>}
 */
export function* causes(error) {
  const seen = new Set();
  /** @type {unknown} */
  let current = error;
  while (current != null && !seen.has(current)) {
    seen.add(current);
    yield current;
    if (typeof current !== "object") return;
    const record = /** @type {ErrorLike} */ (current);
    current = record.cause ?? record.originalError;
  }
}

/**
 * Safely read a property from an unknown error value.
 * @param {unknown} error
 * @param {PropertyKey} key
 * @returns {unknown}
 */
export function readErrorField(error, key) {
  return error && typeof error === "object" && key in error
    ? Reflect.get(error, key)
    : undefined;
}

/**
 * @param {string | (() => string)} message
 * @param {unknown} cause
 */
const wrapBuildError = (message, cause) =>
  new BuildError(typeof message === "function" ? message() : message, cause);

/**
 * @template T
 * @param {string | (() => string)} message
 * @param {() => T} fn
 * @returns {T}
 */
export function withBuildError(message, fn) {
  try {
    return fn();
  } catch (cause) {
    throw wrapBuildError(message, cause);
  }
}

/**
 * @template T
 * @param {string | (() => string)} message
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export const withBuildErrorAsync = (message, fn) =>
  withBuildError(message, () =>
    fn().catch((cause) => {
      throw wrapBuildError(message, cause);
    }),
  );

/** @param {unknown} error */
export function pendingContentPage(error) {
  for (const cause of causes(error)) {
    if (cause instanceof TemplateContentPrematureUseError) return cause.page;
  }
}

/**
 * @param {unknown} cause
 * @param {string | undefined} previous
 */
function formatCauseLine(cause, previous) {
  const record =
    cause && typeof cause === "object" ? /** @type {ErrorLike} */ (cause) : {};
  const message = String(record.message ?? cause).trim();
  // Liquid includes the underlying message before its file and line number.
  if (
    !message ||
    previous === message ||
    previous?.startsWith(`${message}, file:`)
  ) {
    return { message, line: undefined };
  }
  const label =
    record.name && record.name !== "Error" && !(cause instanceof BuildError)
      ? ` (via ${record.name})`
      : "";
  return { message, line: `${message}${label}` };
}

/**
 * @param {unknown} root
 * @param {DebugLog} log
 */
function rootStackFrames(root, log) {
  // Don't repeat the error text in the stack or print internal frames for
  // actionable input errors such as conflicting permalinks.
  if (log.enabled || root instanceof BuildError || !root) return;
  const stack = readErrorField(root, "stack");
  if (typeof stack !== "string") return;
  const frames = stack.indexOf("\n    at ");
  return frames === -1 ? undefined : stack.slice(frames + 1);
}

/**
 * @param {unknown} cause
 * @param {string} message
 * @param {DebugLog} log
 */
function logDebugCause(cause, message, log) {
  if (!log.enabled) return;
  const stack = readErrorField(cause, "stack");
  log("%s", stack ?? message);
}

/**
 * @param {unknown} error
 * @param {DebugLog} log
 */
function collectCauseLines(error, log) {
  /** @type {string[]} */
  const lines = [];
  /** @type {string | undefined} */
  let previous;
  /** @type {unknown} */
  let root;
  for (const cause of causes(error)) {
    const { message, line } = formatCauseLine(cause, previous);
    if (line) lines.push(line);
    logDebugCause(cause, message, log);
    previous = message;
    root = cause;
  }
  return { lines, root };
}

/**
 * @param {unknown} error
 * @param {DebugLog} [log]
 */
export function formatError(error, log = debug) {
  const { lines, root } = collectCauseLines(error, log);
  const frames = rootStackFrames(root, log);
  if (frames) lines.push(frames);
  return lines.length ? lines.join("\n") : String(error);
}
