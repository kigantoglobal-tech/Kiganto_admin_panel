import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ErrorState } from "@/components/data/ErrorState";
import { AdminHome } from "@/components/home/AdminHome";
import { GetStarted } from "@/components/home/GetStarted";
import { loadHomePage } from "@/components/home/data";
import { LeadershipHome } from "@/components/home/LeadershipHome";
import { ManagerHome } from "@/components/home/ManagerHome";
import { type HomeLayout, homeLayoutFor } from "@/components/home/model";
import { PersonalHome } from "@/components/home/PersonalHome";
import type { HomeContext } from "@/components/home/sections";
import { istToday } from "@/app/(app)/updates/_lib/dates";
import { requireMe } from "@/lib/auth/require-me";
import { MySheetCard } from "./home/_components/MySheetCard";
import { roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Home · Kiganto OS" };

const HOMES: Readonly<
  Record<HomeLayout, (props: { ctx: HomeContext }) => Promise<ReactNode>>
> = {
  leadership: LeadershipHome,
  manager: ManagerHome,
  personal: PersonalHome,
  admin: AdminHome,
};

/**
 * The role home (P1-T19, docs/04 §2, docs/09 §4 "/"): each signed-in person
 * lands on their role's home, chosen by role_profiles.home_page (checked by
 * the database, migration 20261224100000_19_home_page_check). Every number
 * on it is work data the person may read, read as them (RLS, G-04); missing
 * data is shown as missing (G-10).
 *
 * Like every page under (app), it calls requireMe() first: the layout's check
 * does not stop this page from rendering (P1-T08 security L-1).
 */
export default async function HomePage() {
  const me = await requireMe();
  const homePage = await loadHomePage(me.role);
  const now = new Date();
  const ctx: HomeContext = { me, now, today: istToday(now) };
  const name = me.person.display_name || me.person.full_name;

  if (!homePage.ok) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Home</h1>
        <ErrorState description="Your home page could not be loaded. Your work is safe. Try again in a moment, or use the menu to open a page." />
      </div>
    );
  }
  const choice = homeLayoutFor(homePage.value);
  const Home = HOMES[choice.layout];

  return (
    <div className="flex flex-col gap-5" data-home-page={homePage.value ?? ""}>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Home</h1>
        <p className="text-muted-foreground text-sm">
          {name}, {roleLabel(me.role)}. {formatDate(now, { now })}.
        </p>
        {choice.fallback ? (
          <p className="text-muted-foreground text-xs" data-home-fallback="">
            Your role&apos;s home layout is not set, so this shows your own
            work. Ask the Portal Admin to set it in Role profiles.
          </p>
        ) : null}
      </div>
      {/* P1-T20 (F27 row 8): the person's own get-started steps, while any is open. */}
      <GetStarted today={ctx.today} />
      {/* P1-T22 (F28): the person's own Google Sheet, when they have one. */}
      <MySheetCard />
      <Home ctx={ctx} />
    </div>
  );
}
