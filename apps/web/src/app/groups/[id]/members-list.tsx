"use client";

import { useState } from "react";
import { MoreHorizontal, ShieldCheck, ShieldOff, UserMinus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { kickMember, setMemberRole } from "@/lib/api/browser";
import type { GroupMember } from "@groupss/shared/api-types";
import {
  canChangeRole,
  canKick,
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
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
              const mayChangeRole = !isSelf && canChangeRole(viewerRole, m.role);
              const mayKick = !isSelf && canKick(viewerRole, m.role);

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

                  {(mayChangeRole || mayKick) && (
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
                        {mayChangeRole && mayKick && <DropdownMenuSeparator />}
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
