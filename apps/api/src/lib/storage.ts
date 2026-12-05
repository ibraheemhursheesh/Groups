import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { newId } from "@groupss/shared/id";
import { env } from "../env";

let client: SupabaseClient | undefined;

// Created on first use rather than at import: the secret key is only needed
// once something is actually uploaded, and tests import this module freely.
function supabase(): SupabaseClient {
  client ??= createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY);
  return client;
}

export function storageBucket() {
  return supabase().storage.from(env.SUPABASE_STORAGE_BUCKET);
}

export function publicUrl(path: string): string {
  return storageBucket().getPublicUrl(path).data.publicUrl;
}

/** Uploads `file` to `path` and returns its public URL, or null on failure. */
export async function uploadPublicFile(
  path: string,
  file: File,
): Promise<string | null> {
  const { error } = await storageBucket().upload(path, file, {
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    console.error("Upload error:", error.message);
    return null;
  }

  return publicUrl(path);
}

export function extensionOf(file: File): string {
  return file.name.split(".").pop() || "png";
}

export async function uploadGroupCover(
  file: File,
  groupId: string,
): Promise<string | null> {
  return uploadPublicFile(`${groupId}/${newId()}.${extensionOf(file)}`, file);
}

export async function uploadProfilePhoto(
  file: File,
  userId: string,
): Promise<string | null> {
  return uploadPublicFile(
    `profiles/${userId}/${newId()}.${extensionOf(file)}`,
    file,
  );
}

/**
 * The storage paths behind a set of public URLs, for deleting the objects.
 * URLs that don't point into our bucket are skipped.
 */
export function storagePathsFromUrls(urls: string[]): string[] {
  const bucketPrefix = `/storage/v1/object/public/${env.SUPABASE_STORAGE_BUCKET}/`;
  return urls
    .map((url) => {
      const idx = url.indexOf(bucketPrefix);
      return idx !== -1 ? url.slice(idx + bucketPrefix.length) : null;
    })
    .filter((p): p is string => p !== null);
}

/** Best-effort removal of the objects behind `urls`. */
export async function removeStoredFiles(urls: string[]): Promise<void> {
  const paths = storagePathsFromUrls(urls);
  if (paths.length > 0) {
    await storageBucket().remove(paths);
  }
}
