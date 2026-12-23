// Keep both directions: builds visit inputs, edits invalidate consumers.
export class DependencyMap extends Map {
  ensure(key) {
    let node = this.get(key);
    if (!node) {
      node = { inputs: new Set(), consumers: new Set() };
      this.set(key, node);
    }
    return node;
  }

  link(consumer, input) {
    this.ensure(consumer).inputs.add(input);
    this.ensure(input).consumers.add(consumer);
  }

  // Iterating the destination Set also visits newly added consumers once.
  addConsumers(key, affected) {
    const node = this.get(key);
    if (node) for (const consumer of node.consumers) affected.add(consumer);
  }
}
