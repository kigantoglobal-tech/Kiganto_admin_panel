import Link from "next/link";
import { loadDecisionRemarkKeys } from "@/app/(app)/decisions/_lib/data";
import { loadRecordAlerts } from "@/app/(app)/decisions/_lib/registers";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { Chip } from "@/components/data/Chip";
import { Card } from "@/components/data/Section";
import { keyId } from "@/components/threads/model";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { isTop } from "@/lib/top";
import { loadDecisionBrands, loadHomeDecisions } from "./data";
import { dayWords, type HomeContext } from "./model";
import { HomeSection, NotLoaded } from "./parts";
import { RemarkButton } from "./RemarkButton";

const SMALL = "text-muted-foreground text-[13px] wrap-anywhere";

/**
 * The open decisions as cards, two beside each other (P:1273): what is asked,
 * by when, and what a delay costs. "Mark decided" opens the decision, because
 * it asks for what was decided; it stands on those that wait for this person.
 * Left out when there are none, and for roles that raise none.
 */
export async function DecisionCards({ ctx }: { ctx: HomeContext }) {
  const me = await requireMe();
  const loaded = await loadHomeDecisions();
  const title = isTop(me.role) ? "Decisions required" : "Decisions you raised";
  if (!loaded)
    return (
      <HomeSection id="decisions" title={title}>
        <NotLoaded what="The decisions" />
      </HomeSection>
    );
  if (loaded === "none" || loaded.total === 0) return null;
  const ids = loaded.rows.map((row) => row.id);
  const [remarks, alerts] = await Promise.all([
    loadDecisionBrands(ids).then(loadDecisionRemarkKeys),
    loadRecordAlerts("decision", ids),
  ]);
  const more = loaded.total - loaded.rows.length;
  return (
    <HomeSection
      id="decisions"
      title={title}
      card={false}
      seeAll={{
        href: "/decisions",
        label: more > 0 ? `${more} more decisions` : "All decisions",
      }}
    >
      <ul
        role="list"
        aria-label="Open decisions, the soonest first"
        className="grid grid-cols-1 gap-4 md:grid-cols-2"
      >
        {loaded.rows.map((row) => {
          const remark = remarks.get(row.id);
          const conversation = remark && {
            recordType: remark.recordType,
            recordId: remark.recordId,
            pageKey: remark.pageKey,
            anchor: remark.anchor,
          };
          const due = row.required_by && dayWords(row.required_by, ctx.now);
          const soon = row.required_by !== null && row.required_by <= ctx.today;
          return (
            <li
              key={row.id}
              data-decision={row.id}
              data-remark-anchor={conversation && keyId(conversation)}
              className="min-w-0 *:h-full"
            >
              <Card className="gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-1">
                  <h3 className="min-w-0 flex-1 basis-40 text-sm leading-normal font-medium wrap-anywhere">
                    <Link
                      href={row.path}
                      className="underline-offset-4 hover:underline focus-visible:underline"
                    >
                      {row.title}
                    </Link>
                  </h3>
                  <Chip tone={soon ? "critical" : "attention"}>
                    {due
                      ? `Due ${/^(Today|Tomorrow|Yesterday)$/.test(due) ? due.toLowerCase() : due}`
                      : "No date"}
                  </Chip>
                </div>
                {row.context ? <p className={SMALL}>{row.context}</p> : null}
                {row.impact ? (
                  <p className={SMALL}>If delayed: {row.impact}</p>
                ) : null}
                <div className="mt-auto flex min-h-11 flex-wrap items-center justify-between gap-2.5 border-t pt-2">
                  <span className={SMALL}>
                    Raised by {row.raised_by ?? "someone"} · owner{" "}
                    {row.decider ?? "not named"}
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <AlertBadge
                      label={`Decision: ${row.title}`}
                      count={alerts.get(row.id)}
                    />
                    {remark && conversation ? (
                      <RemarkButton
                        conversation={conversation}
                        label={`Decision: ${row.title}`}
                        startPageKey={remark.startPageKey}
                        goTo={row.path}
                        place="Decisions"
                      />
                    ) : null}
                    {row.can_decide &&
                    (row.decider_id === null ||
                      row.decider_id === me.person.id) ? (
                      <Link
                        href={row.path}
                        className={buttonVariants({ size: "sm" })}
                      >
                        Mark decided
                        <span className="sr-only">: {row.title}</span>
                      </Link>
                    ) : null}
                  </span>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </HomeSection>
  );
}
