/** `posts.images` is a JSON array of public URLs; anything else reads as none. */
export const parseImages = (images: unknown): string[] => {
  if (!images) return [];
  if (Array.isArray(images)) return images;
  try {
    const parsed = JSON.parse(images as string);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
