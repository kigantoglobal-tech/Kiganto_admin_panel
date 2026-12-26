/** /admin/alert-rules while it loads: the frame without data. */
export default function AlertRulesLoading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <p className="sr-only" role="status">
        Loading alert rules
      </p>
      <span className="bg-muted h-8 w-40 animate-pulse rounded" />
      <span className="bg-muted h-48 animate-pulse rounded-xl" />
      <span className="bg-muted h-48 animate-pulse rounded-xl" />
    </div>
  );
}
