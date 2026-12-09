"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { Drawer } from "vaul";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreHorizontal,
  Pencil,
  Trash2,
  Link2,
  Check,
  Eye,
  EyeOff,
} from "lucide-react";
import { useIsMobile, useBackButtonClose } from "@/components/ui/vaul-drawer";
import { copyToClipboard } from "@/lib/clipboard";

type PostActionMenuProps = {
  /**
   * The admin's control over the group's preview (what people see before they
   * join): whether the post is in it, and how to put it in or take it out.
   * The menu stays open until `onToggle` settles and shows its error if it
   * throws — the preview may already be full.
   */
  preview?: { picked: boolean; onToggle: () => Promise<void> };
  /** Path to the post, e.g. `/groups/x/post/y`; made absolute before copying. */
  postUrl: string;
  /** Only the author may edit. */
  canEdit: boolean;
  /** Owners and group admins may delete. */
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** The button that opens the menu, in place of the default "⋯" ghost button. */
  trigger?: ReactElement;
};

/**
 * Post overflow menu. On desktop it is a plain dropdown; on mobile it becomes a
 * YouTube-style bottom drawer — a rounded card that floats inset from the left,
 * right, and bottom edges rather than the full-width sheet vaul ships by
 * default (see {@link VaulDrawer}). Copy link is offered to everyone; Edit,
 * Delete and the group-preview toggle appear per the caller's permissions.
 */
export function PostActionMenu({
  preview,
  postUrl,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
  trigger = (
    <Button variant="ghost" size="xs">
      <MoreHorizontal className="size-4" />
    </Button>
  ),
}: PostActionMenuProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [previewSaving, setPreviewSaving] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Let Android's Back button close the drawer instead of navigating away.
  // The desktop dropdown shares `open` but leaves history alone.
  useBackButtonClose(open && isMobile, () => setOpen(false));

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) setPreviewError(null);
  };

  const previewLabel = previewSaving
    ? "Saving…"
    : preview?.picked
      ? "Remove from group preview"
      : "Show in group preview";

  const handleTogglePreview = async () => {
    if (!preview || previewSaving) return;
    setPreviewSaving(true);
    setPreviewError(null);
    try {
      await preview.onToggle();
      setOpen(false);
    } catch (error) {
      setPreviewError(
        error instanceof Error
          ? error.message
          : "Couldn't change the group preview. Try again.",
      );
    } finally {
      setPreviewSaving(false);
    }
  };

  const handleCopy = async () => {
    await copyToClipboard(new URL(postUrl, window.location.origin).toString());
    // Flash "Copied" in place, then let the menu dismiss itself.
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => {
      setCopied(false);
      setOpen(false);
    }, 1000);
  };

  if (isMobile) {
    return (
      <Drawer.Root open={open} onOpenChange={changeOpen}>
        <Drawer.Trigger asChild>{trigger}</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40" />
          {/* The left/right space lives on Content's fixed inset (left-2/right-2)
              rather than a margin, so no child layout can stretch it away. Content
              still sits flush to the bottom edge so vaul's slide-to-close fully
              hides it; the bottom gap is the card's own mb-2. */}
          <Drawer.Content className="fixed bottom-0 left-2 right-2 z-50 outline-none">
            <div className="mb-2 overflow-hidden rounded-md bg-background pb-2 shadow-xl">
              <Drawer.Handle className="mx-auto mt-3 mb-2 bg-muted" />
              <div className="flex flex-col">
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-5 px-5 py-3 text-left text-[15px] transition-colors hover:bg-muted active:bg-muted"
                >
                  {copied ? (
                    <Check className="size-5 shrink-0" />
                  ) : (
                    <Link2 className="size-5 shrink-0" />
                  )}
                  {copied ? "Copied" : "Copy link"}
                </button>
                {preview && (
                  <button
                    onClick={handleTogglePreview}
                    disabled={previewSaving}
                    className="flex items-center gap-5 px-5 py-3 text-left text-[15px] transition-colors hover:bg-muted active:bg-muted disabled:opacity-60"
                  >
                    {preview.picked ? (
                      <EyeOff className="size-5 shrink-0" />
                    ) : (
                      <Eye className="size-5 shrink-0" />
                    )}
                    <span className="flex min-w-0 flex-col">
                      {previewLabel}
                      {previewError && (
                        <span className="text-xs text-red-600">
                          {previewError}
                        </span>
                      )}
                    </span>
                  </button>
                )}
                {canEdit && (
                  <button
                    onClick={() => {
                      setOpen(false);
                      onEdit();
                    }}
                    className="flex items-center gap-5 px-5 py-3 text-left text-[15px] transition-colors hover:bg-muted active:bg-muted"
                  >
                    <Pencil className="size-5 shrink-0" />
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button
                    onClick={() => {
                      setOpen(false);
                      onDelete();
                    }}
                    className="flex items-center gap-5 px-5 py-3 text-left text-[15px] text-red-600 transition-colors hover:bg-muted active:bg-muted"
                  >
                    <Trash2 className="size-5 shrink-0" />
                    Delete
                  </button>
                )}
              </div>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <DropdownMenu open={open} onOpenChange={changeOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={handleCopy}>Copy link</DropdownMenuItem>
        {preview && (
          <DropdownMenuItem
            disabled={previewSaving}
            // Stay open until the server answers, so a refusal can be shown.
            onSelect={(e) => {
              e.preventDefault();
              handleTogglePreview();
            }}
          >
            {previewLabel}
          </DropdownMenuItem>
        )}
        {previewError && (
          <p className="max-w-60 px-1.5 py-1 text-xs text-destructive">
            {previewError}
          </p>
        )}
        {canEdit && <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>}
        {canDelete && (
          <DropdownMenuItem onClick={onDelete}>Delete</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
