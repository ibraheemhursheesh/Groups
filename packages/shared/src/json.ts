// JSON has no date type, so dates leave the API as ISO strings. These are the
// only keys the API ever puts a date under; reviving by key rather than by
// "looks like a date" keeps user content (a post that happens to be an ISO
// timestamp) from being turned into a Date.
export const DATE_KEYS: ReadonlySet<string> = new Set([
  "createdAt",
  "updatedAt",
  "approvedAt",
  "origCreatedAt",
  "expiresAt",
]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** A `JSON.parse` reviver that turns the API's date fields back into Dates. */
export function reviveDates(key: string, value: unknown): unknown {
  if (typeof value === "string" && DATE_KEYS.has(key) && ISO_DATE.test(value)) {
    return new Date(value);
  }
  return value;
}
