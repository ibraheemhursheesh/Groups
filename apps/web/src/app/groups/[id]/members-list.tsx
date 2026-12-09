"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, MoreHorizontal, ShieldCheck, ShieldOff, UserMinus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { kickMember, setMemberRole, transferOwnership } from "@/lib/api/browser";
import type { GroupMember } from "@groupss/shared/api-types";
import {
  canChangeRole,
  canKick,
  canTransferOwnership,
  roleRank,
  type AssignableRole,
} from "@groupss/shared/roles";

const byRole = (a: GroupMember, b: GroupMember) =>
  roleRank(a.role) - roleRank(b.role);

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

export function MembersList({
  members,
  currentUserId,
  viewerRole,
  groupId,
}: {
  members: GroupMember[];
  currentUserId: string;
  /** The viewer's own role, which decides the actions offered on each row. */
  viewerRole: string;
  groupId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Starts as the role the page was rendered with; a transfer hands it away
  // here at once, before the refreshed page arrives.
  const [myRole, setMyRole] = useState(viewerRole);
  // The member the admin picked to hand the group to, awaiting confirmation.
  const [transferTarget, setTransferTarget] = useState<GroupMember | null>(null);
  const [transferring, setTransferring] = useState(false);
  // Admin first, then subadmins; within a role, the order the server sent.
  const [localMembers, setLocalMembers] = useState(() =>
    [...members].sort(byRole),
  );

  const displayMembers = localMembers.slice(0, 10);

  const handleKick = async (member: GroupMember) => {
    setError(null);
    setLocalMembers((prev) => prev.filter((m) => m.id !== member.id));
    try {
      await kickMember(member.id, groupId);
    } catch (e) {
      setLocalMembers((prev) => [...prev, member].sort(byRole));
      setError(errorMessage(e, "Couldn't remove this member."));
    }
  };

  const handleRoleChange = async (member: GroupMember, role: AssignableRole) => {
    setError(null);
    const withRole = (r: string) => (prev: GroupMember[]) =>
      prev.map((m) => (m.id === member.id ? { ...m, role: r } : m)).sort(byRole);
    setLocalMembers(withRole(role));
    try {
      await setMemberRole(member.id, groupId, role);
    } catch (e) {
      setLocalMembers(withRole(member.role));
      setError(errorMessage(e, "Couldn't change this member's role."));
    }
  };

  // Not optimistic: handing the group away can't be undone by the one doing
  // it, so nothing changes on screen until the server has agreed.
  const handleTransfer = async () => {
    if (!transferTarget) return;
    const target = transferTarget;
    setError(null);
    setTransferring(true);
    try {
      await transferOwnership(target.id, groupId);
      setLocalMembers((prev) =>
        prev
          .map((m) =>
            m.id === target.id
              ? { ...m, role: "admin" }
              : m.userId === currentUserId
                ? { ...m, role: "member" }
                : m,
          )
          .sort(byRole),
      );
      setMyRole("member");
      // Settings, the moderation tabs and the leave button all follow the role
      // the server renders the page with.
      router.refresh();
    } catch (e) {
      setError(errorMessage(e, "Couldn't transfer ownership."));
    } finally {
      setTransferring(false);
      setTransferTarget(null);
    }
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="group flex items-center gap-1"
      >
        <div className="flex -space-x-2">
          {displayMembers.map((m) => (
            m.userImage ? (
              <img
                key={m.userId}
                src={m.userImage}
                alt={m.userName || ""}
                className="h-7 w-7 rounded-full border-2 border-background object-cover ring-1 ring-border"
              />
            ) : (
              <div
                key={m.userId}
                className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-background bg-muted text-xs text-muted-foreground ring-1 ring-border"
              >
                {(m.userName || m.userId).charAt(0).toUpperCase()}
              </div>
            )
          ))}
          {localMembers.length > 10 && (
            <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-background bg-muted text-[10px] text-muted-foreground ring-1 ring-border">
              +{localMembers.length - 10}
            </div>
          )}
        </div>
        <span className="ml-1 text-sm text-muted-foreground group-hover:text-foreground">
          {localMembers.length} member{localMembers.length !== 1 ? "s" : ""}
        </span>
      </button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setError(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Members</DialogTitle>
            <DialogDescription>
              {localMembers.length} member{localMembers.length !== 1 ? "s" : ""} in this group
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {localMembers.map((m) => {
              const isSelf = m.userId === currentUserId;
              const mayChangeRole = !isSelf && canChangeRole(myRole, m.role);
              const mayTransfer = !isSelf && canTransferOwnership(myRole, m.role);
              const mayKick = !isSelf && canKick(myRole, m.role);

              return (
                <li
                  key={m.userId}
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {m.userImage ? (
                      <img
                        src={m.userImage}
                        alt={m.userName || ""}
                        className="h-8 w-8 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm text-muted-foreground">
                        {(m.userName || m.userId).charAt(0).toUpperCase()}
                      </div>
                    )}
                    <span className="truncate text-sm font-medium">
                      {m.userName || m.userId}
                      {isSelf && " (you)"}
                    </span>
                    <RoleBadge role={m.role} />
                  </div>

                  {(mayChangeRole || mayTransfer || mayKick) && (
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label={`Actions for ${m.userName || "member"}`}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {mayChangeRole &&
                          (m.role === "subadmin" ? (
                            <DropdownMenuItem
                              onClick={() => handleRoleChange(m, "member")}
                            >
                              <ShieldOff />
                              Remove subadmin
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onClick={() => handleRoleChange(m, "subadmin")}
                            >
                              <ShieldCheck />
                              Make subadmin
                            </DropdownMenuItem>
                          ))}
                        {mayTransfer && (
                          <DropdownMenuItem onClick={() => setTransferTarget(m)}>
                            <Crown />
                            Transfer ownership
                          </DropdownMenuItem>
                        )}
                        {(mayChangeRole || mayTransfer) && mayKick && (
                          <DropdownMenuSeparator />
                        )}
                        {mayKick && (
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => handleKick(m)}
                          >
                            <UserMinus />
                            Kick from group
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>

      <Dialog
        open={transferTarget !== null}
        onOpenChange={(next) => {
          if (!next && !transferring) setTransferTarget(null);
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              Transfer ownership to {transferTarget?.userName || "this member"}?
            </DialogTitle>
            <DialogDescription>
              They&apos;ll become the group&apos;s admin and you&apos;ll become a
              regular member. You&apos;ll lose access to the group&apos;s
              settings, and only the new admin can make you an admin or
              subadmin again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setTransferTarget(null)}
              disabled={transferring}
            >
              Cancel
            </Button>
            <Button onClick={handleTransfer} disabled={transferring}>
              {transferring ? "Transferring…" : "Transfer ownership"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RoleBadge({ role }: { role: string }) {
  if (role === "admin") {
    return (
      <span className="shrink-0 rounded-md bg-amber-500/50 px-1.5 py-0.5 text-xs text-muted-foreground">
        admin
      </span>
    );
  }
  if (role === "subadmin") {
    return (
      <span className="shrink-0 rounded-md bg-sky-500/30 px-1.5 py-0.5 text-xs text-muted-foreground">
        subadmin
      </span>
    );
  }
  return null;
}
