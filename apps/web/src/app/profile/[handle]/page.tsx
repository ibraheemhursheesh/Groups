import { notFound } from "next/navigation";
import { serverApi } from "@/lib/api/server";
import { ProfileClient } from "./profile-client";
import { ProfileFeed } from "./profile-feed";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const api = await serverApi();
  const profile = await api.getProfileByHandle(handle);
  return {
    title: profile
      ? `${profile.name} (@${profile.handle}) · Groupss`
      : "Profile not found · Groupss",
  };
}

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const api = await serverApi();
  const profile = await api.getProfileByHandle(handle);
  if (!profile) notFound();

  const [session, { posts, nextCursor }] = await Promise.all([
    api.getSession(),
    api.getProfilePosts(profile.handle),
  ]);
  const isOwner = session?.user.id === profile.id;

  return (
    <ProfileClient
      profile={{
        name: profile.name,
        handle: profile.handle,
        image: profile.image,
        createdAt: profile.createdAt,
      }}
      isOwner={isOwner}
    >
      <ProfileFeed
        author={{
          id: profile.id,
          name: profile.name,
          handle: profile.handle,
          image: profile.image,
        }}
        isOwner={isOwner}
        initialPosts={posts}
        initialNextCursor={nextCursor}
      />
    </ProfileClient>
  );
}
