"use client";

import Link from "next/link";
import { Users } from "lucide-react";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsPanels,
  TabsTrigger,
} from "@/components/ui/tabs";
import type { HomeGroup } from "@groupss/shared/api-types";

function GroupList({ groups, empty }: { groups: HomeGroup[]; empty: string }) {
  if (groups.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-muted-foreground">{empty}</p>
    );
  }

  return (
    <ul className="flex flex-col gap-1">
      {groups.map((group) => (
        <li key={group.id}>
          {/* YouTube-style row: thumbnail on the left, title on the right. */}
          <Link
            href={`/groups/${group.id}`}
            className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-primary/5"
          >
            {group.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={group.logo}
                alt=""
                className="aspect-video w-32 shrink-0 rounded-lg border object-cover sm:w-40"
              />
            ) : (
              <div className="flex aspect-video w-32 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground sm:w-40">
                <Users className="size-6" />
              </div>
            )}
            <p className="min-w-0 flex-1 font-medium">{group.name}</p>
          </Link>
        </li>
      ))}
    </ul>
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
  return (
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
          />
        </TabsContent>
      </TabsPanels>
    </Tabs>
  );
}
