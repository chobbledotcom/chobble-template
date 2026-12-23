import { debuglog } from "node:util";

const debug = debuglog("chobble:errors");

/**
 * @typedef {{ message?: unknown, name?: unknown, stack?: unknown, cause?: unknown, originalError?: unknown }} ErrorLike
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

/** @param {unknown} root */
function rootStackFrames(root) {
  // Don't repeat the error text in the stack or print internal frames for
  // actionable input errors such as conflicting permalinks.
  if (debug.enabled || root instanceof BuildError || !root) return;
  const stack =
    typeof root === "object" && "stack" in root ? root.stack : undefined;
  if (typeof stack !== "string") return;
  const frames = stack.indexOf("\n    at ");
  return frames === -1 ? undefined : stack.slice(frames + 1);
}

/**
 * @param {unknown} cause
 * @param {string} message
 */
function logDebugCause(cause, message) {
  if (!debug.enabled) return;
  const stack =
    cause && typeof cause === "object" && "stack" in cause
      ? cause.stack
      : undefined;
  debug("%s", stack ?? message);
}

/** @param {unknown} error */
function collectCauseLines(error) {
  /** @type {string[]} */
  const lines = [];
  /** @type {string | undefined} */
  let previous;
  /** @type {unknown} */
  let root;
  for (const cause of causes(error)) {
    const { message, line } = formatCauseLine(cause, previous);
    if (line) lines.push(line);
    logDebugCause(cause, message);
    previous = message;
    root = cause;
  }
  return { lines, root };
}

/** @param {unknown} error */
export function formatError(error) {
  const { lines, root } = collectCauseLines(error);
  const frames = rootStackFrames(root);
  if (frames) lines.push(frames);
  return lines.length ? lines.join("\n") : String(error);
}
