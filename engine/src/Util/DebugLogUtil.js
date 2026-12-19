import { createDebug as createDebugObug } from "obug";

export function createDebug(name) {
	return createDebugObug(`Chobble:${name}`);
}
