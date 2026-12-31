import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { AdminFigures, AdminHome } from "@/components/home/AdminHome";
import { loadHomePage } from "@/components/home/data";
import { GetStarted } from "@/components/home/GetStarted";
import { HomeFigures, HomeLede } from "@/components/home/HomeFigures";
import {
  type HomeContext,
  homeLayoutFor,
  homeLede,
  homeTitle,
} from "@/components/home/model";
import { Slot } from "@/components/home/Slot";
import { UpdateLine } from "@/components/home/UpdateLine";
import { WorkHome } from "@/components/home/WorkHome";
import { PageBar } from "@/components/layout/PageBar";
import { istToday } from "@/app/(app)/updates/_lib/dates";
import { requireMe } from "@/lib/auth/require-me";
import { isTop } from "@/lib/top";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Overview · Kiganto OS" };

/**
 * The role home (P1-T19, docs/04 §2, docs/09 §4 "/"): each signed-in person
 * lands on their role's home, as the prototype draws it: a title and what one
 * sees here, the numbers, and the blocks in its order. The layout is chosen by
 * role_profiles.home_page (checked by the database, migration
 * 20261224100000_19_home_page_check). Every number on it is work data the
 * person may read, read as them (RLS, G-04); missing data is shown as missing
 * (G-10).
 *
 * Like every page under (app), it calls requireMe() first: the layout's check
 * does not stop this page from rendering (P1-T08 security L-1).
 */
export default async function HomePage() {
  const me = await requireMe();
  const homePage = await loadHomePage(me.role);
  const now = new Date();
  const ctx: HomeContext = { me, now, today: istToday(now) };
  // The remarks of the page "reviews" are the ones of this page, for the two who have it.
  const above = isTop(me.role) ? <PageBar pageKey="reviews" /> : null;

  if (!homePage.ok) {
    return (
      <Page>
        <PageHead above={above} title={homeTitle(me)} lede={homeLede(me)} />
        <ErrorState description="Your home page could not be loaded. Nothing that was saved is lost. Try again in a moment, or use the menu to open a page." />
      </Page>
    );
  }
  const { layout, fallback } = homeLayoutFor(homePage.value);

  return (
    <Page data-home-page={homePage.value ?? ""}>
      <PageHead
        above={above}
        title={homeTitle(me)}
        lede={
          <Suspense fallback={homeLede(me)}>
            <HomeLede ctx={ctx} />
          </Suspense>
        }
      >
        {fallback ? (
          <p className="text-muted-foreground text-xs" data-home-fallback="">
            Your role&apos;s home layout is not set, so this shows your own
            work. Ask the Portal Admin to set it in Role profiles.
          </p>
        ) : null}
      </PageHead>
      <div className="flex min-w-0 flex-col gap-4">
        {/* P1-T20 (F27 row 8): the person's own get-started steps, while any is open. */}
        <GetStarted today={ctx.today} />
        <Slot quiet>
          <UpdateLine ctx={ctx} />
        </Slot>
        <Slot>
          <HomeFigures>
            {layout === "admin" ? <AdminFigures /> : null}
          </HomeFigures>
        </Slot>
      </div>
      {layout === "admin" ? (
        <AdminHome ctx={ctx} />
      ) : (
        <WorkHome ctx={ctx} layout={layout} />
      )}
    </Page>
  );
}
