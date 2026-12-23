import { getOrCreate } from "#engine/util/helpers.js";

// Keep both directions: builds visit inputs, edits invalidate consumers.
/**
 * @typedef {{ inputs: Set<string>, consumers: Set<string> }} DependencyNode
 * @extends {Map<string, DependencyNode>}
 */
export class DependencyMap extends Map {
  /** @param {string} key */
  ensure(key) {
    return getOrCreate(this, key, () => ({
      inputs: new Set(),
      consumers: new Set(),
    }));
  }

  /**
   * @param {string} consumer
   * @param {string} input
   */
  link(consumer, input) {
    this.ensure(consumer).inputs.add(input);
    this.ensure(input).consumers.add(consumer);
  }

  // Iterating the destination Set also visits newly added consumers once.
  /**
   * @param {string} key
   * @param {Set<string>} affected
   */
  addConsumers(key, affected) {
    const node = this.get(key);
    if (node) for (const consumer of node.consumers) affected.add(consumer);
  }
}
