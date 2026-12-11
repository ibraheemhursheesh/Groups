/**
 * How long after someone's view of a post counts before their next one does.
 * Seeing the post again within it adds nothing; seeing it again after it
 * counts as another view. The API enforces it; the browser only uses it to
 * avoid sending views the API would ignore.
 */
export const VIEW_COOLDOWN_MS = 2 * 60 * 1000;
