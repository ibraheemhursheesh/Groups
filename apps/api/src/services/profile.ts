import { eq } from "drizzle-orm";
import { user } from "@groupss/db/schema";
import type {
  ProfileSummary,
  UpdateProfileResult,
} from "@groupss/shared/api-types";
import { db } from "../db";
import type { Viewer } from "../http";
import { uploadProfilePhoto } from "../lib/storage";

export async function getProfileByHandle(
  handle: string,
): Promise<ProfileSummary | null> {
  const [profile] = await db
    .select({
      id: user.id,
      name: user.name,
      handle: user.handle,
      image: user.image,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(eq(user.handle, handle.toLowerCase()));

  return profile ?? null;
}

export async function updateProfile(
  viewer: Viewer,
  formData: FormData,
): Promise<UpdateProfileResult> {
  const rawName = formData.get("name");
  const name = typeof rawName === "string" ? rawName.trim() : "";
  if (!name || name.length === 0) {
    return { ok: false, error: "Name cannot be empty." };
  }
  if (name.length > 50) {
    return { ok: false, error: "Name must be 50 characters or fewer." };
  }

  const photo = formData.get("photo");
  const photoFile = photo instanceof File ? photo : null;
  let imageUrl: string | undefined;

  if (photoFile && photoFile.size > 0) {
    if (photoFile.size > 15 * 1024 * 1024) {
      return { ok: false, error: "Photo must be under 15 MB." };
    }
    if (!photoFile.type.startsWith("image/")) {
      return { ok: false, error: "File must be an image." };
    }

    const url = await uploadProfilePhoto(photoFile, viewer.id);
    if (!url) return { ok: false, error: "Failed to upload photo." };
    imageUrl = url;
  }

  await db
    .update(user)
    .set({
      name,
      ...(imageUrl !== undefined && { image: imageUrl }),
      updatedAt: new Date(),
    })
    .where(eq(user.id, viewer.id));

  return { ok: true };
}
