import { Share2 } from "lucide-react";
import type { Metadata } from "next";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AccountForm, NewAccountForm } from "../_components/forms";
import { ContentNav, ContentNoAccess } from "../_components/parts";
import { accountLabel, loadAccounts, loadOptions } from "../_lib/data";
import { contentAccess, isLead, syncText } from "../_lib/model";
import { accountStart } from "../_lib/start";

export const metadata: Metadata = { title: "Social accounts · Kiganto OS" };

const TONE = {
  ok: "text-status-ok",
  attention: "text-status-attention",
  neutral: "text-muted-foreground",
};

/** Each brand's social profiles: the handle, the plan and the owner are entered here, the rest is read every night (docs/08). */
export default async function AccountsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!contentAccess(me.role)) return <ContentNoAccess />;
  const brand = one((await searchParams).brand);
  const lead = isLead(me.role);
  const [accounts, options] = await Promise.all([
    loadAccounts(brand && UUID.test(brand) ? brand : null),
    lead ? loadOptions() : null,
  ]);
  const alerts = accounts
    ? await loadAlertBadges(
        "social_account",
        accounts.map((a) => a.id),
      )
    : new Map();
  return (
    <Page>
      <PageHead
        title="Social accounts"
        lede="Each brand's profiles: the handle, the monthly plan and the owner are entered here. Followers are read every night."
      >
        <ContentNav current="accounts" />
      </PageHead>
      {accounts === null ? (
        <ErrorState description="The accounts could not be loaded. Try again in a moment." />
      ) : accounts.length === 0 ? (
        <EmptyState title="No social accounts yet" icon={Share2}>
          {lead
            ? "Add the first one below."
            : "They show here once the Team Lead adds them."}
        </EmptyState>
      ) : (
        <ul aria-label="Social accounts" className="grid gap-4 lg:grid-cols-2">
          {accounts.map((account) => {
            const name = accountLabel(account);
            const sync = syncText(account);
            const { followers } = account;
            return (
              <li
                key={account.id}
                data-account={account.id}
                className="bg-card flex min-w-0 flex-col gap-1 rounded-xl border p-5 text-sm"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 font-medium wrap-anywhere">
                    {name}
                  </span>
                  <AlertBadge label={name} count={alerts.get(account.id)} />
                </span>
                <span className="text-muted-foreground wrap-anywhere">
                  {[
                    brandText(account.brand_id, account.brand?.name ?? null),
                    account.owner?.name ??
                      (account.owner_id ? "Owner hidden" : "No owner"),
                    account.posts_per_month_target === null
                      ? "No monthly plan"
                      : `${account.posts_per_month_target} posts a month planned`,
                  ].join(" · ")}
                </span>
                <span>
                  {followers
                    ? `${followers.count.toLocaleString("en-IN")} followers on ${formatDate(`${followers.date}T12:00:00+05:30`)}`
                    : "Followers not read yet"}
                </span>
                <span className={cn("text-xs", TONE[sync.tone])}>
                  {sync.text}
                  {account.last_synced_at
                    ? `, as of ${formatDateTime(account.last_synced_at)}`
                    : ""}
                </span>
                {lead && options ? (
                  <details>
                    <summary
                      aria-label={`Edit ${name}`}
                      className="text-link cursor-pointer underline-offset-4 hover:underline"
                    >
                      Edit
                    </summary>
                    <div className="mt-3">
                      <AccountForm
                        id={account.id}
                        name={name}
                        start={accountStart(account)}
                        people={options.owners}
                      />
                    </div>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {lead ? (
        <Section
          id="new-account"
          title="New account"
          lede={
            <>
              Only the handle. We never ask for or store the account&apos;s
              password: access comes through the platform&apos;s partner or
              manager access.
            </>
          }
        >
          {options ? (
            <NewAccountForm brands={options.brands} people={options.owners} />
          ) : (
            <p role="alert" className="text-sm">
              The form could not be loaded. Reload the page to try again.
            </p>
          )}
        </Section>
      ) : null}
    </Page>
  );
}
