/** Recover legacy escaped paragraph breaks in Markdown prose fields only. */
export function normalizeLegacyMarkdown(text: string) {
  if (/[\r\n]/.test(text) || !text.includes('\\n\\n')) return text;

  // Literal escapes inside code spans, math, and link destinations carry meaning.
  // Single escapes are ambiguous and are retained.
  return text.replace(
    /(`+)(?!`)[\s\S]*?\1(?!`)|(\${1,2})(?!\$).*?\2(?!\$)|\\\(.*?\\\)|\\\[.*?\\\]|\]\([^)]*\)|(?<!\\)(?:\\n){2,}/g,
    (token) => (token.startsWith('\\n') ? '\n\n' : token),
  );
}
