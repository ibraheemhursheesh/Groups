virtualize posts
tabs for join requests and pending posts
more post formats
number of members in a group (500, 23K)
cursor-based pagination for posts
edit posts
likes on posts
hash cursor id
upload image to storage ahead of time.
reduce images size on the backend

fixes:
* use supabase ssr package
<!-- * revokeObjectURL -->
* protect Routes


if i reply while the replies are shown, i don't see my reply added until I refresh the page

non-member shouldn't be able to see access /groups/:id/post/:postId

cancel join request button doesn't exist


Get their own posts auto-approved, the same as the admin.
Subadmins can accept/reject join requests from members and accept/reject their posts after joining, delete them after being posted, and kick members outside the group, but they can’t delete the group or make other members subadmins, make other subadmins members back again, kick other subadmins out of the group
subadmins can't change group name, privacy (public/private), whether posts need approval.

the flow for how does a member become a subamdin

in the memebers dialog the admin will be able to 

posts in group preview with content different lines of text or images different dimensions!

posts with one but could be different dimensions for each post
post with multiple images, different dimensions for the same post

we want to build post views feature, so that we can track how many people have viewed a post 