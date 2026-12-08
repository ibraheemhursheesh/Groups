"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ImageIcon, SettingsIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { deleteGroup, updateGroupSettings } from "@/lib/api/browser";

export interface GroupSettingsProps {
  groupId: string;
  name: string;
  description: string;
  logo: string | null;
  isPrivate: boolean;
  autoApprovePosts: boolean;
}

/**
 * The settings form's state and its save. Held once and shared by every part
 * of the form that is on screen, so on mobile — where General and Privacy are
 * separate tabs, each with its own Save — either button saves both: the API
 * takes the whole set of settings in one request, and a field left out would
 * be reset rather than kept.
 */
export function useGroupSettingsForm(initial: GroupSettingsProps) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description || "");
  const [isPrivate, setIsPrivate] = useState(initial.isPrivate);
  const [autoApprovePosts, setAutoApprovePosts] = useState(
    initial.autoApprovePosts,
  );
  const [preview, setPreview] = useState<string | null>(initial.logo);
  // Held here rather than read off the file input at save time: on mobile the
  // input sits in a tab that unmounts when another tab is opened.
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const clearPreviewUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => clearPreviewUrl, [clearPreviewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      clearPreviewUrl();
      const url = URL.createObjectURL(file);
      objectUrlRef.current = url;
      setPreview(url);
      setCoverFile(file);
    }
  };

  const removeCover = () => {
    clearPreviewUrl();
    setPreview(null);
    setCoverFile(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  /** Saves everything; resolves once the page shows the new settings. */
  const save = async () => {
    setSaving(true);
    const formData = new FormData();
    formData.set("groupId", initial.groupId);
    formData.set("name", name);
    formData.set("description", description);
    formData.set("isPrivate", String(isPrivate));
    formData.set("autoApprovePosts", String(autoApprovePosts));

    if (coverFile && coverFile.size > 0) formData.set("cover", coverFile);

    try {
      await updateGroupSettings(formData);
      // The name, description and cover are drawn by the server page.
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return {
    groupId: initial.groupId,
    name,
    setName,
    description,
    setDescription,
    isPrivate,
    setIsPrivate,
    autoApprovePosts,
    setAutoApprovePosts,
    preview,
    fileRef,
    handleFileChange,
    removeCover,
    saving,
    save,
  };
}

export type GroupSettingsForm = ReturnType<typeof useGroupSettingsForm>;

/** Name, description and cover image. */
export function GeneralSettingsFields({ form }: { form: GroupSettingsForm }) {
  return (
    <>
      <div className="grid gap-2">
        <label className="text-sm font-medium" htmlFor="group-name">
          Name
        </label>
        <Input
          id="group-name"
          value={form.name}
          onChange={(e) => form.setName(e.target.value)}
          disabled={form.saving}
        />
      </div>

      <div className="grid gap-2">
        <label className="text-sm font-medium" htmlFor="group-description">
          Description
        </label>
        <Textarea
          id="group-description"
          value={form.description}
          onChange={(e) => form.setDescription(e.target.value)}
          rows={3}
          disabled={form.saving}
        />
      </div>

      <div className="grid gap-2">
        <span className="text-sm font-medium">Cover image</span>
        {form.preview ? (
          <div className="relative overflow-hidden rounded-lg border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={form.preview}
              alt="Preview"
              className="aspect-video w-full object-cover"
            />
            <button
              type="button"
              onClick={form.removeCover}
              className="absolute right-2 top-2 rounded-md bg-black/50 px-2 py-1 text-xs text-white hover:bg-black/70"
            >
              Remove
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => form.fileRef.current?.click()}
            className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground transition hover:border-indigo-300 hover:text-indigo-600"
          >
            <ImageIcon className="size-6" />
            Click to upload a cover image
          </button>
        )}
        <input
          ref={form.fileRef}
          type="file"
          accept="image/*"
          onChange={form.handleFileChange}
          disabled={form.saving}
          className="hidden"
        />
      </div>
    </>
  );
}

/** Who can see the group, and whether members' posts need approval. */
export function PrivacySettingsFields({ form }: { form: GroupSettingsForm }) {
  return (
    <>
      <ToggleRow
        title="Private group"
        description="Only members can see this group"
        checked={form.isPrivate}
        onChange={form.setIsPrivate}
      />
      <ToggleRow
        title="Auto-approve posts"
        description="Members' posts appear immediately, with no approval needed"
        checked={form.autoApprovePosts}
        onChange={form.setAutoApprovePosts}
      />
    </>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-indigo-600" : "bg-muted"}`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </button>
    </div>
  );
}

/** The red button, with its "are you sure" dialog. Admin only. */
export function DeleteGroupButton({
  groupId,
  disabled,
}: {
  groupId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteGroup(groupId);
      router.push("/");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div>
        <Button
          variant="destructive"
          onClick={() => setConfirming(true)}
          disabled={disabled}
        >
          Delete group
        </Button>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete group</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this group? Deleting this group
              will remove all posts from it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirming(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SettingsForm({
  onClose,
  ...props
}: GroupSettingsProps & { onClose: () => void }) {
  const form = useGroupSettingsForm(props);

  return (
    <div className="grid gap-4">
      <GeneralSettingsFields form={form} />
      <PrivacySettingsFields form={form} />

      <Button
        onClick={async () => {
          await form.save();
          onClose();
        }}
        disabled={form.saving}
      >
        {form.saving ? "Saving..." : "Save"}
      </Button>

      <hr className="border-t" />

      <DeleteGroupButton groupId={props.groupId} disabled={form.saving} />
    </div>
  );
}

/**
 * The admin's settings button and dialog, for desktop. On mobile the same
 * settings live in the group menu's drawer (see GroupMenu).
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
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Group settings</DialogTitle>
          <DialogDescription>
            Update your group name, description, cover, and visibility.
          </DialogDescription>
        </DialogHeader>
        <SettingsForm {...props} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
