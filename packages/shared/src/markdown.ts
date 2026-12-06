/** Recover legacy escaped breaks before paragraphs and Markdown block markers. */
export function normalizeLegacyMarkdown(text: string) {
  if (/[\r\n]/.test(text) || !text.includes('\\n')) return text;

  // Literal escapes inside code spans, math, and link destinations carry meaning.
  // Leave single escapes alone unless they introduce a Markdown block.
  return text.replace(
    /(`+)(?!`)[\s\S]*?\1(?!`)|(\${1,2})(?!\$).*?\2(?!\$)|\\\(.*?\\\)|\\\[.*?\\\]|\]\([^)]*\)|(?<!\\)(?:(?:\\n){2,}|\\n(?=[ \t]*(?:[-+*>]|#{1,6}|\d{1,9}[.)])[ \t]))/g,
    (token) => (token === '\\n' ? '\n' : token.startsWith('\\n') ? '\n\n' : token),
  );
}
