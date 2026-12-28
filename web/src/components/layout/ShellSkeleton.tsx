/**
 * What shows while the shell asks who is signed in (the Suspense fallback of
 * app/(app)/layout.tsx): the frame without names or links, so nothing about
 * a role shows before the database has answered.
 */
export function ShellSkeleton() {
  return (
    <div className="flex w-full flex-1 flex-col" aria-busy="true">
      <div className="bg-card flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <span className="bg-primary/80 mr-auto size-6 rounded-md" />
        <span className="bg-muted size-8.5 animate-pulse rounded-lg sm:w-64" />
        <span className="bg-muted size-7 animate-pulse rounded-full" />
        <span className="bg-muted hidden size-8.5 animate-pulse rounded-lg md:block" />
        <span className="bg-muted size-8.5 animate-pulse rounded-lg" />
        <span className="bg-muted size-8.5 animate-pulse rounded-lg" />
      </div>
      <div className="flex min-w-0 flex-1">
        <div className="bg-sidebar sidebar-collapsed:w-14 hidden h-[calc(100dvh-3.5rem)] w-58 shrink-0 border-r px-2.5 py-3.5 md:block">
          <div className="flex flex-col gap-2">
            {Array.from({ length: 8 }, (_, index) => (
              <span
                key={index}
                className="bg-muted h-6.5 animate-pulse rounded-md"
              />
            ))}
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-[1320px] min-w-0 flex-1 flex-col gap-5 px-[clamp(16px,3vw,40px)] pt-7">
          <p className="sr-only" role="status">
            Loading Kiganto OS
          </p>
          <span className="bg-muted h-10 w-64 max-w-full animate-pulse rounded" />
          <span className="bg-muted h-40 animate-pulse rounded-xl" />
        </div>
      </div>
    </div>
  );
}
