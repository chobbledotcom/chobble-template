import { debuglog } from "node:util";

const debug = debuglog("chobble:errors");

export class BuildError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = new.target.name;
  }
}

export class TemplateContentPrematureUseError extends BuildError {
  constructor(message, page) {
    super(message);
    this.page = page;
  }
}

// Liquid wraps exceptions in originalError. The engine uses native Error.cause.
// Neither a frozen error nor a cycle in its causes should mask the failure.
export function* causes(error) {
  const seen = new Set();
  let current = error;
  while (current != null && !seen.has(current)) {
    seen.add(current);
    yield current;
    current = current.cause ?? current.originalError;
  }
}

export function pendingContentPage(error) {
  for (const cause of causes(error)) {
    if (cause instanceof TemplateContentPrematureUseError) return cause.page;
  }
}

function formatCauseLine(cause, previous) {
  const message = String(cause.message ?? cause).trim();
  // Liquid includes the underlying message before its file and line number.
  if (
    !message ||
    previous === message ||
    previous?.startsWith(`${message}, file:`)
  ) {
    return { message, line: undefined };
  }
  const label =
    cause.name && cause.name !== "Error" && !(cause instanceof BuildError)
      ? ` (via ${cause.name})`
      : "";
  return { message, line: `${message}${label}` };
}

function rootStackFrames(root) {
  // Don't repeat the error text in the stack or print internal frames for
  // actionable input errors such as conflicting permalinks.
  if (debug.enabled || root instanceof BuildError || !root?.stack) return;
  const frames = root.stack.indexOf("\n    at ");
  return frames === -1 ? undefined : root.stack.slice(frames + 1);
}

function collectCauseLines(error) {
  const lines = [];
  let previous;
  let root;
  for (const cause of causes(error)) {
    const { message, line } = formatCauseLine(cause, previous);
    if (line) lines.push(line);
    if (debug.enabled) debug("%s", cause.stack ?? message);
    previous = message;
    root = cause;
  }
  return { lines, root };
}

export function formatError(error) {
  const { lines, root } = collectCauseLines(error);
  const frames = rootStackFrames(root);
  if (frames) lines.push(frames);
  return lines.length ? lines.join("\n") : String(error);
}
