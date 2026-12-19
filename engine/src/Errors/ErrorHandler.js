import { createDebug } from "../Util/DebugLogUtil.js";
import { inspect } from "../Adapters/Packages/inspect.js";
import ErrorUtil from "./ErrorUtil.js";

const debug = createDebug("ErrorHandler");

export class ErrorHandler {
	#logger;

	get logger() {
		if (!this.#logger) {
			throw new Error("Internal error: missing logger instance.");
		}

		return this.#logger;
	}

	set logger(logger) {
		this.#logger = logger;
	}

	warn(e, msg) {
		this.log(e, "warn", "yellow", undefined, [`${msg}:`]);
	}

	fatal(e, msg) {
		this.error(e, msg);
		process.exitCode = 1;
	}

	once(type, e, msg) {
		if (e.__errorAlreadyLogged) {
			return;
		}

		this[type || "error"](e, msg);

		Object.defineProperty(e, "__errorAlreadyLogged", {
			value: true,
		});
	}

	error(e, msg) {
		this.log(e, "error", "red", true, [`${msg}:`]);
	}

	// Template errors can wrap native Error.cause as well as Liquid's originalError.
	static #errorChain(error) {
		const chain = new Set();
		while (error && !chain.has(error)) {
			chain.add(error);
			let next = error.originalError ?? error.cause;
			if (!next && ErrorUtil.hasEmbeddedError(error.message)) {
				next = ErrorUtil.deconvertErrorToObject(error);
			}
			error = next;
		}
		return chain;
	}

	//https://nodejs.org/api/process.html
	log(e, type = "log", chalkColor = "", forceToConsole = false, messages = []) {
		if (process.env.DEBUG) {
			debug("Full error object: %o", inspect(e));
		}

		let showStack = true;
		const chain = ErrorHandler.#errorChain(e);
		const totalErrorCount = chain.size;
		let index = 1;
		let debugs = [];
		for (const ref of chain) {
			if (ref.skipOriginalStack) {
				showStack = false;
			}

			messages.push(
				`${totalErrorCount > 1 ? `${index}. ` : ""}${(
					ErrorUtil.cleanMessage(ref.message) || "(No error message provided)"
				).trim()}${ref.name !== "Error" ? ` (via ${ref.name})` : ""}`,
			);

			if (process.env.DEBUG) {
				debugs.push(`(${type} stack): ${ref.stack}`);
			} else if (index === totalErrorCount) {
				// last error in the loop

				// remove duplicate error messages if the stack contains the original message output above
				let stackStr = ref.stack || "";
				if (e.removeDuplicateErrorStringFromOutput) {
					stackStr = stackStr.replace(
						`${ref.name}: ${ref.message}`,
						"(Repeated output has been truncated…)",
					);
				}

				if (showStack) {
					messages.push("\nOriginal error stack trace: " + stackStr);
				}
			}

			index++;
		}

		if (messages.length) {
			this.logger.message(messages.join("\n"), type, chalkColor, forceToConsole);
		}

		if (debugs.length > 0) {
			for (let msg of debugs) {
				debug(msg);
			}
		}
	}
}
