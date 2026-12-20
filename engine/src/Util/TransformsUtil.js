import BaseError from "../Errors/BaseError.js";
import { createDebug } from "./DebugLogUtil.js";

const debug = createDebug("Transforms");

class TransformError extends BaseError {}

export async function runTransforms(content, page, transforms, logger, baseHref) {
	const { inputPath, outputPath, url } = page;
	for (const name in transforms) {
		debug("Running %o transform on %o: %o", name, inputPath, outputPath);
		try {
			const before = content;
			content = await transforms[name].call(
				{ inputPath, outputPath, url, page, baseHref },
				content,
				outputPath,
			);
			if (before && !content) {
				logger.warn(`Warning: Transform \`${name}\` returned empty when writing ${outputPath} from ${inputPath}.`);
			}
		} catch (error) {
			throw new TransformError(
				`Transform \`${name}\` encountered an error when transforming ${inputPath}.`,
				error,
			);
		}
	}
	return content;
}
