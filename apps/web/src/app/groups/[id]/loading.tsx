export default function Loading() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 animate-pulse">
      {/* Cover image */}
      <div className="mb-6 aspect-video w-full rounded-xl bg-muted" />

      <div className="mb-8">
        {/* Title row */}
        <div className="flex items-start justify-between gap-2">
          <div className="h-7 w-48 rounded-md bg-muted" />
          <div className="size-8 rounded-md bg-muted" />
        </div>

        {/* Description */}
        <div className="mt-3 space-y-2">
          <div className="h-4 w-full rounded bg-muted" />
          <div className="h-4 w-3/4 rounded bg-muted" />
        </div>

        {/* Members row */}
        <div className="mt-4 flex items-center gap-2">
          <div className="flex -space-x-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="size-8 rounded-full bg-muted ring-2 ring-background" />
            ))}
          </div>
          <div className="h-4 w-20 rounded bg-muted" />
        </div>
      </div>

      {/* Post form placeholder */}
      <div className="mb-6 rounded-xl border p-4">
        <div className="flex items-center gap-3">
          <div className="size-9 rounded-full bg-muted" />
          <div className="h-9 flex-1 rounded-lg bg-muted" />
        </div>
      </div>

      {/* Post skeletons */}
      <div className="space-y-4">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="rounded-xl border p-4">
            <div className="mb-3 flex items-center gap-3">
              <div className="size-9 rounded-full bg-muted" />
              <div className="space-y-1.5">
                <div className="h-4 w-28 rounded bg-muted" />
                <div className="h-3 w-16 rounded bg-muted" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="h-4 w-full rounded bg-muted" />
              <div className="h-4 w-5/6 rounded bg-muted" />
              <div className="h-4 w-2/3 rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
