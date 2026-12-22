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
	while (error != null && !seen.has(error)) {
		seen.add(error);
		yield error;
		error = error.cause ?? error.originalError;
	}
}

export function pendingContentPage(error) {
	for (const cause of causes(error)) {
		if (cause instanceof TemplateContentPrematureUseError) return cause.page;
	}
}

export function formatError(error) {
	const lines = [];
	let previous;
	let root;
	for (const cause of causes(error)) {
		const message = String(cause.message ?? cause).trim();
		// Liquid includes the underlying message before its file and line number.
		if (message && previous !== message && !previous?.startsWith(`${message}, file:`)) {
			const label = cause.name && cause.name !== "Error" && !(cause instanceof BuildError) ? ` (via ${cause.name})` : "";
			lines.push(`${message}${label}`);
		}
		if (debug.enabled) debug("%s", cause.stack ?? message);
		previous = message;
		root = cause;
	}
	// Don't repeat the error text in the stack or print internal frames for
	// actionable input errors such as conflicting permalinks.
	if (!debug.enabled && !(root instanceof BuildError) && root?.stack) {
		const frames = root.stack.indexOf("\n    at ");
		if (frames !== -1) lines.push(root.stack.slice(frames + 1));
	}
	return lines.length ? lines.join("\n") : String(error);
}
