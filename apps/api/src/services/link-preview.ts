import type { LinkPreview } from "@groupss/shared/links";
import type { Viewer } from "../http";
import { fetchLinkPreview } from "../lib/link-preview";

/**
 * The card a composer shows while you are still typing. Signed in only — this
 * makes the server fetch a url of the caller's choosing, which is not something
 * to leave open to anyone who can reach the API.
 */
export async function getLinkPreview(
  viewer: Viewer | null,
  url: string,
): Promise<LinkPreview | null> {
  if (!viewer) return null;

  return fetchLinkPreview(url);
}
