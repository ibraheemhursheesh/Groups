"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Drawer } from "vaul";
import { ArrowLeft, LoaderCircle, Search, X } from "lucide-react";
import type { FeedPost, PostPageData } from "@groupss/shared/api-types";
import { MAX_SEARCH_QUERY_LENGTH } from "@groupss/shared/search";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { VaulDrawer, useIsMobile } from "@/components/ui/vaul-drawer";
import {
  deletePost,
  getPostPage,
  searchGroupPosts,
  sharePost,
} from "@/lib/api/browser";
import { cn } from "@/lib/utils";
import { useAnnounceFeedChange } from "./group-feed-bridge";
import { PostList, type PostListHandle } from "./post-list";
import { sendPostEdit } from "./edit-post-dialog";
import {
  PostPageClient,
  type PostPageState,
} from "./post/[postId]/post-page-client";

type GroupSearchProps = {
  groupId: string;
  currentUserId: string;
  /** Admins and subadmins may delete anyone's post. */
  canModerate: boolean;
  /** A visitor to a public group they haven't joined: may read, not vote. */
  viewOnly: boolean;
};

/** Steps back from an open post to the results; false when none is open. */
type GoBack = () => boolean;

const description = "Find posts in this group by the words in them.";

/**
 * The search button at the top of the group page, and what it opens: a sheet
 * on a phone, a dialog filling most of the screen otherwise. A search runs
 * when it is submitted, not while typing. Its results are the feed's own
 * rows, to like, vote, comment, share, edit or delete from; opening one shows
 * the post in place of the results, with an arrow back to them. Back on a
 * phone, and Escape in the dialog, take that arrow too before they close.
 *
 * What is inside is mounted only while open, so each opening starts afresh.
 */
export function GroupSearch(props: GroupSearchProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const goBackRef = useRef<GoBack | null>(null);
  const goBack = () => goBackRef.current?.() ?? false;

  const trigger = (
    <Button variant="ghost" size="icon" aria-label="Search posts">
      <Search className="size-5" />
    </Button>
  );

  if (isMobile) {
    return (
      <VaulDrawer
        open={open}
        onOpenChange={setOpen}
        trigger={trigger}
        fullHeight
        // The panel scrolls its own parts, under a search box that stays put.
        bodyClassName="flex flex-col overflow-hidden p-0"
        onBack={goBack}
      >
        <Drawer.Title className="sr-only">Search posts</Drawer.Title>
        <Drawer.Description className="sr-only">
          {description}
        </Drawer.Description>
        <SearchPanel {...props} layout="sheet" goBackRef={goBackRef} />
      </VaulDrawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => {
          if (goBack()) e.preventDefault();
        }}
        // The page's own background and type size, so the results read
        // exactly as the feed does.
        className="flex h-[calc(100dvh-4rem)] max-w-[calc(100%-4rem)] flex-col gap-0 overflow-hidden bg-background p-0 text-base text-foreground sm:max-w-[calc(100%-4rem)]"
      >
        <DialogTitle className="sr-only">Search posts</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
        <SearchPanel
          {...props}
          layout="dialog"
          goBackRef={goBackRef}
          onClose={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

type Results =
  | { status: "loading"; query: string }
  | { status: "error"; query: string }
  | {
      status: "done";
      query: string;
      posts: FeedPost[];
      cursor: string | null;
      /** The last page failed to load; it is retried from a button. */
      moreFailed: boolean;
    };

type OpenedPost = {
  postId: string;
  /** null while loading; "missing" when it has been deleted since. */
  page: PostPageData | null | "missing" | "error";
};

function SearchPanel({
  groupId,
  currentUserId,
  canModerate,
  viewOnly,
  layout,
  goBackRef,
  onClose,
}: GroupSearchProps & {
  layout: "sheet" | "dialog";
  goBackRef: RefObject<GoBack | null>;
  /** Shows a close button: the dialog's. A sheet is swiped away instead. */
  onClose?: () => void;
}) {
  const announce = useAnnounceFeedChange();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<PostListHandle>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [opened, setOpened] = useState<OpenedPost | null>(null);
  // Answers to anything but the latest search are dropped.
  const searchId = useRef(0);
  const loadingMore = useRef(false);
  const [loadingMoreShown, setLoadingMoreShown] = useState(false);

  useEffect(() => {
    // Without scrolling: a sheet is still sliding up from below the screen.
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const openedRef = useRef(opened);
  openedRef.current = opened;
  useEffect(() => {
    goBackRef.current = () => {
      if (!openedRef.current) return false;
      setOpened(null);
      return true;
    };
    return () => {
      goBackRef.current = null;
    };
  }, [goBackRef]);

  const updatePosts = (update: (posts: FeedPost[]) => FeedPost[]) =>
    setResults((prev) =>
      prev?.status === "done" ? { ...prev, posts: update(prev.posts) } : prev,
    );

  const runSearch = (q: string) => {
    const id = ++searchId.current;
    loadingMore.current = false;
    setLoadingMoreShown(false);
    setResults({ status: "loading", query: q });
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
    searchGroupPosts(groupId, q).then(
      (page) =>
        id === searchId.current &&
        setResults({
          status: "done",
          query: q,
          posts: page.posts,
          cursor: page.nextCursor,
          moreFailed: false,
        }),
      () =>
        id === searchId.current && setResults({ status: "error", query: q }),
    );
  };

  const loadMore = () => {
    if (results?.status !== "done" || !results.cursor || loadingMore.current) {
      return;
    }
    const id = searchId.current;
    const { query: q, cursor } = results;
    loadingMore.current = true;
    setLoadingMoreShown(true);
    const settle = (next: (prev: Results & { status: "done" }) => Results) => {
      if (id !== searchId.current) return;
      loadingMore.current = false;
      setLoadingMoreShown(false);
      setResults((prev) => (prev?.status === "done" ? next(prev) : prev));
    };
    searchGroupPosts(groupId, q, cursor).then(
      (page) =>
        settle((prev) => ({
          ...prev,
          posts: [...prev.posts, ...page.posts],
          cursor: page.nextCursor,
        })),
      () => settle((prev) => ({ ...prev, moreFailed: true })),
    );
  };

  const openPost = (postId: string) => {
    setOpened({ postId, page: null });
    const settle = (page: OpenedPost["page"]) =>
      setOpened((prev) => (prev?.postId === postId ? { postId, page } : prev));
    getPostPage(postId).then(
      (page) => settle(page ?? "missing"),
      () => settle("error"),
    );
  };

  // What was done on the post's page shows on its row when going back.
  const syncFromPost = (postId: string, state: PostPageState) => {
    listRef.current?.syncPost(postId, state);
    updatePosts((posts) =>
      posts.map((p) =>
        p.id === postId &&
        (p.commentCount !== state.commentCount || p.viewCount < state.viewCount)
          ? {
              ...p,
              commentCount: state.commentCount,
              viewCount: Math.max(p.viewCount, state.viewCount),
            }
          : p,
      ),
    );
  };

  const handleDelete = async (postId: string) => {
    updatePosts((posts) => posts.filter((p) => p.id !== postId));
    announce({ kind: "post-deleted", postId });
    await deletePost(postId, groupId);
  };

  const handleEdit = async (
    postId: string,
    postGroupId: string,
    content: string,
    existingUrls: string[],
    newFiles: File[],
    previewUrl: string,
  ) => {
    const optimisticImages = [
      ...existingUrls,
      ...newFiles.filter((f) => f.size > 0).map((f) => URL.createObjectURL(f)),
    ];
    updatePosts((posts) =>
      posts.map((p) =>
        p.id === postId ? { ...p, content, images: optimisticImages } : p,
      ),
    );
    const saved = await sendPostEdit(
      postId,
      postGroupId,
      content,
      existingUrls,
      newFiles,
      previewUrl,
    );
    const { images, linkPreview } = saved;
    updatePosts((posts) =>
      posts.map((p) =>
        p.id === postId ? { ...p, content, images, linkPreview } : p,
      ),
    );
    announce({ kind: "post-edited", postId, content, images, linkPreview });
  };

  // A share lands in the feed, not here: it need not match the search.
  const handleShare = (formData: FormData) => {
    announce({ kind: "post-shared", formData });
    sharePost(formData);
  };

  const q = query.trim();

  let body: React.ReactNode;
  if (!results) {
    body = <Notice>{description}</Notice>;
  } else if (results.status === "loading") {
    body = <ResultsSkeleton />;
  } else if (results.status === "error") {
    body = (
      <Notice>
        Couldn&apos;t search right now.{" "}
        <button
          type="button"
          onClick={() => runSearch(results.query)}
          className="font-medium text-primary hover:underline"
        >
          Try again
        </button>
      </Notice>
    );
  } else if (results.posts.length === 0) {
    body = (
      <Notice>
        No posts match &ldquo;<bdi>{results.query}</bdi>&rdquo;.
      </Notice>
    );
  } else {
    body = (
      <>
        <PostList
          ref={listRef}
          posts={results.posts}
          currentUserId={currentUserId}
          canModerate={canModerate}
          groupId={groupId}
          onDelete={handleDelete}
          onEdit={handleEdit}
          onShare={handleShare}
          hasMore={results.cursor !== null && !results.moreFailed}
          loadingMore={loadingMoreShown}
          onLoadMore={loadMore}
          canVote={!viewOnly}
          scrollContainerRef={resultsRef}
          onOpenPost={openPost}
        />
        {results.moreFailed && (
          <Notice>
            Couldn&apos;t load more posts.{" "}
            <button
              type="button"
              onClick={() => {
                setResults({ ...results, moreFailed: false });
              }}
              className="font-medium text-primary hover:underline"
            >
              Try again
            </button>
          </Notice>
        )}
      </>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col" inert={opened !== null}>
        {/* The search box stays put while the results scroll; a line under
            it marks where they go once they have. */}
        <div
          className={cn(
            "shrink-0 border-b transition-colors",
            scrolled ? "border-border" : "border-transparent",
          )}
        >
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (!q) return;
              // Lets a phone's keyboard down, so the results can be seen.
              if (layout === "sheet") inputRef.current?.blur();
              runSearch(q);
            }}
            className={cn(
              "mx-auto flex w-full max-w-3xl items-center gap-2 px-4 pb-3",
              layout === "sheet" ? "pt-3" : "pt-4",
            )}
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={inputRef}
                type="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={MAX_SEARCH_QUERY_LENGTH}
                placeholder="Search posts"
                aria-label="Search posts"
                // 16px on phones, or iOS zooms in on the field.
                className="h-10 rounded-sm pl-9 text-base md:text-sm"
              />
            </div>
            <Button
              type="submit"
              disabled={!q}
              className="h-10 rounded-sm px-4"
            >
              Search
            </Button>
            {onClose && (
              <Button
                type="button"
                variant="ghost"
                size="icon-lg"
                aria-label="Close"
                onClick={onClose}
              >
                <X className="size-5" />
              </Button>
            )}
          </form>
        </div>

        <div
          ref={resultsRef}
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {/* The feed's column: the same width and side padding. */}
          <div className="mx-auto max-w-3xl px-4 pb-6">{body}</div>
        </div>
      </div>

      {/* Over the results rather than in their place, so they keep their
          scroll position, and whatever was liked on them, for coming back. */}
      {opened && (
        <div className="absolute inset-0 z-10 flex flex-col bg-background">
          {opened.page && typeof opened.page === "object" ? (
            <PostPageClient
              key={opened.postId}
              groupId={groupId}
              post={opened.page.post}
              initialComments={opened.page.comments}
              currentUserId={opened.page.currentUser.id}
              currentUserName={opened.page.currentUser.name}
              currentUserHandle={opened.page.currentUser.handle}
              currentUserImage={opened.page.currentUser.image}
              embedded={{
                onBack: () => setOpened(null),
                composer: layout === "sheet" ? "docked" : "inline",
              }}
              onStateChange={(state) => syncFromPost(opened.postId, state)}
            />
          ) : (
            <PostPlaceholder
              page={opened.page}
              onBack={() => setOpened(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="py-12 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** Rows shaped like the feed's, while the results load. */
function ResultsSkeleton() {
  return (
    <div role="status" className="animate-pulse">
      <span className="sr-only">Searching…</span>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex gap-2.5 border-t pt-2.5 pb-4">
          <div className="size-[42px] shrink-0 rounded-full bg-muted" />
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <div className="h-4 w-40 rounded bg-muted" />
            <div className="h-4 w-full rounded bg-muted" />
            <div className="h-4 w-2/3 rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The post's header and back arrow, while it loads or when it can't. */
function PostPlaceholder({
  page,
  onBack,
}: {
  page: null | "missing" | "error";
  onBack: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="flex items-center gap-4 border-b px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="rounded-full p-1.5 transition hover:bg-muted"
        >
          <ArrowLeft className="size-5" />
        </button>
        <h2 className="text-lg font-bold">Post</h2>
      </div>
      {page === null ? (
        <div role="status" className="flex justify-center py-12">
          <span className="sr-only">Loading post…</span>
          <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <Notice>
          {page === "missing"
            ? "This post has been deleted."
            : "Couldn't load this post."}
        </Notice>
      )}
    </div>
  );
}
