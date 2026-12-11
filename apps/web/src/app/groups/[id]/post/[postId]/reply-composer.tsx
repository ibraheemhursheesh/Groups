"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import imageCompression from "browser-image-compression";
import { ImageIcon, LoaderCircle, X } from "lucide-react";
import { MAX_COMMENT_IMAGES } from "@groupss/shared/comments";
import { containsArabic } from "@/lib/utils";

// The same settings the post composer uses.
const COMPRESSION_OPTIONS = { maxSizeMB: 0.3, useWebWorker: true };

const placementClass = {
  // Pinned above the bottom nav on mobile (whose bar is 3rem tall plus the
  // safe area), back in flow under the post from md up.
  page: "fixed inset-x-0 bottom-[calc(3rem+env(safe-area-inset-bottom))] z-40 border-t md:static md:z-auto md:border-t-0 md:border-b",
  inline: "border-b",
  docked: "border-t",
};

type Attachment = {
  key: number;
  /** Object URL of the picked file, for the thumbnail. */
  previewUrl: string;
  /** The file to upload: null while it is still being compressed. */
  file: File | null;
};

/**
 * The reply box under a post: text that grows to a few lines before it
 * scrolls, and up to {@link MAX_COMMENT_IMAGES} images, picked or pasted.
 *
 * Enter sends and Shift+Enter starts a new line, as in the inline comment
 * editor, except on touch screens: their keyboards have no Shift, so there
 * Enter starts a new line and the Reply button sends.
 *
 * The box clears as soon as the reply is handed to `onSubmit`, which shows it
 * at once. If `onSubmit` rejects, the draft comes back unless something new
 * has been typed or attached since.
 */
export function ReplyComposer({
  textareaRef,
  currentUserName,
  currentUserImage,
  replyingTo,
  onCancelReply,
  onSubmit,
  placement = "page",
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  currentUserName: string | null;
  currentUserImage: string | null;
  replyingTo: { id: string; userName: string } | null;
  onCancelReply: () => void;
  onSubmit: (text: string, images: File[]) => Promise<void>;
  /**
   * "page": pinned above the bottom nav on mobile, under the post from md up.
   * "inline": under the post at every size. "docked": the last thing in its
   * container, which keeps it in view (the bottom of a sheet).
   */
  placement?: "page" | "inline" | "docked";
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const nextKey = useRef(0);

  // Mirrors for the callbacks that outlive a render: the unmount cleanup and
  // a failed send deciding whether the box is still empty.
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const textRef = useRef(text);
  textRef.current = text;

  useEffect(
    () => () => {
      for (const a of attachmentsRef.current) URL.revokeObjectURL(a.previewUrl);
    },
    [],
  );

  // Grow with the text up to max-h-40, then scroll. Set by hand rather than
  // with field-sizing, which Safari and Firefox don't support.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text, textareaRef]);

  const compressing = attachments.some((a) => !a.file);
  const canSend =
    !compressing && (text.trim().length > 0 || attachments.length > 0);

  const addImages = async (picked: File[]) => {
    const images = picked.filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return;

    const room = MAX_COMMENT_IMAGES - attachmentsRef.current.length;
    if (images.length > room) {
      setError(`A reply can have up to ${MAX_COMMENT_IMAGES} images.`);
    } else {
      setError(null);
    }
    const accepted = images.slice(0, Math.max(0, room));
    if (accepted.length === 0) return;

    const added = accepted.map((file) => ({
      key: nextKey.current++,
      previewUrl: URL.createObjectURL(file),
      file: null,
    }));
    setAttachments((prev) => [...prev, ...added]);

    await Promise.all(
      accepted.map(async (original, i) => {
        let file: File;
        try {
          file = await imageCompression(original, COMPRESSION_OPTIONS);
        } catch {
          file = original;
        }
        // A thumbnail removed while compressing is simply not found here.
        setAttachments((prev) =>
          prev.map((a) => (a.key === added[i].key ? { ...a, file } : a)),
        );
      }),
    );
  };

  const removeAttachment = (key: number) => {
    const gone = attachmentsRef.current.find((a) => a.key === key);
    if (gone) URL.revokeObjectURL(gone.previewUrl);
    setAttachments((prev) => prev.filter((a) => a.key !== key));
    setError(null);
  };

  const submit = () => {
    if (!canSend) return;
    const draftText = text;
    const draftFiles = attachments.map((a) => a.file!);

    for (const a of attachments) URL.revokeObjectURL(a.previewUrl);
    setAttachments([]);
    setText("");
    setError(null);

    onSubmit(draftText.trim(), draftFiles).catch(() => {
      setError("Couldn't post your reply. Try again.");
      if (textRef.current || attachmentsRef.current.length > 0) return;
      setText(draftText);
      setAttachments(
        draftFiles.map((file) => ({
          key: nextKey.current++,
          previewUrl: URL.createObjectURL(file),
          file,
        })),
      );
    });
  };

  return (
    <div className={`flex items-start gap-3 bg-background px-4 py-3 ${placementClass[placement]}`}>
      {/* 5px down centers the 32px avatar on the box's first 42px line. */}
      {currentUserImage ? (
        <img
          src={currentUserImage}
          alt=""
          className="mt-[5px] size-8 shrink-0 rounded-full object-cover"
        />
      ) : (
        <div className="mt-[5px] flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
          {(currentUserName || "U").charAt(0).toUpperCase()}
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {replyingTo && (
          <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
            <span>
              Replying to{" "}
              <span className="text-primary">@{replyingTo.userName}</span>
            </span>
            <button
              type="button"
              onClick={onCancelReply}
              aria-label="Cancel reply"
              className="ml-1 font-medium hover:text-foreground"
            >
              ✕
            </button>
          </div>
        )}

        {/* A pill while it is one line high (the radius is half its 42px),
            a rounded box once it grows. */}
        <div className="rounded-[21px] border transition focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
          {attachments.length > 0 && (
            <div className="flex gap-2 overflow-x-auto px-3 pt-3">
              {attachments.map((a) => (
                <div
                  key={a.key}
                  className="relative size-16 shrink-0 overflow-hidden rounded-lg border"
                >
                  <img
                    src={a.previewUrl}
                    alt=""
                    className="size-full object-cover"
                  />
                  {!a.file && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                      <LoaderCircle className="size-4 animate-spin text-white" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => removeAttachment(a.key)}
                    aria-label="Remove image"
                    className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* The buttons stay on the bottom line as the text grows. */}
          <div className="flex items-end">
            <textarea
              ref={textareaRef}
              rows={1}
              dir="auto"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) {
                  return;
                }
                if (window.matchMedia("(pointer: coarse)").matches) return;
                e.preventDefault();
                submit();
              }}
              onPaste={(e) => {
                const images = Array.from(e.clipboardData.files).filter((f) =>
                  f.type.startsWith("image/"),
                );
                if (images.length === 0) return;
                // Keep any text that came along; otherwise the browser would
                // paste the image's file name.
                if (!e.clipboardData.getData("text/plain")) e.preventDefault();
                void addImages(images);
              }}
              placeholder={
                replyingTo
                  ? `Reply to ${replyingTo.userName}...`
                  : "Write your reply"
              }
              className={`max-h-40 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2.5 pr-1 pl-4 text-[15px] leading-5 outline-none placeholder:text-muted-foreground${containsArabic(text) ? " font-arabic" : ""}`}
            />
            <div className="flex shrink-0 items-center gap-0.5 py-1 pr-1">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={attachments.length >= MAX_COMMENT_IMAGES}
                aria-label="Add images"
                className="rounded-full p-[7px] text-muted-foreground transition hover:bg-muted hover:text-primary disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
              >
                <ImageIcon className="size-[18px]" />
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                className="rounded-full bg-primary px-3.5 py-1.5 text-sm leading-5 font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40 disabled:hover:bg-primary"
              >
                Reply
              </button>
            </div>
          </div>
        </div>

        {error && <p className="mt-1 px-2 text-xs text-destructive">{error}</p>}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            // Cleared so picking the same file again still fires a change.
            e.target.value = "";
            void addImages(files);
          }}
        />
      </div>
    </div>
  );
}
