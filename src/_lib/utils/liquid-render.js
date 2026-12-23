import { join } from "node:path";
import { Liquid } from "liquidjs";
import { mapLiquidValue } from "#engine/util/liquid-value.js";
import { SRC_DIR } from "#lib/paths.js";

const INCLUDES_DIR = join(SRC_DIR, "_includes");

const liquid = new Liquid({
  root: INCLUDES_DIR,
  extname: "",
});

/**
 * Process an array of blocks through Liquid, resolving template expressions
 * like {{ title }} in all string values against the provided context.
 * @param {Record<string, unknown>[]} blocks
 * @param {Record<string, unknown>} context
 * @returns {Promise<Record<string, unknown>[]>}
 */
const processLiquidStrings = (blocks, context) =>
  /** @type {Promise<Record<string, unknown>[]>} */ (
    Promise.all(
      blocks.map((block) =>
        mapLiquidValue(block, (value) =>
          value.includes("{{") || value.includes("{%")
            ? liquid.parseAndRender(value, context)
            : Promise.resolve(value),
        ),
      ),
    )
  );

export { processLiquidStrings };
