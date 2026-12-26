import { Megaphone } from "lucide-react";
import Link from "next/link";
import { NewAccountForm } from "@/app/(app)/agency/ads/_components/forms";
import {
  AccountsTable,
  GroupTable,
  TEXT_LINK,
} from "@/app/(app)/agency/ads/_components/tables";
import {
  loadAccounts,
  loadBrandRights,
} from "@/app/(app)/agency/ads/_lib/data";
import {
  PERIODS,
  type Period,
  PLATFORM,
  type Platform,
  type Row,
} from "@/app/(app)/agency/ads/_lib/model";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { formatRupees } from "@/lib/format";
import { Disclosure } from "../../_components/BrandForms";
import { Panel } from "../../_components/BrandParts";

/**
 * The brand's Ads tab (P3-T04, docs/02 F12): its ad accounts as on
 * /agency/ads, the approved budget plan beside their budgets, and the form
 * that enters an account.
 */
export async function AdsTab({
  brand,
  period,
}: {
  brand: { id: string; slug: string; name: string };
  period: Period;
}) {
  const [all, rights] = await Promise.all([
    loadAccounts(period, brand.id),
    loadBrandRights(brand.id),
  ]);
  if (all === null)
    return (
      <ErrorState description="The ad accounts could not be loaded. Try again in a moment." />
    );
  const alerts = await loadAlertBadges(
    "ad_account",
    all.map((row) => row.account.id),
  );
  const rows = all.filter((row) => !row.account.archived_at);
  const archived = all.length - rows.length;
  const href = `/brands/${encodeURIComponent(brand.slug)}?tab=ads`;
  return (
    <Panel id="brand-ads" title="Ads">
      {rows.length === 0 ? (
        <EmptyState title="No ad accounts" headingLevel={3} icon={Megaphone}>
          {rights.writes
            ? "Add the first one below."
            : "They show here once the Performance Ads team has entered them."}
        </EmptyState>
      ) : (
        <>
          <nav aria-label="Results of" className="flex flex-wrap gap-2">
            {PERIODS.map((p) => (
              <FilterLink
                key={p.id}
                href={`${href}&period=${p.id}`}
                active={p.id === period}
              >
                {p.label}
              </FilterLink>
            ))}
          </nav>
          <PlanLines rows={rows} slug={brand.slug} />
          <GroupTable rows={rows} period={period} />
          <AccountsTable
            rows={rows}
            period={period}
            alerts={alerts}
            showBrand={false}
          />
        </>
      )}
      {archived > 0 ? (
        <p className="text-sm">
          <Link
            href={`/agency/ads?brand=${brand.id}&show=archived`}
            className={TEXT_LINK}
          >
            {archived === 1
              ? "1 archived account"
              : `${archived} archived accounts`}
          </Link>
        </p>
      ) : null}
      {rights.writes ? (
        <Disclosure label="Add an ad account">
          <NewAccountForm
            brands={[{ id: brand.id, label: brand.name }]}
            brandId={brand.id}
            limits={rights.limits}
          />
        </Disclosure>
      ) : null}
    </Panel>
  );
}

/** What the approved plan of this month gives a platform, beside what its accounts may spend (P3-T10). */
function PlanLines({ rows, slug }: { rows: Row[]; slug: string }) {
  const lines = (["meta", "google"] as Platform[]).flatMap((platform) => {
    const mine = rows.filter((row) => row.account.platform === platform);
    const plan = mine.find((row) => row.state?.plan_amount != null)?.state
      ?.plan_amount;
    if (plan == null) return [];
    const budgets = mine.map((row) => row.state?.budget ?? null);
    const known = budgets.every((b) => b !== null);
    const sum = budgets.reduce<number>((total, b) => total + (b ?? 0), 0);
    return [
      {
        platform,
        plan: formatRupees(plan, { paise: "never" }),
        accounts: !known
          ? "not every account there has a budget yet"
          : sum === plan
            ? "the same as the budgets of its accounts"
            : `the budgets of its accounts add up to ${formatRupees(sum, { paise: "never" })}`,
      },
    ];
  });
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-sm" data-budget-plan-lines="">
      <p>
        The approved{" "}
        <Link
          href={`/brands/${encodeURIComponent(slug)}?tab=budget`}
          className={TEXT_LINK}
        >
          budget plan
        </Link>{" "}
        of this month:
      </p>
      <ul className="list-disc pl-5">
        {lines.map((line) => (
          <li key={line.platform}>
            {PLATFORM[line.platform]}: {line.plan}, {line.accounts}.
          </li>
        ))}
      </ul>
    </div>
  );
}
