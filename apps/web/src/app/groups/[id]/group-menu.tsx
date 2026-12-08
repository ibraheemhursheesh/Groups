"use client";

import { useEffect, useRef, useState } from "react";
import { Drawer } from "vaul";
import { useDragControls } from "motion/react";
import { Clock, LogOut, MoreHorizontal, UserPlus } from "lucide-react";
import { isModerator } from "@groupss/shared/roles";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsPanels,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  VaulDrawer,
  useBackButtonClose,
  useDrawerSwipeGuard,
} from "@/components/ui/vaul-drawer";
import {
  DeleteGroupButton,
  GeneralSettingsFields,
  PrivacySettingsFields,
  useGroupSettingsForm,
  type GroupSettingsForm,
  type GroupSettingsProps,
} from "./group-settings-dialog";
import {
  JoinRequestsPanel,
  MyPendingPostsPanel,
  PendingPostsPanel,
} from "./group-queues";
import { LeaveGroupDialog } from "./leave-button";

/**
 * The "⋯" at the top of the group page, on mobile only. What it opens depends
 * on the viewer's role:
 *
 * - admin: a drawer of tabs gathering what is spread over the desktop page —
 *   the group's settings, its privacy, and both moderation queues.
 * - subadmin: a short menu — pending posts and join requests, each opened in
 *   a dialog to work through, and leaving the group.
 * - member: their own posts still awaiting approval, and leaving the group.
 */
export function GroupMenu({
  role,
  settings,
}: {
  role: string;
  settings: GroupSettingsProps;
}) {
  return (
    <div className="md:hidden">
      {role === "admin" ? (
        <AdminDrawer settings={settings} />
      ) : (
        <MemberMenu
          groupId={settings.groupId}
          canModerate={isModerator(role)}
        />
      )}
    </div>
  );
}

const menuTrigger = (
  <Button variant="ghost" size="icon" aria-label="Group menu">
    <MoreHorizontal className="size-5" />
  </Button>
);

// ---- Admin -----------------------------------------------------------------

function AdminDrawer({ settings }: { settings: GroupSettingsProps }) {
  const [open, setOpen] = useState(false);

  return (
    // Full height, so switching from a long tab (Settings) to a short one (an
    // empty queue) doesn't resize the drawer.
    <VaulDrawer
      open={open}
      onOpenChange={setOpen}
      trigger={menuTrigger}
      fullHeight
    >
      {/* Mounted only while open, so each opening starts from the page's
          current settings and refetches the queues. */}
      <AdminDrawerBody settings={settings} />
    </VaulDrawer>
  );
}

const tabTriggerClass =
  "flex-none rounded-lg px-3 py-1.5 text-muted-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none";

function AdminDrawerBody({ settings }: { settings: GroupSettingsProps }) {
  // One form behind both the Settings and Privacy tabs; see the hook.
  const form = useGroupSettingsForm(settings);
  const swipeGuard = useDrawerSwipeGuard();
  const dragControls = useDragControls();
  const [tab, setTab] = useState("settings");
  const tabListRef = useRef<HTMLDivElement>(null);

  // On a narrow phone the tab bar scrolls sideways; a swipe can land on a tab
  // that is off its edge, so bring the active one into view.
  useEffect(() => {
    tabListRef.current
      ?.querySelector<HTMLElement>('[data-state="active"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [tab]);

  return (
    <>
      <Drawer.Title className="sr-only">Manage group</Drawer.Title>
      {/* At least as tall as the drawer's body, so the swipe area below can
          stretch to its bottom edge however short the tab. */}
      <Tabs
        value={tab}
        onValueChange={setTab}
        className="flex min-h-full flex-col"
      >
        {/* Pinned while the tab below it scrolls. The negative offsets undo
            the drawer body's padding so the bar spans it edge to edge. */}
        <div className="sticky -top-4 z-10 -mx-4 -mt-4 bg-background px-4 pb-2 pt-4">
          <TabsList
            ref={tabListRef}
            className="h-auto justify-start gap-1 overflow-x-auto bg-transparent p-0 [scrollbar-width:none]"
          >
            <TabsTrigger value="settings" className={tabTriggerClass}>
              Settings
            </TabsTrigger>
            <TabsTrigger value="privacy" className={tabTriggerClass}>
              Privacy
            </TabsTrigger>
            <TabsTrigger value="pending-posts" className={tabTriggerClass}>
              Pending posts
            </TabsTrigger>
            <TabsTrigger value="join-requests" className={tabTriggerClass}>
              Join requests
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Swipe sideways between tabs, as on the home page. The guard keeps
            vaul from dragging the drawer along with a sideways swipe; an
            up-down one still scrolls, or closes the drawer from the top.
            Every tab stays mounted as a slide, so both queues are fetched
            as soon as the drawer opens. */}
        <div
          {...swipeGuard}
          onPointerDown={(e) => {
            swipeGuard.onPointerDown(e);
            // The pager is only as tall as the tab on show, so a short tab
            // (two pending posts) leaves empty drawer below it. This wrapper
            // fills that space; a touch landing there drives the pager too.
            // Touches on the pager itself are left to its own listener.
            if (!(e.target as Element).closest('[data-slot="tabs-panels"]')) {
              dragControls.start(e);
            }
          }}
          // Like the pager row: the browser keeps vertical scrolling, and
          // horizontal movement is left to the pager.
          className="flex-1 touch-pan-y"
        >
          <TabsPanels className="mt-0" dragControls={dragControls}>
            <TabsContent value="settings" className="grid gap-4 pt-2">
              <GeneralSettingsFields form={form} />
              <SaveButton form={form} />
            </TabsContent>

            <TabsContent value="privacy" className="grid gap-4 pt-2">
              <PrivacySettingsFields form={form} />
              <SaveButton form={form} />
              <hr className="border-t" />
              <DeleteGroupButton
                groupId={settings.groupId}
                disabled={form.saving}
              />
            </TabsContent>

            <TabsContent value="pending-posts" className="pt-2">
              <PendingPostsPanel groupId={settings.groupId} />
            </TabsContent>

            <TabsContent value="join-requests" className="pt-2">
              <JoinRequestsPanel groupId={settings.groupId} />
            </TabsContent>
          </TabsPanels>
        </div>
      </Tabs>
    </>
  );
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

// ---- Subadmin & member -----------------------------------------------------

type Panel = "pending-posts" | "my-pending-posts" | "join-requests" | "leave";

const panelTitles: Record<Exclude<Panel, "leave">, string> = {
  "pending-posts": "Pending posts",
  "my-pending-posts": "Your pending posts",
  "join-requests": "Join requests",
};

function MemberMenu({
  groupId,
  canModerate,
}: {
  groupId: string;
  canModerate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);

  // Let Android's Back button close the menu instead of navigating away.
  useBackButtonClose(open, () => setOpen(false));

  const choose = (next: Panel) => {
    setOpen(false);
    setPanel(next);
  };

  return (
    <>
      {/* Laid out like the post menu: a card floating above the bottom edge. */}
      <Drawer.Root open={open} onOpenChange={setOpen}>
        <Drawer.Trigger asChild>{menuTrigger}</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Drawer.Content className="fixed bottom-0 left-2 right-2 z-50 outline-none">
            <Drawer.Title className="sr-only">Group menu</Drawer.Title>
            <div className="mb-2 overflow-hidden rounded-md bg-background pb-2 shadow-xl">
              <Drawer.Handle className="mx-auto mb-2 mt-3 bg-muted" />
              <div className="flex flex-col">
                <MenuItem
                  icon={Clock}
                  onClick={() =>
                    choose(canModerate ? "pending-posts" : "my-pending-posts")
                  }
                >
                  View pending posts
                </MenuItem>
                {canModerate && (
                  <MenuItem
                    icon={UserPlus}
                    onClick={() => choose("join-requests")}
                  >
                    View join requests
                  </MenuItem>
                )}
                <MenuItem
                  icon={LogOut}
                  destructive
                  onClick={() => choose("leave")}
                >
                  Leave group
                </MenuItem>
              </div>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* The queues open in a dialog, not the drawer, and each opening
          fetches the queue afresh. */}
      <Dialog
        open={panel !== null && panel !== "leave"}
        onOpenChange={(next) => !next && setPanel(null)}
      >
        <DialogContent className="sm:max-w-lg">
          {panel && panel !== "leave" && (
            <>
              <DialogHeader>
                <DialogTitle>{panelTitles[panel]}</DialogTitle>
              </DialogHeader>
              {panel === "pending-posts" && <PendingPostsPanel groupId={groupId} />}
              {panel === "my-pending-posts" && (
                <MyPendingPostsPanel groupId={groupId} />
              )}
              {panel === "join-requests" && <JoinRequestsPanel groupId={groupId} />}
            </>
          )}
        </DialogContent>
      </Dialog>

      <LeaveGroupDialog
        groupId={groupId}
        open={panel === "leave"}
        onOpenChange={(next) => !next && setPanel(null)}
      />
    </>
  );
}

function MenuItem({
  icon: Icon,
  destructive = false,
  onClick,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  destructive?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-5 px-5 py-3 text-left text-[15px] transition-colors hover:bg-muted active:bg-muted ${destructive ? "text-red-600" : ""}`}
    >
      <Icon className="size-5 shrink-0" />
      {children}
    </button>
  );
}
