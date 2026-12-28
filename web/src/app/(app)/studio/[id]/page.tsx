import type { Metadata } from "next";
import Link from "next/link";
import { dayText, istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { isTop } from "@/lib/top";
import { DueText } from "../_components/Board";
import {
  BriefForm,
  ChecksForm,
  FilesForm,
  HandoverForm,
  PlanForm,
  ReviewForm,
  StageForm,
} from "../_components/ItemForms";
import {
  loadItem,
  loadItemHandoffs,
  loadOptions,
  loadReviewers,
  loadReviews,
  loadRights,
  loadSowLines,
} from "../_lib/data";
import {
  beforeProduction,
  briefMissing,
  changesFiles,
  filesStudioItems,
  HTTPS_LINK,
  nextStages,
  studioAccess,
  withCurrent,
  workedOn,
} from "../_lib/model";

export const metadata: Metadata = { title: "Studio item · Kiganto OS" };

function NotFound() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Studio item</h1>
      <NoAccess
        title="This studio item is not available"
        actions={
          <Link
            href="/studio"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to Studio
          </Link>
        }
      >
        It does not exist, or it is for a brand that is not shared with you. Ask
        your team lead if you need it.
      </NoAccess>
    </div>
  );
}

function FileLink({ url, children }: { url: string | null; children: string }) {
  if (!url || !HTTPS_LINK.test(url)) return <>Not added yet</>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-link underline underline-offset-4"
    >
      {children}
    </a>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** One production item: brief, stage, files, reviews and the handover (docs/02 F13). */
export default async function StudioItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!studioAccess(me.role) || !UUID.test(id)) return <NotFound />;
  const item = await loadItem(id);
  if (item === "error") {
    return (
      <ErrorState description="The studio item could not be loaded. Try again in a moment." />
    );
  }
  if (!item) return <NotFound />;

  const [loadedRights, reviews, handoffs, alerts] = await Promise.all([
    loadRights(item),
    loadReviews(item.id),
    loadItemHandoffs(item.id),
    loadAlertBadges("studio_item", [item.id]),
  ]);
  const rights = loadedRights ?? {
    write: false,
    review: false,
    clientAnswer: false,
  };
  const lead = rights.write && me.role !== "employee";
  const top = isTop(me.role);
  const mine = !top && workedOn(item, me.person.id);
  const client = item.stage === "client_review";
  // The Account Manager answers for the client only; nobody reviews their own work.
  const reviewsNow = client
    ? rights.clientAnswer
    : item.stage === "internal_review" &&
      rights.review &&
      me.role !== "account_manager" &&
      !mine;
  const needsApproval =
    item.stage === "internal_review" && item.approved_by_id === null;
  const handedOver =
    handoffs?.some((handoff) => handoff.status !== "declined") ?? false;
  // Teams that already have it: one open handoff each (the database refuses a second).
  const openTo =
    handoffs?.filter(
      (handoff) =>
        handoff.status === "requested" || handoff.status === "accepted",
    ) ?? [];
  const handsOver =
    rights.write && item.stage === "delivered" && item.handover_ok === true;
  const [options, sowLines, reviewers] = await Promise.all([
    lead || handsOver ? loadOptions() : null,
    lead ? loadSowLines(item.brand_id) : [],
    needsApproval ? loadReviewers(item.id) : null,
  ]);
  const today = istToday();
  const missing = briefMissing(item);
  const moves = rights.write ? nextStages(item, lead) : [];
  const started = !beforeProduction(item.stage);

  const facts: [string, React.ReactNode][] = [
    ["Brand", brandText(item.brand_id, item.brand?.name ?? null)],
    ["Type", enumLabel("studio_type", item.type)],
    ["Category", item.category?.name ?? "Not chosen yet"],
    ["Owner", item.owner?.name ?? "Owner hidden"],
    ["Delivery", <DueText key="due" item={item} today={today} />],
    ["Shoot date", dayText(item.shoot_date)],
    ["Location", item.location ?? "Not set"],
    [
      "SOW line",
      item.sow_item?.deliverable ??
        (item.sow_item_id ? "Hidden from you" : "Not linked"),
    ],
    [
      "Rework",
      item.rework
        ? `Yes: ${item.rework_reason ?? "no reason given"}`
        : "None recorded",
    ],
    [
      "Last updated",
      `${formatDateTime(item.updated_at)} by ${item.updated_by_name ?? "someone not recorded"}`,
    ],
  ];

  return (
    <div className="flex flex-col gap-8" data-studio-item={item.id}>
      <div className="flex flex-col gap-4">
        <div>
          <Link
            href="/studio"
            className="text-link text-sm underline-offset-4 hover:underline"
          >
            Back to Studio
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{item.title}</h1>
            <StatusChip enumName="studio_stage" value={item.stage} />
            <ThreadBadge
              recordType="studio_item"
              recordId={item.id}
              label={item.title}
              startPageKey="studio"
              goTo={`/studio/${item.id}`}
              place="Kiganto Studio"
            />
            <AlertBadge label={item.title} count={alerts.get(item.id)} />
          </div>
        </div>
        <dl className="grid max-w-2xl grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {alerts.has(item.id) ? (
        <RecordAlerts
          recordType="studio_item"
          recordId={item.id}
          what="item"
          path={`/studio/${item.id}`}
          pageKey="studio"
        />
      ) : null}
      {loadedRights === null ? (
        <ErrorState description="What you may do with this item could not be loaded, so no forms are shown. Reload the page to try again." />
      ) : !rights.write &&
        item.owner_id === me.person.id &&
        filesStudioItems(me.role) ? (
        <p role="note" className="text-sm">
          You own this item but you are not on its brand, so you cannot work on
          it. Ask the brand&apos;s Account Manager to add you.
        </p>
      ) : null}

      <Section id="studio-brief" title="Brief">
        <p className="text-sm">
          {item.brief_ready
            ? `Confirmed ready${item.brief_ready_at ? ` on ${formatDateTime(item.brief_ready_at)}` : ""}.`
            : "Not confirmed yet. Production cannot start before it is."}
        </p>
        {missing.length > 0 ? (
          <div className="text-sm">
            <p>Still missing:</p>
            <ul aria-label="Missing from the brief" className="list-disc pl-5">
              {missing.map((what) => (
                <li key={what}>{what}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-sm">
          Brief or shot list:{" "}
          <FileLink url={item.shot_list_url}>Open the brief</FileLink>
        </p>
        {rights.write ? (
          <BriefForm
            id={item.id}
            title={item.title}
            shotListUrl={item.shot_list_url}
            ready={item.brief_ready === true}
            canConfirm={!started}
          />
        ) : null}
      </Section>

      {moves.length > 0 ? (
        <Section id="studio-next" title="Next stage">
          {beforeProduction(item.stage) &&
          item.stage !== "cancelled" &&
          !item.brief_ready ? (
            <p className="text-muted-foreground text-sm">
              Confirm the brief to start production.
            </p>
          ) : null}
          {(item.stage === "internal_review" ||
            item.stage === "client_review") &&
          !item.asset_url ? (
            <p className="text-muted-foreground text-sm">
              Add the link to the final files to deliver it.
            </p>
          ) : null}
          {needsApproval ? (
            <p className="text-muted-foreground text-sm">
              It goes to the client or is delivered once someone who did not
              work on it approves these files.
            </p>
          ) : null}
          {item.stage === "client_review" && item.approved_by_id === null ? (
            <p className="text-muted-foreground text-sm">
              These files need a new internal approval. Move the item to Changes
              and back to internal review.
            </p>
          ) : null}
          <StageForm id={item.id} to={moves} />
        </Section>
      ) : null}

      <Section id="studio-reviews" title="Reviews">
        {reviews === null ? (
          <p role="alert" className="text-sm">
            The reviews could not be loaded. Reload the page to try again.
          </p>
        ) : (
          <>
            {reviews.length === 0 ? (
              <p className="text-muted-foreground text-sm">No review yet.</p>
            ) : (
              <ul
                aria-label="Reviews"
                className="flex max-w-2xl flex-col divide-y rounded-xl border"
              >
                {reviews.map((review) => (
                  <li
                    key={review.id}
                    className="flex flex-col gap-1 px-3 py-2 text-sm"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      {review.client ? "Client answer" : "Internal review"}
                      {review.round === null ? "" : `, round ${review.round}`}
                      {review.decision ? (
                        <StatusChip
                          enumName="review_decision"
                          value={review.decision}
                        />
                      ) : null}
                      {review.score === null ? null : (
                        <span>Score {review.score} of 5</span>
                      )}
                    </span>
                    {review.note ? (
                      <span className="whitespace-pre-line">{review.note}</span>
                    ) : null}
                    <span className="text-muted-foreground text-xs">
                      Recorded by {review.reviewer?.name ?? "someone"},{" "}
                      {formatDateTime(review.decided_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {needsApproval ? (
          <p className="text-muted-foreground text-sm">
            {reviewers === null
              ? "Someone who did not work on this item approves it here."
              : reviewers.length === 0
                ? "Nobody else can approve this item yet. Ask the Account Manager to add another Team Lead to the brand."
                : `Can approve it: ${reviewers.join(", ")}`}
          </p>
        ) : null}
        {item.stage === "delivered" && item.approved_by_id === null ? (
          <p className="text-muted-foreground text-sm">
            Internal approval of these files is not recorded.
          </p>
        ) : null}
        {(item.stage === "client_review" || item.stage === "delivered") &&
        item.client_approved_at === null ? (
          <p className="text-muted-foreground text-sm">
            Client approval of these files is not recorded. The brand&apos;s
            Account Manager records it here while the item is at client review.
          </p>
        ) : null}
        {reviewsNow ? (
          <ReviewForm
            key={reviews?.length}
            id={item.id}
            client={client}
            assetUrl={item.asset_url}
          />
        ) : null}
      </Section>

      <Section id="studio-files" title="Files and handover">
        <p className="text-sm">
          Final files:{" "}
          <FileLink url={item.asset_url}>Open the final files</FileLink>
        </p>
        <p className="text-sm">
          {item.handover_ok
            ? "The Team Lead checked that the files are named, organised and shared."
            : "The Team Lead has not checked the files yet."}
        </p>
        {!rights.write ? null : changesFiles(item.stage, lead, handedOver) ? (
          <>
            {item.stage === "internal_review" ||
            item.stage === "client_review" ||
            item.stage === "delivered" ? (
              <p className="text-muted-foreground text-sm">
                A new link clears the approvals and the Team Lead&apos;s check
                of these files.
              </p>
            ) : null}
            <FilesForm id={item.id} assetUrl={item.asset_url} />
          </>
        ) : (
          <p className="text-muted-foreground text-sm">
            The files are fixed now. To replace them, the item goes back through
            Changes.
          </p>
        )}
        {lead ? (
          <ChecksForm
            // Delivered adds two fields, so the form starts fresh with them.
            key={item.stage === "delivered" ? "delivered" : "open"}
            id={item.id}
            delivered={item.stage === "delivered"}
            deliveredOn={item.delivered_on}
            assetUrl={item.asset_url}
            checksFiles={!mine}
            handoverOk={item.handover_ok === true}
            rework={item.rework === true}
            reworkReason={item.rework_reason}
          />
        ) : null}
        <h3 className="font-medium">Handed to the next team</h3>
        {handoffs === null ? (
          <p role="alert" className="text-sm">
            The handoffs could not be loaded. Reload the page to try again.
          </p>
        ) : handoffs.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No handoff you can see yet.
          </p>
        ) : (
          <ul aria-label="Handoffs" className="flex flex-col gap-2 text-sm">
            {handoffs.map((handoff) => (
              <li
                key={handoff.id}
                className="flex flex-wrap items-center gap-2"
              >
                <Link
                  href={`/handoffs/${handoff.id}`}
                  className="text-link underline-offset-4 hover:underline"
                >
                  To {handoff.to_department?.name ?? "a department"}, by{" "}
                  {dayText(handoff.due_on)}
                </Link>
                <StatusChip enumName="handoff_status" value={handoff.status} />
              </li>
            ))}
          </ul>
        )}
        {handsOver && openTo.length > 0 ? (
          <p className="text-muted-foreground text-sm">
            Already handed over. A team is not offered again while its handoff
            is open.
          </p>
        ) : null}
        {handsOver ? (
          options ? (
            <HandoverForm
              key={handoffs?.length}
              id={item.id}
              departments={options.departments.filter(
                (d) =>
                  d.code !== "studio" &&
                  !openTo.some((handoff) => handoff.to_department_id === d.id),
              )}
            />
          ) : (
            <p role="alert" className="text-sm">
              The handover form could not be loaded. Reload the page to try
              again.
            </p>
          )
        ) : rights.write ? (
          <p className="text-muted-foreground text-sm">
            You can hand the item over once it is delivered and the Team Lead
            has checked the files.
          </p>
        ) : null}
      </Section>

      {lead ? (
        <Section id="studio-plan" title="Plan">
          {options ? (
            <PlanForm
              id={item.id}
              current={item}
              categories={withCurrent(
                options.categories
                  .filter((c) => c.active)
                  .map((c) => ({ id: c.id, label: c.name })),
                item.category
                  ? { id: item.category.id, label: item.category.name }
                  : null,
              )}
              owners={withCurrent(options.owners, {
                id: item.owner_id,
                label: item.owner?.name ?? "Current owner",
              })}
              sowLines={withCurrent(
                sowLines,
                item.sow_item_id
                  ? {
                      id: item.sow_item_id,
                      label: item.sow_item?.deliverable ?? "Current SOW line",
                    }
                  : null,
              )}
            />
          ) : (
            <ErrorState description="The plan could not be loaded. Try again in a moment." />
          )}
        </Section>
      ) : null}
    </div>
  );
}
