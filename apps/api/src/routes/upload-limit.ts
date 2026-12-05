import { bodyLimit } from "hono/body-limit";

// Matches the 15MB the server actions accepted. Videos never come through
// here — the browser uploads them straight to Storage with a signed URL.
export const uploadLimit = bodyLimit({
  maxSize: 15 * 1024 * 1024,
  onError: (c) => c.json({ error: "Upload is larger than 15 MB" }, 413),
});
