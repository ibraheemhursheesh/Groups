import { notFound } from "next/navigation";
import { serverApi } from "@/lib/api/server";
import { requireConfirmedHandle } from "@/app/lib/require-handle";
import { PostPageClient } from "./post-page-client";

const single = (value: string | string[] | undefined) =>
  typeof value === "string" && value ? value : null;

export default async function PostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; postId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ id: groupId, postId }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const api = await serverApi();
  const session = await api.getSession();
  if (!session) notFound();

  requireConfirmedHandle(session);

  const page = await api.getPostPage(postId);
  if (!page || page.post.groupId !== groupId) notFound();

  const { post, comments, currentUser } = page;

  // Set by a comment notification: the comment to scroll to and flash, and the
  // top-level comment whose replies hold it when it is a reply.
  const highlightCommentId = single(query.comment);
  const highlightThreadId = single(query.thread);

  return (
    <PostPageClient
      // Following a second notification for this same post only changes the
      // search params, which would keep the client state, comments included,
      // from the first visit. Remounting picks up the new comment.
      key={highlightCommentId ?? ""}
      groupId={groupId}
      post={post}
      initialComments={comments}
      currentUserId={currentUser.id}
      currentUserName={currentUser.name}
      currentUserHandle={currentUser.handle}
      currentUserImage={currentUser.image}
      highlightCommentId={highlightCommentId}
      highlightThreadId={highlightThreadId}
    />
  );
}
