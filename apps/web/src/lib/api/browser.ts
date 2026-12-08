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
  getProfilePosts,
  getReplies,
  handleJoinRequest,
  handlePostApproval,
  kickMember,
  leaveGroup,
  markNotificationsRead,
  requestToJoin,
  searchGroupMembers,
  seedTestAccounts,
  setHandle,
  setMemberRole,
  sharePost,
  toggleLikeComment,
  toggleLikePost,
  updateComment,
  updateGroupSettings,
  updateProfile,
  votePoll,
} = api;
