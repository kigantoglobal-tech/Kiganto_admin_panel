import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { ConnectForm } from "./_components/ConnectForm";
import { FileCard } from "./_components/FileCard";
import { KeepLooking } from "./_components/KeepLooking";
import { loadSheets } from "./_lib/load";
import { connectsSheets, isMoving } from "./_lib/sheets";

export const metadata: Metadata = { title: "Google Sheets · Kiganto OS" };

/**
 * /admin/google-sheets (P5 sheets, Q-49): the sheets that are read live, what
 * each tab holds, whose rights it has, and the rows that are not saved. For
 * those who connect sheets, and for anybody a tab acts for (their own only).
 */
export default async function GoogleSheetsPage() {
  const me = await requireMe();
  const manages = connectsSheets(me.role);
  const data = await loadSheets();
  if (!manages && data.files !== null && data.files.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Google Sheets</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Google Sheets are connected by the Founder, the Business Head and the
          Portal Admin. You see one here when it acts for you.
        </NoAccess>
      </div>
    );
  }
  const now = new Date().toISOString();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Google Sheets</h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          What your team writes in a connected sheet is in the panel within a
          minute, usually sooner, with the same checks as an import. Changes
          made in the panel go back into the sheet. When both changed the same
          cell, the panel&apos;s value stays and the row says so. A row deleted
          in the sheet deletes nothing in the panel.
        </p>
      </div>
      {data.files === null ? (
        <ErrorState description="The connected sheets could not be loaded. Nothing was changed. Try again in a moment." />
      ) : (
        <>
          {!manages ? null : data.address ? (
            <ConnectForm address={data.address} />
          ) : (
            <div className="bg-card flex flex-col gap-2 rounded-xl border p-4 text-sm">
              <h2 className="text-base font-semibold">
                The Google key is not stored yet
              </h2>
              <p>
                Sheets can be connected once the key of a Google service account
                is in Supabase Vault. How to make one, step by step, is in
                docs/12, part &quot;Google Sheets&quot;. Then set up Google
                Sheets under{" "}
                <Link
                  href="/admin/integrations"
                  className="text-link underline underline-offset-4"
                >
                  Integrations
                </Link>
                .
              </p>
            </div>
          )}
          {data.files.length === 0 ? (
            <EmptyState title="No sheet is connected">
              Records are entered in the panel or loaded from files until one
              is.
            </EmptyState>
          ) : (
            <ul aria-label="Connected sheets" className="flex flex-col gap-4">
              {data.files.map((file) => (
                <FileCard
                  key={file.id}
                  file={file}
                  tabs={data.tabs.filter((t) => t.file_id === file.id)}
                  rows={data.rows}
                  counts={data.counts}
                  questions={data.questions}
                  kinds={data.kinds}
                  people={data.people}
                  departments={data.departments}
                  meId={me.person.id}
                  manages={manages}
                  now={now}
                />
              ))}
            </ul>
          )}
          {isMoving(data.files, data.tabs) ? <KeepLooking /> : null}
        </>
      )}
    </div>
  );
}
