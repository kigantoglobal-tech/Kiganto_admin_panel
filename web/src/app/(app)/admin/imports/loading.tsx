/** /admin/imports while the templates and the history load: the frame without data. */
export default function ImportsLoading() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true">
      <p className="sr-only" role="status">
        Loading imports
      </p>
      <div className="flex flex-col gap-2">
        <span className="bg-muted h-8 w-40 animate-pulse rounded" />
        <span className="bg-muted h-4 w-full max-w-xl animate-pulse rounded" />
      </div>
      <span className="bg-muted h-56 animate-pulse rounded-xl" />
      <div className="flex flex-col gap-2">
        <span className="bg-muted h-6 w-32 animate-pulse rounded" />
        {Array.from({ length: 4 }, (_, index) => (
          <span key={index} className="bg-muted h-9 animate-pulse rounded-md" />
        ))}
      </div>
    </div>
  );
}
