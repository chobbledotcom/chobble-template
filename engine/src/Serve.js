import { posix as path } from "node:path";

function isCssOnly(files, directories, stylesheet) {
  let sass = false;
  for (const file of files) {
    if (stylesheet?.cssOnly?.(file)) sass = true;
    else if (!file.endsWith(".css") || file.startsWith(directories.includes)) {
      return null;
    }
  }
  return sass;
}

export function reloadEvent(
  prefix,
  { directories, stylesheet },
  files,
  copies,
) {
  const sass = isCssOnly(files, directories, stylesheet);
  if (sass === null) return { type: "eleventy.reload" };

  const stylesheets = sass ? [path.join(prefix, stylesheet.url)] : [];
  for (const [destination, source] of copies) {
    if (files.includes(source)) {
      stylesheets.push(
        path.join(prefix, path.relative(directories.output, destination)),
      );
    }
  }
  return { type: "eleventy.reload", subtype: "css", build: { stylesheets } };
}
