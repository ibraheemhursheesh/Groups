// The wire contract between apps/api and apps/web. The API's services are
// annotated with these types and the web client's endpoint functions return
// them, so a change on one side that the other doesn't expect fails typecheck
// instead of failing at runtime.
//
// Dates are typed as `Date`: they cross the wire as ISO strings and the web
// client revives them (see `reviveDates` in ./json), so components keep the
// `Date` values they had when these were server actions.

import type { LinkPreview } from "./links";
import type { PostVideo } from "./media";
import type { PollResults } from "./poll";

/** Every error response from the API has this body. */
export type ApiErrorBody = { error: string };

// ---- Session ---------------------------------------------------------------

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  handle?: string | null;
  handleConfirmed?: boolean | null;
  isAnonymous?: boolean | null;
};

export type Session = {
  user: SessionUser;
  session: { id: string; userId: string; token: string; expiresAt: Date };
};

// ---- Home ------------------------------------------------------------------

export type HomeGroup = {
  id: string;
  name: string;
  logo: string | null;
  /** From the group's metadata; "" when it has none. */
  description: string;
  /**
   * How many posts the admin picked for the group's preview, so the preview
   * drawer can make room for them before they arrive.
   */
  previewPostCount: number;
};

export type HomeGroups = { joined: HomeGroup[]; discover: HomeGroup[] };

export type CreateGroupResult = { id: string };

// ---- Posts -----------------------------------------------------------------

/** A post as the group feed and the post page render it. */
export type FeedPost = {
  id: string;
  userId: string;
  userName: string | null;
  userHandle: string | null;
  userImage: string | null;
  content: string;
  images: string[];
  videos: PostVideo[];
  linkPreview: LinkPreview | null;
  poll: PollResults | null;
  createdAt: Date;
  approvedAt: Date | null;
  originalPostId: string | null;
  likeCount: number;
  hasLiked: boolean;
  /** Comments on the post itself, not replies to them: the post page's count. */
  commentCount: number;
  /**
   * How many times people other than the author have seen the post, each
   * person counting at most once per VIEW_COOLDOWN_MS (see ./views).
   */
  viewCount: number;
  origContent: string | null;
  origImages: string[] | null;
  origVideos: PostVideo[] | null;
  origUserName: string | null;
  origUserImage: string | null;
  origCreatedAt: Date | null;
  /** Whether the admin picked this post for the group's preview. */
  pickedForPreview: boolean;
};

export type FeedPage = { posts: FeedPost[]; nextCursor: string | null };

/**
 * A post the admin picked to show people previewing the group, cut down to
 * what a card in the preview needs. A share shows the post it quotes where it
 * has nothing of its own.
 */
export type PreviewPost = {
  id: string;
  userName: string | null;
  userImage: string | null;
  content: string;
  /** The first image, a video's poster, or a link card's image. */
  thumbnail: string | null;
  /** The post's media is a video, so the card marks the thumbnail as one. */
  isVideo: boolean;
  createdAt: Date;
};

/** A post waiting in the admin's moderation queue. */
export type PendingPost = {
  id: string;
  userId: string;
  userName: string | null;
  userImage: string | null;
  content: string;
  images: string[];
  videos: PostVideo[];
  linkPreview: LinkPreview | null;
  poll: PollResults | null;
  createdAt: Date;
};

/** The viewer's own post, waiting for approval. */
export type MyPendingPost = {
  id: string;
  content: string;
  images: string[];
  videos: PostVideo[];
  poll: PollResults | null;
  createdAt: Date;
};

export type CreatePostResult = { id: string; poll: PollResults | null };
export type EditPostResult = { images: string[]; linkPreview: LinkPreview | null };
export type SharePostResult = { id: string };
export type LikeResult = { liked: boolean; likeCount: number };
export type EditCommentResult = { content: string };
export type PollVoteResult = {
  counts: Record<string, number>;
  votedOptionId: string;
};

export type VideoUploadTarget = {
  videoId: string;
  bucket: string;
  path: string;
  token: string;
  publicUrl: string;
};

// ---- Groups ----------------------------------------------------------------

export type GroupSummary = {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  /** The raw metadata column: a JSON string, or an already-parsed object. */
  metadata: unknown;
  createdAt: Date;
};

export type GroupMembership = {
  id: string;
  userId: string;
  role: string;
  user: { name: string | null; image: string | null } | null;
};

export type GroupMember = {
  id: string;
  userId: string;
  userName: string | null;
  userImage: string | null;
  role: string;
};

export type JoinRequestSummary = {
  id: string;
  groupId: string;
  userId: string;
  createdAt: Date;
};

export type PendingJoinRequest = {
  id: string;
  userId: string;
  userName: string | null;
  userImage: string | null;
  createdAt: Date;
};

export type GroupPageData = {
  organization: GroupSummary;
  currentMember: GroupMembership | null;
  currentUserImage: string | null;
  currentUserHandle: string | null;
  joinRequest: JoinRequestSummary | null;
  pendingRequests: PendingJoinRequest[];
  pendingPosts: PendingPost[];
  approvedPosts: FeedPost[];
  approvedNextCursor: string | null;
  myPendingPosts: MyPendingPost[];
  members: GroupMember[];
};

export type MemberSearchResult = {
  userId: string;
  name: string;
  handle: string;
  image: string | null;
};

// ---- Comments & the post page ---------------------------------------------

export type CommentItem = {
  id: string;
  postId: string;
  userId: string;
  userName: string | null;
  userHandle: string | null;
  userImage: string | null;
  content: string;
  /** Public URLs of the attached images, in order; empty when there are none. */
  images: string[];
  parentId: string | null;
  createdAt: Date;
  likeCount: number;
  hasLiked: boolean;
  replyCount: number;
};

export type PostPageData = {
  post: FeedPost & { groupId: string };
  comments: CommentItem[];
  currentUser: {
    id: string;
    name: string | null;
    handle: string | null;
    image: string | null;
  };
};

// ---- Notifications ---------------------------------------------------------

export type NotificationItem = {
  id: string;
  type: string;
  text: string;
  postId: string;
  groupId: string;
  postPreview: string;
  // For comment notifications, the newest comment in the group: the one the
  // post page scrolls to and highlights. `commentParentId` is set when that
  // comment is a reply, since its thread has to be opened before it can be
  // shown. Both are null for likes.
  commentId: string | null;
  commentParentId: string | null;
  // The named actors, exactly as they appear at the front of `text`, so the
  // client can set them apart (bold) without re-deriving the sentence.
  actorNames: string[];
  actorImages: (string | null)[];
  actorCount: number;
  // False until the recipient clicks this notification; the list shows it as
  // new until then. Seeing it (opening the list) only clears the badge.
  acknowledged: boolean;
  updatedAt: Date;
};

export type NotificationFeed = {
  items: NotificationItem[];
  // Groups not yet seen — what the badge shows. Opening the notifications
  // clears it; it says nothing about which rows were clicked.
  unreadCount: number;
};

// ---- Profiles & handles ----------------------------------------------------

export type ProfileSummary = {
  id: string;
  name: string;
  handle: string;
  image: string | null;
  createdAt: Date;
};

export type ProfilePost = {
  id: string;
  userId: string;
  userName: string | null;
  userHandle: string | null;
  userImage: string | null;
  content: string;
  images: string[];
  linkPreview: LinkPreview | null;
  createdAt: Date;
};

export type ProfilePostsPage = { posts: ProfilePost[]; nextCursor: string | null };

export type CreatedProfilePost = {
  id: string;
  images: string[];
  linkPreview: LinkPreview | null;
  createdAt: Date;
};

export type UpdateProfileResult = { ok: true } | { ok: false; error: string };

export type HandleCheckResult = {
  available: boolean;
  /** Present when the handle is unusable — either malformed or already taken. */
  error?: string;
};

export type SetHandleResult = { ok: true } | { ok: false; error: string };
