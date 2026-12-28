/** /admin/google-sheets while it loads: the frame without data. */
export default function GoogleSheetsLoading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <p className="sr-only" role="status">
        Loading Google Sheets
      </p>
      <span className="bg-muted h-8 w-48 animate-pulse rounded" />
      <span className="bg-muted h-40 animate-pulse rounded-xl" />
      <span className="bg-muted h-56 animate-pulse rounded-xl" />
    </div>
  );
}
