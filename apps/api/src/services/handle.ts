import { eq } from "drizzle-orm";
import { user } from "@groupss/db/schema";
import type {
  HandleCheckResult,
  SetHandleResult,
} from "@groupss/shared/api-types";
import { validateHandle } from "@groupss/shared/handle";
import { db } from "../db";
import type { Viewer } from "../http";
import { isHandleTaken } from "../lib/handles";

const UNIQUE_VIOLATION = "23505";

/**
 * Advisory availability check for live feedback while typing. The unique index
 * on `user.handle` is what actually guarantees uniqueness — see `setHandle`.
 */
export async function checkHandleAvailability(
  viewer: Viewer,
  input: string,
): Promise<HandleCheckResult> {
  const validation = validateHandle(input);
  if (!validation.ok) {
    return { available: false, error: validation.error };
  }

  if (await isHandleTaken(validation.handle, viewer.id)) {
    return { available: false, error: "That handle is already taken." };
  }

  return { available: true };
}

export async function setHandle(
  viewer: Viewer,
  input: string,
): Promise<SetHandleResult> {
  const validation = validateHandle(input);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  try {
    await db
      .update(user)
      .set({
        handle: validation.handle,
        handleConfirmed: true,
        updatedAt: new Date(),
      })
      .where(eq(user.id, viewer.id));
  } catch (e) {
    // Two people can pass the availability check and race to the same handle.
    // The unique index rejects the loser, which surfaces here.
    if (
      typeof e === "object" &&
      e !== null &&
      (e as { code?: string }).code === UNIQUE_VIOLATION
    ) {
      return { ok: false, error: "That handle was just taken. Try another." };
    }
    throw e;
  }

  return { ok: true };
}
