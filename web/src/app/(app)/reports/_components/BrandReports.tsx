import { FileChartColumn } from "lucide-react";
import { Panel } from "@/app/(app)/brands/_components/BrandParts";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { type DailySetup, loadDailySetup, loadReports } from "../_lib/data";
import { firstDailyWords } from "../_lib/model";
import { channelWords, ReportTable } from "./ReportTable";

const LIMIT = 40;

/** The brand's Reports tab (docs/09 §3): who gets the daily report, and every report of the brand. */
export async function BrandReports({
  brand,
}: {
  brand: { id: string; name: string; status: string };
}) {
  await requireMe();
  const [load, setup] = await Promise.all([
    loadReports({ brandId: brand.id, limit: LIMIT }),
    loadDailySetup(brand.id),
  ]);
  return (
    <>
      <Panel id="brand-daily-report" title="Daily report">
        <DailyLine setup={setup} status={brand.status} />
      </Panel>
      <Panel id="brand-reports" title="Reports">
        {load === null ? (
          <ErrorState description="The reports could not be loaded. Try again in a moment." />
        ) : load.rows.length === 0 ? (
          <EmptyState
            title="No report yet"
            headingLevel={3}
            icon={FileChartColumn}
          >
            A draft of the monthly report opens on the 1st, for the month
            before.
          </EmptyState>
        ) : (
          <>
            <ReportTable
              rows={load.rows}
              alerts={await loadAlertBadges(
                "client_report",
                load.rows.map((r) => r.id),
              )}
              now={new Date()}
              caption={`Reports of ${brand.name}, the latest due first`}
              showBrand={false}
            />
            {load.cut ? (
              <p className="text-muted-foreground text-sm">
                Only the newest {LIMIT} are shown.
              </p>
            ) : null}
          </>
        )}
      </Panel>
    </>
  );
}

function DailyLine({ setup, status }: { setup: DailySetup; status: string }) {
  if (setup.recipients === null)
    return (
      <p className="text-muted-foreground text-sm">
        Who gets the daily report could not be loaded.
      </p>
    );
  if (setup.recipients.length === 0)
    return (
      <p className="max-w-2xl text-sm">
        Off. To switch it on, tick &quot;Gets the daily report&quot; on a
        contact with an email address, on the Overview tab.{" "}
        {firstDailyWords(setup.time)}
      </p>
    );
  const paused = status === "paused" || status === "churned";
  return (
    <div className="flex max-w-2xl flex-col gap-2 text-sm">
      <p>
        {paused
          ? "Not sent while the brand is paused or has left."
          : setup.hasNumbers === false
            ? "On, but no ad account of this brand was read yet. It starts when there are numbers."
            : `On: every day${setup.time ? ` at ${setup.time} India time` : ""}, the ads results of the day before.`}
      </p>
      <ul aria-label="Contacts of the daily report">
        {setup.recipients.map((r) => (
          <li key={`${r.contact_id}-${r.channel}`} className="break-words">
            {r.name}{" "}
            <span className="text-muted-foreground">
              by {channelWords(r.channel)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">
        WhatsApp needs the contact&apos;s agreement with its date, and a mobile
        number.
      </p>
    </div>
  );
}
