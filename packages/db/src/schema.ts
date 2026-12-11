import { sql } from "drizzle-orm";
import { integer, pgTable, varchar } from "drizzle-orm/pg-core";
import * as t from "drizzle-orm/pg-core";

export const posts = pgTable(
  "posts",
  {
    id: t.text("id").primaryKey(),
    groupId: t.text("group_id").notNull(),
    userId: t
      .text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    content: t.text("content").notNull(),
    images: t.text("images"),
    // Video attachments as JSON: an array of objects carrying the upload's public
    // URL, transcode status, and (once transcoded) the HLS playlist. A post holds
    // either images or videos, never both. See `parseVideos` in lib/media.
    videos: t.text("videos"),
    // The Open Graph card for the first link in the post, as JSON. Snapshotted
    // at write time so a feed never has to fetch anything to render.
    linkPreview: t.text("link_preview"),
    // The poll's choices as JSON, or null on an ordinary post. The question is
    // the post's own `content`, so a poll reads, truncates and links like any
    // other post. Votes live in `pollVotes` — no running tally is kept here.
    poll: t.text("poll"),
    status: t.text("status").notNull(),
    createdAt: t
      .timestamp("created_at", { precision: 6, withTimezone: true })
      .notNull(),
    approvedAt: t.timestamp("approved_at", { precision: 6, withTimezone: true }),
    originalPostId: t.text("original_post_id"),
    // When the group's admin picked this post to show people previewing the
    // group before joining; null when it isn't picked. The preview lists picks
    // oldest first, and a deleted post leaves the preview with its row.
    previewPickedAt: t.timestamp("preview_picked_at", {
      precision: 6,
      withTimezone: true,
    }),
    // How many times people other than the author have seen the post, each
    // person counting at most once per cooldown (see `postViews`): a running
    // total, unlike likes and votes, because views outnumber them by far and
    // every feed page reads them. Only `recordPostViews` moves it, in the same
    // statement that writes the `postViews` rows, so the two can't disagree.
    viewCount: t.integer("view_count").notNull().default(0),
  },
  // Few posts are ever picked, so the index holds only those: it serves both
  // a group's preview and the per-group counts on the home page.
  (table) => [
    t
      .index("posts_group_id_preview_picked_at_idx")
      .on(table.groupId, table.previewPickedAt)
      .where(sql`${table.previewPickedAt} is not null`),
  ],
);

export const likes = pgTable(
  "likes",
  {
    id: t.text("id").primaryKey(),
    postId: t
      .text("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    userId: t
      .text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: t
      .timestamp("created_at", { precision: 6, withTimezone: true })
      .notNull(),
  },
  // One like per user per post. This is what makes the toggle race-safe —
  // concurrent requests can no longer both insert and inflate the count.
  (table) => [
    t.uniqueIndex("likes_post_id_user_id_unique").on(table.postId, table.userId),
  ],
);

// Who has seen which post, and when their view last counted toward
// `posts.viewCount`: seeing it again counts only once VIEW_COOLDOWN_MS (in
// @groupss/shared/views) has passed since then. The pair is the primary key
// rather than a separate id: this is the busiest table there is, so it carries
// one index, not two.
export const postViews = pgTable(
  "post_views",
  {
    postId: t
      .text("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    userId: t
      .text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // When their latest counted view was; sightings within the cooldown
    // leave it alone.
    viewedAt: t
      .timestamp("viewed_at", { precision: 6, withTimezone: true })
      .notNull(),
  },
  (table) => [
    t.primaryKey({
      name: "post_views_pkey",
      columns: [table.postId, table.userId],
    }),
  ],
);

export const pollVotes = pgTable(
  "poll_votes",
  {
    id: t.text("id").primaryKey(),
    postId: t
      .text("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    // The id of an option inside `posts.poll`. A plain string rather than a
    // foreign key, because the options themselves live in json on the post.
    optionId: t.text("option_id").notNull(),
    userId: t
      .text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: t
      .timestamp("created_at", { precision: 6, withTimezone: true })
      .notNull(),
    updatedAt: t
      .timestamp("updated_at", { precision: 6, withTimezone: true })
      .notNull(),
  },
  // One vote per person per poll — changing your mind updates this row rather
  // than adding another. That is what makes a tally a plain count, with no way
  // for concurrent clicks to count one voter twice.
  (table) => [
    t
      .uniqueIndex("poll_votes_post_id_user_id_unique")
      .on(table.postId, table.userId),
    t.index("poll_votes_post_id_option_id_idx").on(table.postId, table.optionId),
  ],
);

export const joinRequests = pgTable("join_requests", {
  id: t.text("id").primaryKey(),
  groupId: t.text("group_id").notNull(),
  userId: t
    .text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
});

export const organization = pgTable("organization", {
  id: t.text("id").primaryKey(),
  name: t.text("name").notNull(),
  slug: t.text("slug").notNull().unique(),
  logo: t.text("logo"),
  metadata: t.text("metadata"),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
});

export const member = pgTable("member", {
  id: t.text("id").primaryKey(),
  organizationId: t
    .text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: t
    .text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  role: t.text("role").notNull(),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
});

export const invitation = pgTable("invitation", {
  id: t.text("id").primaryKey(),
  organizationId: t
    .text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: t.text("email").notNull(),
  role: t.text("role").notNull(),
  status: t.text("status").notNull(),
  expiresAt: t
    .timestamp("expires_at", { precision: 6, withTimezone: true })
    .notNull(),
  inviterId: t
    .text("inviter_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const user = pgTable("user", {
  id: t.text("id").primaryKey(),
  name: t.text("name").notNull(),
  email: t.varchar("email", { length: 255 }).notNull().unique(),
  emailVerified: t.boolean("email_verified").notNull(),
  image: t.text("image"),
  handle: t.varchar("handle", { length: 20 }).notNull().unique(),
  handleConfirmed: t
    .boolean("handle_confirmed")
    .notNull()
    .default(false),
  isAnonymous: t.boolean("is_anonymous"),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
  updatedAt: t
    .timestamp("updated_at", { precision: 6, withTimezone: true })
    .notNull(),
});

export const session = pgTable("session", {
  id: t.text("id").primaryKey(),
  userId: t
    .text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  token: t.varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: t
    .timestamp("expires_at", { precision: 6, withTimezone: true })
    .notNull(),
  ipAddress: t.text("ip_address"),
  userAgent: t.text("user_agent"),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
  updatedAt: t
    .timestamp("updated_at", { precision: 6, withTimezone: true })
    .notNull(),
});

export const account = pgTable("account", {
  id: t.text("id").primaryKey(),
  userId: t
    .text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accountId: t.text("account_id").notNull(),
  providerId: t.text("provider_id").notNull(),
  accessToken: t.text("access_token"),
  refreshToken: t.text("refresh_token"),
  accessTokenExpiresAt: t.timestamp("access_token_expires_at", {
    precision: 6,
    withTimezone: true,
  }),
  refreshTokenExpiresAt: t.timestamp("refresh_token_expires_at", {
    precision: 6,
    withTimezone: true,
  }),
  scope: t.text("scope"),
  idToken: t.text("id_token"),
  password: t.text("password"),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
  updatedAt: t
    .timestamp("updated_at", { precision: 6, withTimezone: true })
    .notNull(),
});

export const comments = pgTable("comments", {
  id: t.text("id").primaryKey(),
  postId: t
    .text("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  userId: t
    .text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  content: t.text("content").notNull(),
  // Attached images as a JSON array of public URLs, like `posts.images`; null
  // when there are none. A comment may be images alone, with empty content.
  images: t.text("images"),
  parentId: t.text("parent_id"),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
});

export const commentLikes = pgTable(
  "comment_likes",
  {
    id: t.text("id").primaryKey(),
    commentId: t
      .text("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: t
      .text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: t
      .timestamp("created_at", { precision: 6, withTimezone: true })
      .notNull(),
  },
  // One like per user per comment — same guarantee as `likes`.
  (table) => [
    t
      .uniqueIndex("comment_likes_comment_id_user_id_unique")
      .on(table.commentId, table.userId),
  ],
);

export const verification = pgTable("verification", {
  id: t.text("id").primaryKey(),
  identifier: t.text("identifier").notNull(),
  value: t.text("value").notNull(),
  expiresAt: t
    .timestamp("expires_at", { precision: 6, withTimezone: true })
    .notNull(),
  createdAt: t
    .timestamp("created_at", { precision: 6, withTimezone: true })
    .notNull(),
  updatedAt: t
    .timestamp("updated_at", { precision: 6, withTimezone: true })
    .notNull(),
});

// A notification is an *aggregation group*, not a single event. All the likes
// on one post collapse into one row, and the people who did the liking hang off
// it in `notificationActors`. A later like re-opens the same group (marks it
// unseen and unacknowledged again and adds the actor), so the author sees one
// growing "A and B liked your post" line rather than a fresh notification per
// like — the Facebook behaviour.
export const notifications = pgTable(
  "notifications",
  {
    id: t.text("id").primaryKey(),
    recipientId: t
      .text("recipient_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // "post_like" and "post_comment" target a post; "comment_reply" targets the
    // comment replied to. That mix is why the target is a bare id rather than
    // a post FK, and why new kinds slot in without a schema change.
    type: t.text("type").notNull(),
    targetId: t.text("target_id").notNull(),
    createdAt: t
      .timestamp("created_at", { precision: 6, withTimezone: true })
      .notNull(),
    // Bumped every time an actor joins the group, so the newest activity sorts
    // to the top even when the group itself is old.
    updatedAt: t
      .timestamp("updated_at", { precision: 6, withTimezone: true })
      .notNull(),
    // Seen: set when the recipient opens their notifications, which is all it
    // takes for the badge to stop counting the group.
    readAt: t.timestamp("read_at", { precision: 6, withTimezone: true }),
    // Acknowledged: set when the recipient clicks this notification. Until
    // then it keeps its "new" treatment in the list, seen or not.
    acknowledgedAt: t.timestamp("acknowledged_at", {
      precision: 6,
      withTimezone: true,
    }),
  },
  (table) => [
    // One group per (recipient, type, target) for all time — read or unread.
    // This is what makes aggregation race-safe (concurrent likes contend on the
    // single row and merge) and what lets a like after the group was read
    // re-open that same row instead of spawning a second notification.
    t
      .uniqueIndex("notifications_group_unique")
      .on(table.recipientId, table.type, table.targetId),
    t
      .index("notifications_recipient_updated_idx")
      .on(table.recipientId, table.updatedAt.desc()),
  ],
);

export const notificationActors = pgTable(
  "notification_actors",
  {
    id: t.text("id").primaryKey(),
    notificationId: t
      .text("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    actorId: t
      .text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: t
      .timestamp("created_at", { precision: 6, withTimezone: true })
      .notNull(),
  },
  // One row per person per group — liking, unliking and liking again moves you
  // to the front of the group rather than counting you twice.
  (table) => [
    t
      .uniqueIndex("notification_actors_notification_actor_unique")
      .on(table.notificationId, table.actorId),
    t
      .index("notification_actors_notification_created_idx")
      .on(table.notificationId, table.createdAt.desc()),
  ],
);
