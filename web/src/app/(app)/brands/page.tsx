import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { FormCard } from "@/components/data/FormCard";
import { Page, PageHead } from "@/components/data/Page";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { FilterLink } from "../tasks/_components/BlockerHandoffNav";
import { loadAlertBadges } from "../tasks/_shared/alert-badges";
import { AccessBlocks } from "./_components/AccessBlocks";
import { NewBrandForm } from "./_components/BrandEditForms";
import { BrandList, type BrandRow } from "./_components/BrandList";
import { Catalogue } from "./_components/Catalogue";
import { CrossSellMatrix } from "./_components/CrossSellMatrix";
import { PitchLog } from "./_components/Pitches";
import { RulesCard } from "./_components/RulesCard";
import { setsAccountManager } from "./_lib/brand";
import {
  BRAND_LIMIT,
  loadAccountManagers,
  loadBrands,
} from "./_lib/brand-data";
import {
  buyersOf,
  factsOf,
  loadBillingRules,
  loadBrandRequests,
  loadCards,
  loadCommerce,
  loadPitches,
} from "./_lib/list-data";
import { matrixAccess, readRules, seesEveryBrand } from "./_lib/list-model";

export const metadata: Metadata = { title: "Brands · Kiganto OS" };

type Query = Record<string, string | string[] | undefined>;

/**
 * Brands (P:1298, docs/09 §3): what waits for this person, what Kiganto sells,
 * the cross-sell matrix with its pitch log and the billing rules for who works
 * on sales, and a card for every brand the person can read, as RLS returns
 * them. ?view=mine (the Account Manager's Get started step) shows the cards of
 * the ones handed to them; ?add=1 opens the form for a new brand.
 */
export default async function BrandsPage({
  searchParams,
}: {
  searchParams?: Promise<Query>;
}) {
  const me = await requireMe();
  const query = (await searchParams) ?? {};
  const manages = me.role === "account_manager";
  const mine = manages && query.view === "mine";
  const mayAdd = setsAccountManager(me.role);
  const adds = mayAdd && query.add === "1";
  const matrix = matrixAccess(me.role);
  const list = loadBrands(me, mine);
  const [load, cards, managers, requests, commerce, pitches, rules] =
    await Promise.all([
      list,
      list.then((found) => loadCards(me, found?.brands ?? [])),
      adds ? loadAccountManagers(me) : null,
      loadBrandRequests(me),
      loadCommerce(me),
      loadPitches(me),
      matrix ? loadBillingRules(me) : null,
    ]);
  if (!load) return <ErrorState title="Brands could not be loaded" />;
  const alerts = await loadAlertBadges(
    "brand",
    load.brands.map((b) => b.id),
  );

  const card = new Map(cards?.map((c) => [c.id, c]));
  const place = new Map(cards?.map((c, at) => [c.id, at]));
  // In the order of the cards: red, amber, not reviewed, green.
  const rows = load.brands
    .flatMap((b): BrandRow[] => {
      const own = card.get(b.id);
      return own
        ? [
            {
              ...b,
              services: commerce?.lines === "hidden" ? "hidden" : b.services,
              card: own,
              alerts: alerts.get(b.id),
            },
          ]
        : [];
    })
    .sort((a, b) => place.get(a.id)! - place.get(b.id)!);

  const targets = cards
    ?.filter(
      (c) =>
        c.kind === "client" &&
        c.status !== "churned" &&
        (!matrix?.managed || c.account_manager_id === me.person.id),
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="brands" />}
        title="Brands"
        lede="One record for each brand across Agency, Studio, AI and Tech. The people on a brand keep its links current, so every account opens from here."
        actions={
          mayAdd && !adds ? (
            <Link href="/brands?add=1" className={buttonVariants()}>
              Add a brand
            </Link>
          ) : null
        }
      />
      {adds ? (
        managers === null ? (
          <p role="alert" className="text-status-critical text-sm">
            The Account Managers could not be loaded, so no brand can be added
            just now.
          </p>
        ) : (
          <FormCard title="Add a brand" headingLevel={2}>
            <NewBrandForm managers={managers} />
            <CancelLink
              href="/brands"
              className="text-link w-fit text-sm underline underline-offset-4"
            >
              Close without adding
            </CancelLink>
          </FormCard>
        )
      ) : null}
      <p className="border-l-primary bg-card rounded-lg border border-l-3 px-3.5 py-2.5 text-sm">
        <b className="font-semibold">No passwords live in this panel.</b> Brand
        accounts are reached through partner access (Meta Business Manager,
        Google Ads manager account). Personal logins stay in the company&apos;s
        password manager.
      </p>
      <AccessBlocks rows={requests} asks={me.role === "employee"} />
      {load.brands.length > 0 ? (
        <Catalogue
          services={commerce?.services ?? null}
          counts={commerce && cards ? buyersOf(commerce, cards) : null}
          everyBrand={seesEveryBrand(me.role)}
        />
      ) : null}
      {matrix ? (
        <>
          <CrossSellMatrix
            access={matrix}
            brands={targets ?? null}
            facts={factsOf(
              commerce,
              (targets ?? []).map((c) => c.id),
            )}
            pitches={pitches === "hidden" ? null : pitches}
            departments={
              new Map(
                (commerce?.services ?? []).flatMap(({ active, department }) =>
                  active && department
                    ? [[department.code, department.id] as const]
                    : [],
                ),
              )
            }
            minimum={readRules(rules)?.monthly ?? null}
          />
          {pitches === "hidden" ? (
            <RulesCard role={me.role} value={rules} />
          ) : (
            <Cols
              main={
                <PitchLog
                  me={{ role: me.role, personId: me.person.id }}
                  access={matrix}
                  pitches={pitches}
                  brands={(targets ?? []).map(({ id, name }) => ({ id, name }))}
                  services={commerce?.services ?? []}
                  today={commerce?.today ?? ""}
                />
              }
              side={<RulesCard role={me.role} value={rules} />}
            />
          )}
        </>
      ) : null}
      <section
        aria-labelledby="every-brand"
        className="flex min-w-0 flex-col gap-3"
      >
        <h2 id="every-brand" className="sr-only">
          {mine ? "Brands I manage" : "Every brand"}
        </h2>
        {manages ? (
          <nav aria-label="Which brands" className="flex flex-wrap gap-2">
            <FilterLink href="/brands" active={!mine} scroll={false}>
              All I can see
            </FilterLink>
            <FilterLink href="/brands?view=mine" active={mine} scroll={false}>
              Brands I manage
            </FilterLink>
          </nav>
        ) : null}
        {cards ? (
          <BrandList brands={rows} />
        ) : (
          <ErrorState title="The brand cards could not be loaded" />
        )}
        {load.cut ? (
          <p className="text-muted-foreground text-sm">
            Showing the first {BRAND_LIMIT} brands by name. Search finds the
            rest.
          </p>
        ) : null}
      </section>
    </Page>
  );
}
