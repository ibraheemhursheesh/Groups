import type {
  CommentItem,
  CreatedProfilePost,
  CreateGroupResult,
  CreatePostResult,
  EditCommentResult,
  EditPostResult,
  FeedPage,
  GroupPageData,
  HandleCheckResult,
  HomeGroups,
  LikeResult,
  MemberSearchResult,
  MyPendingPost,
  NotificationFeed,
  PendingJoinRequest,
  PendingPost,
  PollVoteResult,
  PostPageData,
  PreviewPost,
  ProfilePostsPage,
  ProfileSummary,
  Session,
  SetHandleResult,
  SharePostResult,
  UpdateProfileResult,
  VideoUploadTarget,
} from "@groupss/shared/api-types";
import type { LinkPreview } from "@groupss/shared/links";
import type { AssignableRole } from "@groupss/shared/roles";
import { SEARCH_PAGE_SIZE } from "@groupss/shared/search";
import { orNull, type Requester, type SendOptions } from "./http";

const seg = encodeURIComponent;

/** Reads a required id the caller put on a form, as the old actions did. */
function idFrom(formData: FormData, key: string): string {
  const value = formData.get(key);
  if (typeof value !== "string" || !value) {
    throw new Error(`Missing ${key}`);
  }
  return seg(value);
}

/**
 * Every API call the web app makes, named and shaped like the server actions
 * they replace so call sites only changed their import. The same table backs
 * the browser client (`./browser`) and the server-component client
 * (`./server`); only how a request is sent differs.
 */
export function createEndpoints(api: Requester) {
  return {
    // ---- Session -----------------------------------------------------------

    getSession: () => api.get<Session | null>("/api/auth/get-session"),

    // ---- Home & groups -----------------------------------------------------

    listHomeGroups: () => api.get<HomeGroups>("/api/me/home-groups"),

    createGroup: (formData: FormData) =>
      api.send<CreateGroupResult>("POST", "/api/groups", formData),

    getGroupPageData: (groupId: string) =>
      orNull(api.get<GroupPageData>(`/api/groups/${seg(groupId)}`)),

    updateGroupSettings: (formData: FormData) =>
      api.send<void>("PATCH", `/api/groups/${idFrom(formData, "groupId")}`, formData),

    deleteGroup: (groupId: string) =>
      api.send<void>("DELETE", `/api/groups/${seg(groupId)}`),

    requestToJoin: (groupId: string) =>
      api.send<void>("POST", `/api/groups/${seg(groupId)}/join`),

    leaveGroup: (groupId: string) =>
      api.send<void>("POST", `/api/groups/${seg(groupId)}/leave`),

    handleJoinRequest: (
      requestId: string,
      groupId: string,
      action: "approve" | "reject",
    ) =>
      api.send<void>(
        "POST",
        `/api/groups/${seg(groupId)}/join-requests/${seg(requestId)}`,
        { action },
      ),

    getJoinRequests: (groupId: string) =>
      api.get<PendingJoinRequest[]>(`/api/groups/${seg(groupId)}/join-requests`),

    kickMember: (memberId: string, groupId: string) =>
      api.send<void>(
        "DELETE",
        `/api/groups/${seg(groupId)}/members/${seg(memberId)}`,
      ),

    setMemberRole: (memberId: string, groupId: string, role: AssignableRole) =>
      api.send<void>(
        "PATCH",
        `/api/groups/${seg(groupId)}/members/${seg(memberId)}`,
        { role },
      ),

    transferOwnership: (memberId: string, groupId: string) =>
      api.send<void>(
        "POST",
        `/api/groups/${seg(groupId)}/members/${seg(memberId)}/ownership`,
      ),

    searchGroupMembers: (groupId: string, query: string) =>
      api.get<MemberSearchResult[]>(
        `/api/groups/${seg(groupId)}/members/search`,
        { q: query },
      ),

    // ---- Group preview -----------------------------------------------------

    getPreviewPosts: (groupId: string) =>
      api.get<PreviewPost[]>(`/api/groups/${seg(groupId)}/preview-posts`),

    addPreviewPost: (postId: string, groupId: string) =>
      api.send<void>(
        "PUT",
        `/api/groups/${seg(groupId)}/preview-posts/${seg(postId)}`,
      ),

    removePreviewPost: (postId: string, groupId: string) =>
      api.send<void>(
        "DELETE",
        `/api/groups/${seg(groupId)}/preview-posts/${seg(postId)}`,
      ),

    // ---- Group posts -------------------------------------------------------

    getApprovedPosts: (groupId: string, cursor?: string | null, limit = 10) =>
      api.get<FeedPage>(`/api/groups/${seg(groupId)}/posts`, { cursor, limit }),

    searchGroupPosts: (
      groupId: string,
      query: string,
      cursor?: string | null,
      limit = SEARCH_PAGE_SIZE,
    ) =>
      api.get<FeedPage>(`/api/groups/${seg(groupId)}/posts/search`, {
        q: query,
        cursor,
        limit,
      }),

    getPendingPosts: (groupId: string) =>
      api.get<PendingPost[]>(`/api/groups/${seg(groupId)}/pending-posts`),

    getMyPendingPosts: (groupId: string) =>
      api.get<MyPendingPost[]>(`/api/groups/${seg(groupId)}/my-pending-posts`),

    createPost: (formData: FormData) =>
      api.send<CreatePostResult>(
        "POST",
        `/api/groups/${idFrom(formData, "groupId")}/posts`,
        formData,
      ),

    editPost: (formData: FormData) =>
      api.send<EditPostResult>(
        "PATCH",
        `/api/groups/${idFrom(formData, "groupId")}/posts/${idFrom(formData, "postId")}`,
        formData,
      ),

    deletePost: (postId: string, groupId: string) =>
      api.send<void>(
        "DELETE",
        `/api/groups/${seg(groupId)}/posts/${seg(postId)}`,
      ),

    handlePostApproval: (
      postId: string,
      groupId: string,
      action: "approve" | "reject",
    ) =>
      api.send<void>(
        "POST",
        `/api/groups/${seg(groupId)}/posts/${seg(postId)}/moderation`,
        { action },
      ),

    sharePost: async (formData: FormData) => {
      const { id } = await api.send<SharePostResult>(
        "POST",
        `/api/groups/${idFrom(formData, "groupId")}/shares`,
        formData,
      );
      return id;
    },

    createVideoUploadUrl: (groupId: string, ext: string) =>
      api.send<VideoUploadTarget>(
        "POST",
        `/api/groups/${seg(groupId)}/video-uploads`,
        { ext },
      ),

    toggleLikePost: (postId: string) =>
      api.send<LikeResult>("POST", `/api/posts/${seg(postId)}/like`),

    recordPostViews: (postIds: string[], options?: SendOptions) =>
      api.send<void>("POST", "/api/posts/views", { postIds }, options),

    votePoll: (postId: string, optionId: string) =>
      api.send<PollVoteResult>("POST", `/api/posts/${seg(postId)}/poll-vote`, {
        optionId,
      }),

    // ---- Post page & comments ---------------------------------------------

    getPostPage: (postId: string) =>
      orNull(api.get<PostPageData>(`/api/posts/${seg(postId)}`)),

    createComment: (
      postId: string,
      content: string,
      parentId?: string,
      images: File[] = [],
    ) => {
      const path = `/api/posts/${seg(postId)}/comments`;
      if (images.length === 0) {
        return api.send<CommentItem>("POST", path, {
          content,
          parentId: parentId ?? null,
        });
      }
      const form = new FormData();
      form.set("content", content);
      if (parentId) form.set("parentId", parentId);
      for (const image of images) form.append("images", image);
      return api.send<CommentItem>("POST", path, form);
    },

    getReplies: (parentId: string) =>
      api.get<CommentItem[]>(`/api/comments/${seg(parentId)}/replies`),

    toggleLikeComment: (commentId: string) =>
      api.send<LikeResult>("POST", `/api/comments/${seg(commentId)}/like`),

    updateComment: (commentId: string, content: string) =>
      api.send<EditCommentResult>("PATCH", `/api/comments/${seg(commentId)}`, {
        content,
      }),

    deleteComment: (commentId: string) =>
      api.send<void>("DELETE", `/api/comments/${seg(commentId)}`),

    // ---- Notifications -----------------------------------------------------

    getNotifications: () => api.get<NotificationFeed>("/api/notifications"),

    markNotificationsRead: () =>
      api.send<void>("POST", "/api/notifications/read"),

    acknowledgeNotification: (notificationId: string) =>
      api.send<void>(
        "POST",
        `/api/notifications/${seg(notificationId)}/acknowledge`,
      ),

    // ---- Profiles & handles -----------------------------------------------

    getProfileByHandle: (handle: string) =>
      orNull(api.get<ProfileSummary>(`/api/profiles/${seg(handle)}`)),

    getProfilePosts: (handle: string, cursor?: string | null, limit?: number) =>
      api.get<ProfilePostsPage>(`/api/profiles/${seg(handle)}/posts`, {
        cursor,
        limit,
      }),

    createProfilePost: (formData: FormData) =>
      api.send<CreatedProfilePost>("POST", "/api/me/profile-posts", formData),

    updateProfile: (formData: FormData) =>
      api.send<UpdateProfileResult>("PATCH", "/api/me/profile", formData),

    checkHandleAvailability: (handle: string) =>
      api.get<HandleCheckResult>("/api/me/handle-availability", { handle }),

    setHandle: (handle: string) =>
      api.send<SetHandleResult>("PUT", "/api/me/handle", { handle }),

    // ---- Misc --------------------------------------------------------------

    getLinkPreview: (url: string) =>
      api.get<LinkPreview | null>("/api/link-preview", { url }),

    seedTestAccounts: () => api.send<void>("POST", "/api/dev/seed"),
  };
}

export type Endpoints = ReturnType<typeof createEndpoints>;
