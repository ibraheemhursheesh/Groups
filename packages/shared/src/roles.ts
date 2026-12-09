/**
 * Who may do what in a group. A role is a plain string on the member row
 * (Better Auth's organization plugin); the API enforces these rules and the
 * web app reads the same ones to decide which controls to show.
 *
 * - `admin`: one per group, the creator until they hand it on. Everything a
 *   subadmin can do, plus the group's settings, deleting the group, making
 *   members subadmins (and back) or kicking them, and transferring ownership.
 * - `subadmin`: a moderator the admin appoints. Handles join requests,
 *   approves or rejects pending posts, deletes posts, and kicks plain members.
 *   Their own posts skip the approval queue.
 * - `member`: everyone else.
 */
export type GroupRole = "admin" | "subadmin" | "member";

/** The roles the admin moves a member between from the members dialog. */
export type AssignableRole = "member" | "subadmin";

export const isAssignableRole = (value: unknown): value is AssignableRole =>
  value === "member" || value === "subadmin";

type Role = string | null | undefined;

/**
 * Admins and subadmins: they work the join-request and pending-post queues,
 * may delete any post, and their own posts are approved on submit.
 */
export const isModerator = (role: Role): boolean =>
  role === "admin" || role === "subadmin";

/**
 * Whether someone holding `actor` may kick someone holding `target` out of
 * the group. The admin can remove anyone else; a subadmin, only plain
 * members. Nobody can kick the admin, so nobody can kick themselves either.
 */
export function canKick(actor: Role, target: Role): boolean {
  if (actor === "admin") return target === "subadmin" || target === "member";
  if (actor === "subadmin") return target === "member";
  return false;
}

/** Only the admin promotes and demotes, and never their own role. */
export const canChangeRole = (actor: Role, target: Role): boolean =>
  actor === "admin" && (target === "subadmin" || target === "member");

/**
 * Whether the admin may hand the group to `target`, a subadmin or a plain
 * member. The target becomes the admin and the old admin a plain member, so a
 * group always has exactly one admin.
 */
export const canTransferOwnership = (actor: Role, target: Role): boolean =>
  actor === "admin" && (target === "subadmin" || target === "member");

/** Sort key for member lists: admin, then subadmins, then everyone else. */
export const roleRank = (role: Role): number =>
  role === "admin" ? 0 : role === "subadmin" ? 1 : 2;
