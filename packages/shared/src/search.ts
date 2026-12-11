/** The longest search the group's post search accepts, in characters. */
export const MAX_SEARCH_QUERY_LENGTH = 200;

/** How many results a page of the group's post search holds. */
export const SEARCH_PAGE_SIZE = 4;

/** Words past this many are ignored: each one is another pass over the text. */
export const MAX_SEARCH_TERMS = 10;

/**
 * The words a post must contain to match `query`: split on whitespace, in
 * order, repeats dropped, case kept (matching ignores it). Empty when there is
 * nothing to look for.
 */
export function searchTerms(query: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const word of query.trim().split(/\s+/)) {
    const key = word.toLowerCase();
    if (!word || seen.has(key)) continue;
    seen.add(key);
    terms.push(word);
    if (terms.length === MAX_SEARCH_TERMS) break;
  }
  return terms;
}

/**
 * A LIKE pattern matching `term` anywhere in the text. `%`, `_` and the
 * escape character itself are escaped, so a search for "50%" finds "50%"
 * rather than everything starting with "50".
 */
export function containsPattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}
