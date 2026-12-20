export default function memoize(callback) {
	const cache = new Map();
	return function (key) {
		// Slug options can change the result for the same input.
		if (arguments.length !== 1) return callback(...arguments);
		if (!cache.has(key)) cache.set(key, callback(key));
		return cache.get(key);
	};
}
