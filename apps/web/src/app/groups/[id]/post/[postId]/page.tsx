import { notFound } from "next/navigation";
import { serverApi } from "@/lib/api/server";
import { requireConfirmedHandle } from "@/app/lib/require-handle";
import { PostPageClient } from "./post-page-client";

export default async function PostPage({
  params,
}: {
  params: Promise<{ id: string; postId: string }>;
}) {
  const { id: groupId, postId } = await params;
  const api = await serverApi();
  const session = await api.getSession();
  if (!session) notFound();

  requireConfirmedHandle(session);

  const page = await api.getPostPage(postId);
  if (!page || page.post.groupId !== groupId) notFound();

  const { post, comments, currentUser } = page;

  return (
    <PostPageClient
      groupId={groupId}
      post={post}
      initialComments={comments}
      currentUserId={currentUser.id}
      currentUserName={currentUser.name}
      currentUserHandle={currentUser.handle}
      currentUserImage={currentUser.image}
    />
  );
}
