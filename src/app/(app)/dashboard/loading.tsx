export default function DashboardLoading() {
  return (
    <div className="space-y-5" role="status" aria-busy="true" aria-live="polite">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-8 w-44 animate-pulse rounded-lg bg-elevated motion-reduce:animate-none" />
          <div className="h-3 w-80 max-w-full animate-pulse rounded bg-elevated motion-reduce:animate-none" />
        </div>
        <div className="h-8 w-52 animate-pulse rounded-full bg-elevated motion-reduce:animate-none" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((card) => (
          <div
            key={card}
            className="space-y-3 rounded-card border border-hairline bg-surface p-4"
          >
            <div className="h-3 w-24 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
            <div className="h-7 w-20 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
            <div className="h-3 w-full animate-pulse rounded bg-canvas motion-reduce:animate-none" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="rounded-card border border-hairline bg-surface p-4">
          <div className="h-4 w-56 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
          <div className="mt-4 h-44 animate-pulse rounded-control bg-canvas motion-reduce:animate-none" />
        </div>
        <div className="space-y-2 rounded-card border border-hairline bg-surface p-3">
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              className="h-9 animate-pulse rounded-control bg-canvas motion-reduce:animate-none"
            />
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-card border border-hairline bg-surface">
        <div className="border-b border-hairline px-4 py-3">
          <div className="h-4 w-40 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
        </div>
        <div className="space-y-px">
          {[0, 1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="flex items-center gap-6 border-b border-hairline/70 px-4 py-3.5 last:border-b-0"
            >
              <span className="h-4 w-32 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <span className="h-4 flex-1 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <span className="h-4 w-24 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <span className="h-4 w-20 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      </div>

      <span className="sr-only">Loading page content…</span>
    </div>
  );
}
