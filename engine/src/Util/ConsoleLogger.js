import kleur from "kleur";
import { formatError } from "../Errors.js";
import { createDebug } from "./DebugLogUtil.js";

const debug = createDebug("Logger");
const colors = { info: "blue", warn: "yellow", error: "red" };

function print(message, type = "log", color = colors[type], prefix = "[chobble]") {
	const tag = prefix ? `${kleur.dim(prefix)} ` : "";
	const text = tag + message.replaceAll("\n", `\n${tag}`);
	console[type](color ? kleur[color](text) : text);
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
		if (force || this.isVerbose) print(message, type, color, prefix);
		else debug(message);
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
