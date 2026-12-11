"use client";

import { cn, containsArabic } from "@/lib/utils";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Drawer } from "vaul";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsPanels,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  VaulDrawer,
  useDrawerSwipeGuard,
  useIsMobile,
} from "@/components/ui/vaul-drawer";
import { PreviewPostCard } from "@/components/preview-post-card";
import { getPreviewPosts } from "@/lib/api/browser";
import type { HomeGroup, PreviewPost } from "@groupss/shared/api-types";

function GroupThumbnail({
  group,
  className,
}: {
  group: HomeGroup;
  className: string;
}) {
  return group.logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={group.logo}
      alt=""
      className={`aspect-video border object-cover rounded-lg ${className} `}
    />
  ) : (
    <div
      className={`flex aspect-video items-center justify-center rounded-lg border bg-muted text-muted-foreground ${className}`}
    >
      <Users className="size-6" />
    </div>
  );
}

function GroupList({
  groups,
  empty,
  onPreview,
}: {
  groups: HomeGroup[];
  empty: string;
  /** When set, tapping a group calls this instead of opening its page. */
  onPreview?: (group: HomeGroup) => void;
}) {
  if (groups.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-muted-foreground">{empty}</p>
    );
  }

  return (
    <ul className="flex flex-col ">
      {groups.map((group) => (
        <li key={group.id}>
          {/* YouTube-style row: thumbnail on the left, title on the right.
              Still a real link when previewing, so long-press and
              open-in-new-tab keep working. */}
          <Link
            href={`/groups/${group.id}`}
            onClick={
              onPreview &&
              ((e) => {
                e.preventDefault();
                onPreview(group);
              })
            }
            className="flex items-start gap-3 rounded-xl p-1 pb-2 transition hover:bg-primary/5"
          >
            <GroupThumbnail group={group} className="w-40 shrink-0 sm:w-40" />
            <p
              dir="auto"
              className={cn(
                "min-w-0 flex-1 font-medium text-sm sm:text-base",
                containsArabic(group.name) && "font-arabic",
              )}
            >
              {group.name}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const cardWidth = "w-[80%] max-w-72";

/**
 * The posts the group's admin picked to show off the group, side by side in a
 * row that scrolls sideways. Fetched when the drawer opens on the group;
 * nothing at all when none were picked or they can't be loaded.
 */
function PreviewPostsRow({ group }: { group: HomeGroup }) {
  const [posts, setPosts] = useState<PreviewPost[] | null>(null);
  // Keeps vaul from dragging the sheet along with a slightly diagonal swipe
  // through the row; an up-down one still scrolls or closes the drawer.
  const swipeGuard = useDrawerSwipeGuard();
  const expected = group.previewPostCount;

  useEffect(() => {
    if (expected === 0) return;
    let live = true;
    getPreviewPosts(group.id).then(
      (loaded) => live && setPosts(loaded),
      () => live && setPosts([]),
    );
    return () => {
      live = false;
    };
  }, [group.id, expected]);

  if (expected === 0 || posts?.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">From the group</h3>
      {/* The negative margins undo the drawer body's padding, so cards
          scroll out to the screen's edges. Each card is narrower than the
          screen, so the next one peeks in and shows the row scrolls. */}
      <div
        {...swipeGuard}
        className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]"
      >
        {posts
          ? posts.map((post) => (
              <PreviewPostCard
                key={post.id}
                post={post}
                className={`${cardWidth} shrink-0 snap-start`}
              />
            ))
          : // As many placeholders as the home page said there are (up to
            // what fits), so the sheet barely moves when the posts arrive.
            Array.from({ length: Math.min(expected, 2) }, (_, i) => (
              <div
                key={i}
                className={`${cardWidth} h-72 shrink-0 animate-pulse rounded-2xl bg-muted`}
              />
            ))}
      </div>
    </section>
  );
}

/**
 * On mobile, a Discover group opens here first: its thumbnail, name and
 * description, any posts its admin picked to show, and a button through to
 * the group's page.
 */
function GroupPreviewDrawer({
  group,
  open,
  onOpenChange,
}: {
  group: HomeGroup | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const viewGroup = () => {
    if (!group) return;
    // Replace, not push: the open drawer has pushed a throwaway history entry
    // (see useBackButtonClose), and the group page takes its place. Back from
    // the group then lands on the home page, not on a ghost drawer entry. The
    // drawer stays open until the page changes, rather than closing and
    // leaving the list on screen while the group loads.
    startTransition(() => router.replace(`/groups/${group.id}`));
  };

  return (
    <VaulDrawer open={open} onOpenChange={onOpenChange}>
      {/* Kept after closing, so the sheet doesn't empty as it slides away. */}
      {group && (
        <div className="flex flex-col gap-4">
          <div className="relative rounded-lg overflow-hidden">
            <div className="absolute inset-0 bg-linear-to-b from-transparent via-transparent to-gray-600 flex flex-col justify-end p-4">
              <Drawer.Title
                dir="auto"
                className={cn(
                  "text-xl font-semibold text-white",
                  containsArabic(group.name) && "font-arabic",
                )}
              >
                {group.name}
              </Drawer.Title>
            </div>

            <GroupThumbnail group={group} className="w-full" />
            <div className="flex flex-col gap-1.5"></div>
          </div>
          <Drawer.Description
            dir="auto"
            className={cn(
              group.description
                ? "whitespace-pre-line text-sm text-muted-foreground"
                : "text-sm italic text-muted-foreground",
              group.description &&
                containsArabic(group.description) &&
                "font-arabic",
            )}
          >
            {group.description || "No description yet."}
          </Drawer.Description>
          {/* Keyed, so opening another group starts its own fetch. */}
          <PreviewPostsRow key={group.id} group={group} />

          {/* Pinned to the bottom of the sheet while what's above it
              scrolls. The negative offsets undo the drawer body's padding. */}
          <div className="sticky -bottom-4 -mx-4 bg-background px-4 pb-4 pt-2">
            <Button
              className="w-full"
              size="lg"
              disabled={isPending}
              onClick={viewGroup}
            >
              {isPending ? "Opening…" : "View group"}
            </Button>
          </div>
        </div>
      )}
    </VaulDrawer>
  );
}

/**
 * The home page's two swipeable tabs (same pager as the group page): groups the
 * user has joined, and groups they can still join.
 */
export function HomeGroups({
  joined,
  discover,
}: {
  joined: HomeGroup[];
  discover: HomeGroup[];
}) {
  const isMobile = useIsMobile();
  const [preview, setPreview] = useState<HomeGroup | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const openPreview = (group: HomeGroup) => {
    setPreview(group);
    setPreviewOpen(true);
  };

  return (
    <>
      <Tabs defaultValue="joined">
        <TabsList>
          <TabsTrigger value="joined">My groups</TabsTrigger>
          <TabsTrigger value="discover">Discover</TabsTrigger>
        </TabsList>

        <TabsPanels>
          <TabsContent value="joined">
            <GroupList
              groups={joined}
              empty="You haven't joined any groups yet."
            />
          </TabsContent>
          <TabsContent value="discover">
            <GroupList
              groups={discover}
              empty="No other groups to join right now."
              onPreview={isMobile ? openPreview : undefined}
            />
          </TabsContent>
        </TabsPanels>
      </Tabs>

      {isMobile && (
        <GroupPreviewDrawer
          group={preview}
          open={previewOpen}
          onOpenChange={setPreviewOpen}
        />
      )}
    </>
  );
}
