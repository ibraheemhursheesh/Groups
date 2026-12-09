"use client";

import { useState } from "react";
import {
  Clock,
  Eye,
  Settings,
  ShieldCheck,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DeleteGroupButton,
  GeneralSettingsFields,
  PrivacySettingsFields,
  type GroupSettingsForm,
} from "./group-settings-form";
import {
  JoinRequestsPanel,
  PendingPostsPanel,
  PreviewPostsPanel,
} from "./group-queues";

/**
 * What the admin manages from one place: the mobile menu's drawer lays these
 * out as swipeable pill tabs, the desktop settings dialog as a sidebar.
 */
export type AdminTab =
  | "settings"
  | "privacy"
  | "preview-posts"
  | "pending-posts"
  | "join-requests";

export const ADMIN_TABS: {
  value: AdminTab;
  label: string;
  icon: LucideIcon;
  description: string;
}[] = [
  {
    value: "settings",
    label: "Settings",
    icon: Settings,
    description: "Your group's name, description and cover image.",
  },
  {
    value: "privacy",
    label: "Privacy",
    icon: ShieldCheck,
    description: "Who can see the group, and how posts get published.",
  },
  {
    value: "preview-posts",
    label: "Preview posts",
    icon: Eye,
    description:
      "Posts shown to people previewing the group before they join. Add one from any post's ⋯ menu.",
  },
  {
    value: "pending-posts",
    label: "Pending posts",
    icon: Clock,
    description: "Posts waiting for approval before they appear in the group.",
  },
  {
    value: "join-requests",
    label: "Join requests",
    icon: UserPlus,
    description: "People asking to join this group.",
  },
];

/**
 * One tab's content. `form` is shared by the Settings and Privacy tabs, so
 * either tab's Save sends both (see useGroupSettingsForm). The queues load
 * when their tab mounts.
 */
export function AdminTabBody({
  tab,
  form,
}: {
  tab: AdminTab;
  form: GroupSettingsForm;
}) {
  switch (tab) {
    case "settings":
      return (
        <div className="grid gap-4">
          <GeneralSettingsFields form={form} />
          <SaveButton form={form} />
        </div>
      );
    case "privacy":
      return (
        <div className="grid gap-4">
          <PrivacySettingsFields form={form} />
          <SaveButton form={form} />
          <hr className="border-t" />
          <DeleteGroupButton groupId={form.groupId} disabled={form.saving} />
        </div>
      );
    case "preview-posts":
      return <PreviewPostsPanel groupId={form.groupId} />;
    case "pending-posts":
      return <PendingPostsPanel groupId={form.groupId} />;
    case "join-requests":
      return <JoinRequestsPanel groupId={form.groupId} />;
  }
}

function SaveButton({ form }: { form: GroupSettingsForm }) {
  const [saved, setSaved] = useState(false);

  return (
    <Button
      onClick={async () => {
        await form.save();
        setSaved(true);
      }}
      disabled={form.saving}
    >
      {form.saving ? "Saving..." : saved ? "Saved" : "Save"}
    </Button>
  );
}
