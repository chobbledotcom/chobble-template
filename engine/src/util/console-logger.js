import { debuglog, styleText } from "node:util";
import { formatError } from "#engine/errors.js";

const debug = debuglog("chobble:logger");
/** @type {Partial<Record<"log" | "info" | "warn" | "error", "blue" | "yellow" | "red">>} */
const colors = { info: "blue", warn: "yellow", error: "red" };
const stderr = { stream: process.stderr };

/**
 * @typedef {"log" | "info" | "warn" | "error"} LogLevel
 * @typedef {{ message: string, type?: LogLevel, prefix?: string, color?: Parameters<typeof styleText>[0], force?: boolean }} LogOptions
 */

/**
 * @param {string} message
 * @param {LogLevel} [type]
 * @param {Parameters<typeof styleText>[0]} [color]
 * @param {string} [prefix]
 */
function print(
  message,
  type = "log",
  color = colors[type],
  prefix = "[chobble]",
) {
  const options = type === "warn" || type === "error" ? stderr : undefined;
  const tag = prefix ? `${styleText("dim", prefix, options)} ` : "";
  const text = tag + message.replaceAll("\n", `\n${tag}`);
  console[type](color ? styleText(color, text, options) : text);
}

/**
 * @param {unknown} error
 * @param {string} heading
 */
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
  /** @param {LogOptions} options */
  logWithOptions({ message, type, prefix, color, force }) {
    if (!force && debug.enabled) debug("%s", message);
    else if (force || this.isVerbose) print(message, type, color, prefix);
  }

  // Build status and dev-server messages remain visible with --quiet.
  /** @param {string} message */
  log(message) {
    print(message);
  }

  /** @param {string} message */
  info(message) {
    print(message, "info");
  }

  /** @param {string} message */
  error(message) {
    print(message, "error");
  }
}
