"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { leaveGroup } from "@/lib/api/browser";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * The leave button at the foot of the group page, for desktop. On mobile,
 * leaving is in the group menu instead. The admin can't leave (they delete the
 * group), so they get nothing here.
 */
export function GroupActions({ groupId, isAdmin }: { groupId: string; isAdmin: boolean }) {
  if (isAdmin) return null;

  return (
    <div className="mt-8 hidden border-t pt-6 md:block">
      <LeaveGroupButton groupId={groupId} />
    </div>
  );
}

function useLeaveGroup(groupId: string) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  const leave = async () => {
    setLeaving(true);
    try {
      await leaveGroup(groupId);
      router.push("/");
    } finally {
      setLeaving(false);
    }
  };

  return { leave, leaving };
}

function LeaveGroupButton({ groupId }: { groupId: string }) {
  const { leave, leaving } = useLeaveGroup(groupId);

  return (
    <Button variant="outline" onClick={leave} disabled={leaving}>
      {leaving ? "Leaving..." : "Leave group"}
    </Button>
  );
}

/** "Leave this group?" — opened from the group menu on mobile. */
export function LeaveGroupDialog({
  groupId,
  open,
  onOpenChange,
}: {
  groupId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { leave, leaving } = useLeaveGroup(groupId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Leave group?</DialogTitle>
          <DialogDescription>
            You&apos;ll stop seeing this group&apos;s posts. To come back,
            you may need to ask to join again.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={leaving}
          >
            Cancel
          </Button>
          <Button variant="destructive" onClick={leave} disabled={leaving}>
            {leaving ? "Leaving..." : "Leave"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
