/** Route-level skeleton so the Products screen never flashes an empty table. */
export default function ProductsLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-live="polite">
      <div className="mb-6 space-y-2">
        <div className="h-8 w-40 animate-pulse rounded-lg bg-elevated motion-reduce:animate-none" />
        <div className="h-3 w-80 max-w-full animate-pulse rounded bg-elevated motion-reduce:animate-none" />
      </div>

      <div className="overflow-hidden rounded-card border border-hairline bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-hairline px-4 py-3">
          <span className="h-7 w-24 animate-pulse rounded-full bg-canvas motion-reduce:animate-none" />
          <span className="h-7 w-24 animate-pulse rounded-full bg-canvas motion-reduce:animate-none" />
          <span className="h-7 w-28 animate-pulse rounded-full bg-canvas motion-reduce:animate-none" />
          <span className="h-7 w-24 animate-pulse rounded-full bg-canvas motion-reduce:animate-none" />
        </div>

        <div className="space-y-px">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div
              key={row}
              className="flex items-center gap-6 border-b border-hairline/70 px-4 py-3.5 last:border-b-0"
            >
              <span className="h-4 w-24 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <span className="h-4 flex-1 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <span className="h-4 w-20 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <span className="h-4 w-16 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      </div>

      <span className="sr-only">Loading products…</span>
    </div>
  );
}
