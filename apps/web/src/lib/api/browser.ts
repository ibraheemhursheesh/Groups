import { createEndpoints } from "./endpoints";
import { createRequester, PUBLIC_API_URL } from "./http";

/**
 * The API as client components call it. `credentials: "include"` sends the
 * session cookie along even though the API is a different origin.
 */
const api = createEndpoints(
  createRequester((path, init) =>
    fetch(`${PUBLIC_API_URL}${path}`, { ...init, credentials: "include" }),
  ),
);

export const {
  acknowledgeNotification,
  addPreviewPost,
  checkHandleAvailability,
  createComment,
  createGroup,
  createPost,
  createProfilePost,
  createVideoUploadUrl,
  deleteComment,
  deleteGroup,
  deletePost,
  editPost,
  getApprovedPosts,
  getJoinRequests,
  getLinkPreview,
  getMyPendingPosts,
  getNotifications,
  getPendingPosts,
  getPostPage,
  getPreviewPosts,
  getProfilePosts,
  getReplies,
  handleJoinRequest,
  handlePostApproval,
  kickMember,
  leaveGroup,
  markNotificationsRead,
  recordPostViews,
  removePreviewPost,
  requestToJoin,
  searchGroupMembers,
  searchGroupPosts,
  seedTestAccounts,
  setHandle,
  setMemberRole,
  sharePost,
  toggleLikeComment,
  toggleLikePost,
  transferOwnership,
  updateComment,
  updateGroupSettings,
  updateProfile,
  votePoll,
} = api;
