/**
 * Proxy wrapper that notifies read observers for membership, descriptor, and
 * key enumeration traps alongside the caller's own `get` trap.
 */
export function createReadProxy(target, { get, onRead, onOwnKeys }) {
  return new Proxy(target, {
    get,
    has(obj, key) {
      onRead(key);
      return Reflect.has(obj, key);
    },
    getOwnPropertyDescriptor(obj, key) {
      onRead(key);
      return Reflect.getOwnPropertyDescriptor(obj, key);
    },
    ownKeys(obj) {
      onOwnKeys();
      return Reflect.ownKeys(obj);
    },
  });
}
