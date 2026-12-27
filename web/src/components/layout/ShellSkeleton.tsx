/**
 * What shows while the shell asks who is signed in (the Suspense fallback of
 * app/(app)/layout.tsx): the frame without names or links, so nothing about
 * a role shows before the database has answered.
 */
export function ShellSkeleton() {
  return (
    <div className="flex w-full flex-1" aria-busy="true">
      <div className="bg-sidebar sidebar-collapsed:w-14 hidden h-dvh w-60 shrink-0 border-r md:block">
        <div className="flex h-14 items-center border-b px-3">
          <span className="bg-primary/80 size-8 rounded-lg" />
        </div>
        <div className="flex flex-col gap-2 p-3">
          {Array.from({ length: 8 }, (_, index) => (
            <span
              key={index}
              className="bg-muted h-6 animate-pulse rounded-md"
            />
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center gap-3 border-b px-4 md:px-6">
          <span className="bg-muted h-4 w-32 animate-pulse rounded" />
          <span className="bg-muted ml-auto h-9 w-9 animate-pulse rounded-lg sm:w-64" />
          <span className="bg-muted size-9 animate-pulse rounded-full" />
        </div>
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 px-4 pt-6 md:px-6">
          <p className="sr-only" role="status">
            Loading Kiganto OS
          </p>
          <span className="bg-muted h-8 w-48 animate-pulse rounded" />
          <span className="bg-muted h-40 animate-pulse rounded-xl" />
        </div>
      </div>
    </div>
  );
}
