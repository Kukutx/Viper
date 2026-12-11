// The subset of GitHub Actions path filter patterns that the registry uses, so that routing a pull request to its
// projects matches what `on.push.paths` does on main.
//   *    any characters except /
//   **   any characters, / included ("dir/**" matches everything below dir)
//   [..] one character of the class
//   !    at the start of a pattern: a later match excludes the path again
// GitHub gives ? and + a meaning of their own ("zero or one" and "one or more" of the preceding character), unlike
// shell globs. They are rejected here rather than half supported.

/** @param {string} pattern */
export function validatePattern(pattern) {
  const body = pattern.startsWith('!') ? pattern.slice(1) : pattern;
  if (!body) return 'is empty';
  if (/[?+]/.test(body)) return 'uses ? or +, which GitHub reads differently from shell globs';
  if (body.startsWith('/') || body.startsWith('./')) return 'must be relative to the repository root, without / or ./';
  if (body.includes('\\')) return 'must use / as separator';
  const open = body.indexOf('[');
  if (open !== -1 && body.indexOf(']', open) === -1) return 'has an unclosed [';
  return null;
}

/** @param {string} pattern a pattern without a leading ! */
export function globToRegExp(pattern) {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === '*') {
      if (pattern[i + 1] === '*') {
        const slash = pattern[i + 2] === '/';
        source += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else {
        source += '[^/]*';
      }
    } else if (char === '[') {
      const close = pattern.indexOf(']', i + 1);
      const inner = pattern.slice(i + 1, close).replace(/\\/g, '\\\\');
      source += inner.startsWith('!') ? `[^${inner.slice(1)}]` : `[${inner}]`;
      i = close;
    } else {
      source += (char ?? '').replace(/[.^$|(){}\\/]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

/**
 * Whether a list of patterns selects a path, with GitHub's rule that the last matching pattern decides.
 * @param {string[]} patterns
 * @param {string} file
 */
export function matchesAny(patterns, file) {
  let selected = false;
  for (const pattern of patterns) {
    const negated = pattern.startsWith('!');
    if (globToRegExp(negated ? pattern.slice(1) : pattern).test(file)) selected = !negated;
  }
  return selected;
}
