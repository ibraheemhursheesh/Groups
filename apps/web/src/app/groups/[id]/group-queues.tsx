"use client";

import { cn, containsArabic } from "@/lib/utils";
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import type {
  MyPendingPost,
  PendingJoinRequest,
  PendingPost,
  PreviewPost,
} from "@groupss/shared/api-types";
import {
  getJoinRequests,
  getMyPendingPosts,
  getPendingPosts,
  getPreviewPosts,
  handleJoinRequest,
  handlePostApproval,
  removePreviewPost,
} from "@/lib/api/browser";
import { PreviewPostCard } from "@/components/preview-post-card";
import { PendingPostsSection } from "./pending-posts-section";
import { PendingRequestsSection } from "./pending-requests-section";
import { PostImages } from "./post-images";
import { PostVideo } from "./post-video";
import { PollBlock } from "./poll-block";
import { useAnnounceQueueDecision } from "./group-feed-bridge";

/**
 * Loads a queue when the panel mounts — that is, each time the menu opens it —
 * so what it shows is current rather than whatever the page loaded with.
 */
function useQueue<T>(load: () => Promise<T[]>) {
  const [items, setItems] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setItems(data),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [load]);

  return { items, setItems, failed };
}

function QueueStatus({
  failed,
  loading,
  empty,
  emptyText,
}: {
  failed: boolean;
  loading: boolean;
  empty: boolean;
  emptyText: string;
}) {
  const text = failed
    ? "Couldn't load this. Try again."
    : loading
      ? "Loading…"
      : empty
        ? emptyText
        : null;
  if (!text) return null;
  return (
    <p className="py-10 text-center text-sm text-muted-foreground">{text}</p>
  );
}

/** Every post awaiting approval, for the admin and subadmins to approve or reject. */
export function PendingPostsPanel({ groupId }: { groupId: string }) {
  const load = useCallback(() => getPendingPosts(groupId), [groupId]);
  const { items, setItems, failed } = useQueue<PendingPost>(load);
  const announce = useAnnounceQueueDecision();

  const decide = async (postId: string, action: "approve" | "reject") => {
    const post = items?.find((p) => p.id === postId);
    setItems((prev) => prev?.filter((p) => p.id !== postId) ?? null);
    await handlePostApproval(postId, groupId, action);
    if (post) announce({ kind: "post", post, action });
  };

  return (
    <>
      <QueueStatus
        failed={failed}
        loading={items === null}
        empty={items?.length === 0}
        emptyText="No posts waiting for approval."
      />
      {items && items.length > 0 && (
        <PendingPostsSection
          posts={items}
          onApprove={(id) => decide(id, "approve")}
          onReject={(id) => decide(id, "reject")}
          className="mb-0 border-0 p-0"
        />
      )}
    </>
  );
}

/** People asking to join, for the admin and subadmins to let in or turn away. */
export function JoinRequestsPanel({ groupId }: { groupId: string }) {
  const load = useCallback(() => getJoinRequests(groupId), [groupId]);
  const { items, setItems, failed } = useQueue<PendingJoinRequest>(load);
  const announce = useAnnounceQueueDecision();

  const decide = async (requestId: string, action: "approve" | "reject") => {
    setItems((prev) => prev?.filter((r) => r.id !== requestId) ?? null);
    await handleJoinRequest(requestId, groupId, action);
    announce({ kind: "join-request", requestId });
  };

  return (
    <>
      <QueueStatus
        failed={failed}
        loading={items === null}
        empty={items?.length === 0}
        emptyText="No one is waiting to join."
      />
      {items && items.length > 0 && (
        <PendingRequestsSection
          requests={items}
          onApprove={(id) => decide(id, "approve")}
          onReject={(id) => decide(id, "reject")}
          className="border-0 p-0"
        />
      )}
    </>
  );
}

/**
 * The posts the admin picked for the group's preview, as people previewing
 * the group see them, each with a button to take it out. Posts go in from
 * their own menu in the feed, not from here.
 */
export function PreviewPostsPanel({ groupId }: { groupId: string }) {
  const load = useCallback(() => getPreviewPosts(groupId), [groupId]);
  const { items, setItems, failed } = useQueue<PreviewPost>(load);
  const announce = useAnnounceQueueDecision();

  const remove = async (postId: string) => {
    setItems((prev) => prev?.filter((p) => p.id !== postId) ?? null);
    try {
      await removePreviewPost(postId, groupId);
      // The feed's menu for this post offers to add it again.
      announce({ kind: "preview-removed", postId });
    } catch {
      // Put back whatever the server still has.
      load().then(setItems, () => {});
    }
  };

  return (
    <>
      <p className="mb-4 text-sm text-muted-foreground">
        Anyone looking at the group before joining sees these, even if the
        group is private.
      </p>
      <QueueStatus
        failed={failed}
        loading={items === null}
        empty={items?.length === 0}
        emptyText="No posts picked yet. Choose “Show in group preview” from a post's ⋯ menu."
      />
      {items && items.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((post) => (
            <li key={post.id} className="flex">
              <PreviewPostCard post={post} className="w-full">
                <button
                  type="button"
                  onClick={() => remove(post.id)}
                  aria-label="Remove from group preview"
                  className="flex size-7 items-center justify-center rounded-full bg-background/90 shadow-sm ring-1 ring-border transition hover:bg-background"
                >
                  <X className="size-4" />
                </button>
              </PreviewPostCard>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A member's own posts still waiting for a moderator. Read-only. */
export function MyPendingPostsPanel({ groupId }: { groupId: string }) {
  const load = useCallback(() => getMyPendingPosts(groupId), [groupId]);
  const { items, failed } = useQueue<MyPendingPost>(load);

  return (
    <>
      <QueueStatus
        failed={failed}
        loading={items === null}
        empty={items?.length === 0}
        emptyText="You have no posts waiting for approval."
      />
      {items && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((post) => (
            <li key={post.id} className="overflow-hidden rounded-lg bg-muted/50">
              {post.content && (
                <p
                  dir="auto"
                  className={cn(
                    "whitespace-pre-wrap px-4 pt-3 text-sm",
                    containsArabic(post.content) && "font-arabic",
                  )}
                >
                  {post.content}
                </p>
              )}
              {post.videos.length > 0 ? (
                <div className="mt-2">
                  <PostVideo video={post.videos[0]} />
                </div>
              ) : (
                <PostImages images={post.images} />
              )}
              {/* Nobody can answer a poll that is still awaiting approval,
                  so the author sees the choices, not a ballot. */}
              {post.poll && (
                <PollBlock poll={post.poll} canVote={false} className="mx-4 mt-3" />
              )}
              <p className="px-4 pb-3 pt-2 text-xs text-muted-foreground">
                Waiting for approval
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
