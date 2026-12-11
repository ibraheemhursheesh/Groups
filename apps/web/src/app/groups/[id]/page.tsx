import { cn, containsArabic } from "@/lib/utils";
import { JoinButton } from "./join-button";
import { PostsWrapper } from "./posts-wrapper";
import { GroupActions } from "./leave-button";
import { MembersList } from "./members-list";
import { GroupSettingsDialog } from "./group-settings-dialog";
import { GroupMenu } from "./group-menu";
import { GroupFeedBridge } from "./group-feed-bridge";
import { GroupSearch } from "./group-search";
import { serverApi } from "@/lib/api/server";
import { isModerator } from "@groupss/shared/roles";
import { requireConfirmedHandle } from "@/app/lib/require-handle";
import Image from "next/image";

export default async function GroupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const api = await serverApi();
  const session = await api.getSession();
  requireConfirmedHandle(session);

  const data = await api.getGroupPageData(id);

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Group not found.</p>
      </div>
    );
  }

  const {
    organization,
    currentMember,
    currentUserImage,
    currentUserHandle,
    joinRequest,
    pendingRequests,
    pendingPosts,
    approvedPosts,
    approvedNextCursor,
    myPendingPosts,
    members,
  } = data;
  const org = organization;
  const metadata = typeof org.metadata === "string"
    ? JSON.parse(org.metadata || "{}")
    : (org.metadata || {});
  const isPublic = !metadata?.isPrivate;
  const autoApprovePosts = !!metadata?.autoApprovePosts;
  // Settings, deleting the group, and appointing subadmins stay the admin's;
  // moderating members and posts is shared with subadmins.
  const isAdmin = currentMember?.role === "admin";
  const canModerate = isModerator(currentMember?.role);
  const settings = {
    groupId: id,
    name: org.name,
    description: metadata?.description || "",
    logo: org.logo ?? null,
    isPrivate: !!metadata?.isPrivate,
    autoApprovePosts,
  };

  return (
    <GroupFeedBridge>
      <main className="mx-auto max-w-3xl px-4 py-12">
        <div className="mb-8">
          {org.logo && (
            <Image
              src={org.logo}
              alt={`${org.name} cover`}
              className="mb-6 aspect-video w-full rounded-xl border object-cover"
              width={700}
              height={400}
            />
          )}
          <div className="flex items-start justify-between gap-2">
            <h1
              dir="auto"
              className={cn(
                "min-w-0 text-2xl font-bold tracking-tight",
                containsArabic(org.name) && "font-arabic",
              )}
            >
              {org.name}
              {/* <span className="text-sm font-normal text-muted-foreground bg-amber-500/50   rounded-md px-2 py-1 ml-2">
                {currentMember?.role === "admin" ? " admin" : ""}
              </span> */}
            </h1>
            <div className="flex shrink-0 items-center">
              {/* For whoever can read the feed it searches. */}
              {(currentMember || isPublic) && (
                <GroupSearch
                  groupId={id}
                  currentUserId={currentMember?.userId ?? ""}
                  canModerate={canModerate}
                  viewOnly={!currentMember}
                />
              )}
              {/* Mobile only: settings, moderation queues and leaving, gathered
                  into one menu. Desktop keeps them where they are on the page. */}
              {currentMember && (
                <GroupMenu role={currentMember.role} settings={settings} />
              )}
            </div>
          </div>
          {metadata?.description && (
            <p
              dir="auto"
              className={cn(
                "mt-2 text-muted-foreground text-sm md:text-base",
                containsArabic(metadata.description) && "font-arabic",
              )}
            >
              {metadata.description}
            </p>
          )}
          {currentMember && (
            <div className="mt-2 flex items-center justify-between flex-wrap gap-4">
              <div className="flex items-center gap-2">
                {/* <p className="text-xs text-muted-foreground">
                  Role: {currentMember.role}
                </p> */}
                <MembersList
                  members={members}
                  currentUserId={currentMember.userId}
                  viewerRole={currentMember.role}
                  groupId={id}
                />
              </div>
              {isAdmin && (
                <div className="hidden md:block">
                  <GroupSettingsDialog {...settings} />
                </div>
              )}
            </div>
          )}
        </div>

        {!currentMember && !isPublic && (
          <JoinButton
            groupId={id}
            hasExistingRequest={!!joinRequest}
            isPublic={false}
          />
        )}

        {!currentMember && isPublic && (
          <>
            <PostsWrapper
              groupId={id}
              canModerate={false}
              currentUserId=""
              currentUserName={null}
              currentUserHandle={null}
              currentUserImage={null}
              viewOnly
              initialApprovedPosts={approvedPosts as any[]}
              initialNextCursor={approvedNextCursor}
              initialPendingPosts={[]}
              initialMyPendingPosts={[]}
              initialPendingRequests={[]}
            />
            <div className="mb-6">
              <JoinButton groupId={id} hasExistingRequest={false} isPublic />
            </div>
          </>
        )}

        {currentMember && (
          <>
            <PostsWrapper
              groupId={id}
              canModerate={canModerate}
              // The admin has the queues in the settings dialog; only
              // subadmins keep them as tabs above the desktop feed.
              queueTabs={!isAdmin}
              canPickForPreview={isAdmin}
              autoApprovePosts={autoApprovePosts}
              currentUserId={currentMember.userId}
              currentUserName={(currentMember as any).user?.name || null}
              currentUserHandle={currentUserHandle}
              currentUserImage={currentUserImage}
              initialApprovedPosts={approvedPosts as any[]}
              initialNextCursor={approvedNextCursor}
              initialPendingPosts={pendingPosts as any[]}
              initialMyPendingPosts={myPendingPosts as any[]}
              initialPendingRequests={pendingRequests as any[]}
            />

            <GroupActions groupId={id} isAdmin={isAdmin} />
          </>
        )}
      </main>
    </GroupFeedBridge>
  );
}
