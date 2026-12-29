/**
 * Parse a command-line argument string into an array of arguments.
 * Supports double and single quotes while preserving Windows backslashes.
 *
 * Example:
 *   '--mode fast "C:\\My Scripts\\data.txt"' -> ['--mode', 'fast', 'C:\\My Scripts\\data.txt']
 *
 * @param {string} input
 * @returns {string[]}
 */
export function parseArgs(input) {
  if (typeof input !== 'string' || !input.trim()) {
    return [];
  }

  const args = [];
  let current = '';
  let quote = null;
  let tokenStarted = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (quote) {
      if (ch === '\\' && input[i + 1] === quote) {
        current += quote;
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      tokenStarted = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (tokenStarted) {
        args.push(current);
        current = '';
        tokenStarted = false;
      }
      continue;
    }

    current += ch;
    tokenStarted = true;
  }

  if (tokenStarted) {
    args.push(current);
  }

  return args;
}
