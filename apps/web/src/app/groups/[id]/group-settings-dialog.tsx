"use client";

import { useState } from "react";
import { SettingsIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useGroupSettingsForm,
  type GroupSettingsProps,
} from "./group-settings-form";
import { ADMIN_TABS, AdminTabBody, type AdminTab } from "./group-admin-tabs";

/**
 * The admin's Settings button on desktop, and the dialog it opens: the tabs
 * of the mobile group menu (settings, privacy, and both moderation queues)
 * listed down the left, with the chosen one's content on the right.
 */
export function GroupSettingsDialog(props: GroupSettingsProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <SettingsIcon className="size-4" />
          Settings
        </Button>
      </DialogTrigger>
      {/* A fixed size, so moving between a long tab and a short one doesn't
          resize the dialog; the content side scrolls on its own. */}
      <DialogContent className="flex h-[min(680px,calc(100dvh-4rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        {/* Mounted only while open, so each opening starts from the page's
            current settings and the queues are fetched afresh. */}
        <DialogBody settings={props} />
      </DialogContent>
    </Dialog>
  );
}

const sidebarTriggerClass =
  "flex-none justify-start gap-3 rounded-lg px-3 py-2 text-muted-foreground hover:bg-muted/50 hover:text-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none";

function DialogBody({ settings }: { settings: GroupSettingsProps }) {
  // One form behind both the Settings and Privacy tabs; see the hook.
  const form = useGroupSettingsForm(settings);
  const [tab, setTab] = useState<AdminTab>("settings");

  return (
    <>
      <DialogHeader className="border-b px-5 py-4">
        <DialogTitle>Group settings</DialogTitle>
        <DialogDescription className="sr-only">
          Manage this group&apos;s settings, privacy, preview posts, pending
          posts and join requests.
        </DialogDescription>
      </DialogHeader>

      <Tabs
        orientation="vertical"
        value={tab}
        onValueChange={(next) => setTab(next as AdminTab)}
        className="flex min-h-0 flex-1"
      >
        <TabsList className="h-auto w-56 shrink-0 flex-col items-stretch justify-start gap-1 rounded-none border-r bg-transparent p-3">
          {ADMIN_TABS.map(({ value, label, icon: Icon }) => (
            <TabsTrigger key={value} value={value} className={sidebarTriggerClass}>
              <Icon className="size-4" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        <div className="min-w-0 flex-1 overflow-y-auto">
          {/* Only the open tab is mounted, so a queue loads when it's opened.
              The form's state lives above, so switching between Settings and
              Privacy keeps unsaved edits. */}
          {ADMIN_TABS.map(({ value, label, description }) => (
            <TabsContent key={value} value={value} className="mt-0 px-6 py-5">
              <h3 className="text-base font-semibold">{label}</h3>
              <p className="mb-5 mt-1 text-sm text-muted-foreground">
                {description}
              </p>
              <div className="max-w-xl">
                <AdminTabBody tab={value} form={form} />
              </div>
            </TabsContent>
          ))}
        </div>
      </Tabs>
    </>
  );
}
