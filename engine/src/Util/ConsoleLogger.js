import { debuglog, styleText } from "node:util";
import { formatError } from "../Errors.js";

const debug = debuglog("chobble:logger");
const colors = { info: "blue", warn: "yellow", error: "red" };
const stderr = { stream: process.stderr };

function print(message, type = "log", color = colors[type], prefix = "[chobble]") {
	const options = type === "warn" || type === "error" ? stderr : undefined;
	const tag = prefix ? `${styleText("dim", prefix, options)} ` : "";
	const text = tag + message.replaceAll("\n", `\n${tag}`);
	console[type](color ? styleText(color, text, options) : text);
}

export function reportFatal(error, heading) {
	process.exitCode = 1;
	print(`${heading}:\n${formatError(error)}`, "error");
}

export default class ConsoleLogger {
	isVerbose = true;

	get logsFiles() {
		return this.isVerbose || debug.enabled;
	}

	// The image logger supplies its own prefix and forces errors in quiet mode.
	logWithOptions({ message, type, prefix, color, force }) {
		if (!force && debug.enabled) debug("%s", message);
		else if (force || this.isVerbose) print(message, type, color, prefix);
	}

	// Build status and dev-server messages remain visible with --quiet.
	log(message) {
		print(message);
	}

	info(message) {
		print(message, "info");
	}

	warn(message) {
		this.logWithOptions({ message, type: "warn" });
	}

	error(message) {
		print(message, "error");
	}
}
