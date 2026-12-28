/** /admin/audit while it loads: the frame without data. */
export default function AuditLoading() {
  return (
    <div className="flex flex-col gap-9" aria-busy="true">
      <p className="sr-only" role="status">
        Loading the audit log
      </p>
      <span className="bg-muted h-8 w-40 animate-pulse rounded" />
      <span className="bg-muted h-96 animate-pulse rounded-xl" />
    </div>
  );
}
