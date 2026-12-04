// Shared shape for a post's video attachments. Kept import-free so both the
// server actions and client components can use it.

export type PostVideo = {
  /** Stable id; also the storage folder the upload and its renditions live in. */
  id: string;
  /** Transcode lifecycle. Phase 1 uploads land "ready" (original plays as-is). */
  status: "processing" | "ready" | "failed";
  /** Public URL of the uploaded original — the fallback source and the poster base. */
  src: string;
  /** MIME type of the original (e.g. "video/mp4"). */
  type: string;
  /** Poster image URL, once one is generated. */
  poster?: string;
  /** HLS master playlist URL, once transcoding finishes (Phase 2). */
  hls?: string;
};

/**
 * Parse the `posts.videos` column. Tolerates null, malformed JSON, and the
 * legacy shape, always returning a plain array so callers never guard.
 */
export function parseVideos(value: string | null | undefined): PostVideo[] {
  if (!value) return [];
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? (parsed as PostVideo[]) : [];
  } catch {
    return [];
  }
}
