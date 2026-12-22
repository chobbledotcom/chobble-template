/** @param {string} source */
export const parseBodyClasses = (source) => {
  const match = source.match(/\/\* body_classes: (.+) \*\//);
  return match ? match[1].split(",").map((name) => name.trim()) : [];
};
