/**
 * Subsequence fuzzy match: every query character must appear in order.
 * Returns 0 for no match; higher is better. Exact substring hits score highest
 * so typing "git" keeps "GitHub" above a scattered tab title.
 */
export function fuzzyScore(text: string, query: string): number {
  if (!query.trim()) return 1;
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase().trim();

  const direct = haystack.indexOf(needle);
  if (direct !== -1) return 1000 - direct;

  let cursor = 0;
  let score = 0;
  let streak = 0;
  for (const char of needle) {
    const found = haystack.indexOf(char, cursor);
    if (found === -1) return 0;
    streak = found === cursor ? streak + 1 : 1;
    score += streak * 2;
    if (found === 0 || haystack[found - 1] === " ") score += 6;
    cursor = found + 1;
  }
  return score;
}
