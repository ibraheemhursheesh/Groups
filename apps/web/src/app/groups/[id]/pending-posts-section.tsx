"use client";

import { Button } from "@/components/ui/button";
import { cn, containsArabic } from "@/lib/utils";
import { PostImages } from "./post-images";
import { LinkPreviewCard } from "@/components/link-preview-card";
import type { LinkPreview } from "@groupss/shared/links";
import { PollBlock } from "./poll-block";
import type { PollResults } from "@groupss/shared/poll";

type PendingPost = {
  id: string;
  userId: string;
  userName: string | null;
  userHandle?: string | null;
  userImage: string | null;
  content: string;
  images: string[];
  linkPreview: LinkPreview | null;
  poll: PollResults | null;
  createdAt: Date;
};

export function PendingPostsSection({
  posts,
  onApprove,
  onReject,
  className,
}: {
  posts: PendingPost[];
  onApprove: (postId: string) => Promise<void>;
  onReject: (postId: string) => Promise<void>;
  className?: string;
}) {
  return (
    <div className={cn("mb-6 rounded-xl border p-4", className)}>
      {/* <h3 className="mb-3 font-semibold">Pending posts ({posts.length})</h3> */}
      <ul className="space-y-3">
        {posts.map((post) => (
          <li key={post.id} className="overflow-hidden rounded-lg bg-muted/50">
            <div className="flex items-center justify-between px-4 pt-3">
              <div className="flex items-center gap-2">
                {post.userImage ? (
                  <img
                    src={post.userImage}
                    alt={post.userName || ""}
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground">
                    {(post.userName || post.userId).charAt(0).toUpperCase()}
                  </div>
                )}
                <span className="text-xs text-muted-foreground">
                  {post.userName || post.userId}
                </span>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => onApprove(post.id)}
                >
                  Approve
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onReject(post.id)}
                >
                  Reject
                </Button>
              </div>
            </div>
            <p
              dir="auto"
              className={cn(
                "px-4 pb-4 pt-2 text-sm whitespace-pre-wrap",
                containsArabic(post.content) && "font-arabic",
              )}
            >
              {post.content}
            </p>
            <PostImages images={post.images} />
            {/* Read-only: an admin is judging the question, not answering it. */}
            {post.poll && (
              <PollBlock poll={post.poll} canVote={false} className="mx-4 mb-3" />
            )}
            {post.linkPreview && (
              <LinkPreviewCard preview={post.linkPreview} className="mx-4 mb-3" />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
