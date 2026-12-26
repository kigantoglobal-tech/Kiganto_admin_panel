import Link from "next/link";
import { istToday } from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { KpiChip } from "@/components/data/KpiTile";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatDateTime } from "@/lib/format";
import { Card } from "../../_components/PeopleParts";
import { loadDirectory } from "../../_lib/data";
import {
  cyclePeriod,
  cycleProgress,
  cycleText,
  isReplaced,
  newestPerPeriod,
  openUntil,
  quarterChoices,
  reviewState,
  scoreText,
} from "../../_lib/reviews";
import {
  loadReview,
  loadReviewers,
  loadReviews,
  mayStartReviews,
  type OpenReview,
  REVIEW_LIMIT,
} from "../../_lib/reviews-data";
import { ReviewEditor } from "./ReviewEditor";
import {
  AcknowledgeReviewForm,
  CancelReviewForm,
  CorrectReviewForm,
  ManageReviewForm,
  StartReviewsForm,
} from "./ReviewForms";
import { ReviewKpis } from "./ReviewKpis";
import {
  CycleLines,
  draftProblem,
  GoalList,
  reviewHref,
  ReviewTable,
  Written,
} from "./ReviewParts";

/** The Reviews tab of /people and of a profile. Both read as the signed-in person; RLS decides the rows. */

function Failed({ what }: { what: string }) {
  return (
    <ErrorState
      description={`${what} could not be loaded. Nothing was changed. Try again in a moment.`}
    />
  );
}

/** /people?tab=reviews: what I have to write, how far everybody is, and my own. */
export async function ReviewsTab() {
  const me = await requireMe();
  const starts = await mayStartReviews();
  const [mine, others, drafts, directory] = await Promise.all([
    loadReviews("mine"),
    loadReviews("others"),
    loadReviews("drafts"),
    starts ? loadDirectory() : null,
  ]);
  const today = istToday();
  const cycles = quarterChoices(today);
  const toWrite =
    drafts?.rows.filter(
      (r) => r.reviewer.id === me.person.id && !r.facts?.person_left,
    ) ?? [];
  // The open drafts are read on their own: the list of everything stops at its newest.
  const all = [
    ...(others?.rows ?? []),
    ...(drafts?.rows.filter((d) => !others?.rows.some((r) => r.id === d.id)) ??
      []),
  ];
  const rest = newestPerPeriod(all);
  return (
    <div className="flex flex-col gap-5">
      {others === null || drafts === null ? (
        <Failed what="The reviews of other people" />
      ) : null}
      {toWrite.length > 0 ? (
        <Card id="reviews-write" title="To write">
          <ReviewTable
            label="Reviews to write"
            rows={toWrite}
            all={all}
            today={today}
            named
            empty=""
          />
        </Card>
      ) : null}
      <Card id="reviews-mine" title="My reviews">
        {mine === null ? (
          <Failed what="Your reviews" />
        ) : (
          <>
            <ReviewTable
              label="My reviews"
              rows={mine.rows}
              today={today}
              named={false}
              empty="No review was shared with you yet."
            />
            {mine.rows.some((r) => r.facts?.can_acknowledge) ? (
              <p className="text-sm">
                A review is waiting for you: open it, read it and acknowledge
                it.
              </p>
            ) : null}
          </>
        )}
      </Card>
      {others && drafts && all.length > 0 ? (
        <Card id="reviews-others" title="Reviews of other people">
          <CycleLines lines={cycleProgress(all, today)} />
          <ReviewTable
            label="Reviews of other people"
            rows={rest}
            all={all}
            today={today}
            named
            empty="No reviews."
          />
          {others.cut || drafts.cut ? (
            <p role="status" className="text-muted-foreground text-sm">
              Only the latest {REVIEW_LIMIT} reviews and every open draft are
              read, so the counts of older periods can be too low.
            </p>
          ) : null}
        </Card>
      ) : null}
      {starts ? (
        <Card id="reviews-start" title="Start reviews">
          {directory === null ? (
            <Failed what="The people to choose from" />
          ) : (
            <StartReviewsForm
              cycles={cycles}
              usual={cycles[1]}
              today={today}
              people={directory.rows
                .filter((p) => p.status !== "exited" && p.id !== me.person.id)
                .map((p) => ({ id: p.id, name: p.name }))}
            />
          )}
        </Card>
      ) : null}
    </div>
  );
}

/** /people/[id]?tab=reviews: the reviews of one person, and one of them open. */
export async function PersonReviews({
  person,
  asked,
}: {
  person: { id: string; name: string };
  /** ?review=<id>, already checked to look like an id. */
  asked: string | null;
}) {
  const me = await requireMe();
  const today = istToday();
  if (asked === null) {
    const list = await loadReviews({ person: person.id });
    if (list === null) return <Failed what="The reviews" />;
    return <ReviewCard rows={list.rows} today={today} open={null} />;
  }
  const open = await loadReview(person.id, asked);
  if (open === null) return <Failed what="The review" />;
  if (open === "none")
    return (
      <NoAccess
        title="This review is not open to you"
        actions={
          <Link
            href={`/people/${person.id}?tab=reviews`}
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            See the reviews you can read
          </Link>
        }
      >
        A review is for the person once it is shared, its reviewer, the managers
        above them, HR, the Founder and the Business Head.
      </NoAccess>
    );
  return (
    <>
      <OneReview open={open} today={today} mine={person.id === me.person.id} />
      <ReviewCard rows={open.all} today={today} open={open.review.id} />
    </>
  );
}

function ReviewCard({
  rows,
  today,
  open,
}: {
  rows: OpenReview["all"];
  today: string;
  open: string | null;
}) {
  return (
    <Card id="person-reviews" title={open ? "Every review" : "Reviews"}>
      <ReviewTable
        label="Performance reviews"
        rows={rows}
        today={today}
        named={false}
        open={open}
        empty="No review that you can read."
      />
    </Card>
  );
}

async function OneReview({
  open,
  today,
  mine,
}: {
  open: OpenReview;
  today: string;
  mine: boolean;
}) {
  const { review, kpis, all, earlier } = open;
  const facts = review.facts;
  const newer = all.filter(
    (r) =>
      r.cycle === review.cycle &&
      r.version > review.version &&
      r.status !== "cancelled",
  );
  const replacedBy = newer.find((r) => r.status !== "draft");
  const correction = newer.find((r) => r.status === "draft");
  const before = all.find((r) => r.id === review.replaces_id);
  const until = kpis === null || kpis === "error" ? null : openUntil(kpis.kpis);
  const state = reviewState(review, today, isReplaced(review, all));
  const period = cyclePeriod(review.cycle);
  const problem = draftProblem(review);
  const name = review.person.name;
  const reviewers = facts?.can_manage
    ? await loadReviewers(review.person.id)
    : null;
  return (
    <>
      <Card
        id="review-head"
        title={`Review of ${name}, ${cycleText(review.cycle)}`}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <KpiChip {...state} />
          <span>Reviewer: {review.reviewer.name}</span>
          {review.version > 1 ? <span>Version {review.version}</span> : null}
          {review.status === "draft" && review.version === 1 ? (
            <span>To be shared by {formatDate(review.due_on)}</span>
          ) : null}
          {review.completed_at ? (
            <span>Shared {formatDateTime(review.completed_at)}</span>
          ) : null}
          {review.acknowledged_at ? (
            <span>Acknowledged {formatDateTime(review.acknowledged_at)}</span>
          ) : null}
        </div>
        {review.version > 1 && !facts?.can_edit ? (
          <p className="max-w-prose text-sm break-words">
            Why it was corrected:{" "}
            {review.correction_reason ?? "no reason was written"}.
          </p>
        ) : null}
        {before ? (
          <p className="text-sm">
            It corrects{" "}
            <Link
              href={reviewHref(before)}
              className="text-link underline underline-offset-4"
            >
              version {before.version}
            </Link>
            , which stays as it was.
          </p>
        ) : null}
        {replacedBy ? (
          <p role="status" className="text-sm">
            This version was replaced by{" "}
            <Link
              href={reviewHref(replacedBy)}
              className="text-link underline underline-offset-4"
            >
              version {replacedBy.version}
            </Link>
            .
          </p>
        ) : null}
        {correction ? (
          <p className="text-sm">
            <Link
              href={reviewHref(correction)}
              className="text-link underline underline-offset-4"
            >
              A correction
            </Link>{" "}
            is being written. {mine ? "" : `${name} does not see it yet.`}
          </p>
        ) : null}
        {problem ? (
          <p role="status" className="text-sm">
            {problem}
          </p>
        ) : null}
      </Card>

      <Card id="review-kpis" title="KPI numbers">
        {kpis === "error" || kpis === null ? (
          <Failed what="The KPI numbers" />
        ) : (
          <ReviewKpis kpis={kpis} />
        )}
      </Card>

      {earlier ? (
        <Card
          id="review-earlier"
          title={`Goals from ${cycleText(earlier.cycle)}`}
        >
          <GoalList goals={earlier.goals} empty="No goals were set then." />
        </Card>
      ) : null}

      <Card
        id="review-text"
        title={facts?.can_edit ? "Write the review" : "The review"}
      >
        {facts?.can_edit && facts.text_version ? (
          <ReviewEditor
            key={review.id}
            id={review.id}
            personName={name}
            correction={review.version > 1}
            seen={facts.text_version}
            current={{
              score: review.score,
              strengths: review.strengths ?? "",
              improvements: review.improvements ?? "",
              goals: review.goals,
              reason: review.correction_reason ?? "",
            }}
            canShare={facts.can_share}
            whyNotShare={
              facts.person_left
                ? null
                : `${review.reviewer.name} is the reviewer and shares it.`
            }
            notFinal={
              period && period.end >= today
                ? `The period runs until ${formatDate(period.end)}, so its numbers are not final. They are frozen as they are now.`
                : until
                  ? `Some KPI numbers of the period are not final: they can still change until ${formatDate(until)} at the latest. They are frozen as they are now.`
                  : null
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm">
              Score:{" "}
              <span className="font-semibold">{scoreText(review.score)}</span>
            </p>
            <Written title="What went well" text={review.strengths} />
            <Written title="What to improve" text={review.improvements} />
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">
                Goals for the next period
              </h3>
              <GoalList goals={review.goals} empty="No goals were set." />
            </div>
          </div>
        )}
      </Card>

      {review.status === "acknowledged" ? (
        <Card
          id="review-comment-card"
          title={mine ? "Your comment" : `Comment of ${name}`}
        >
          {review.person_comment ? (
            <p className="max-w-prose text-sm break-words whitespace-pre-line">
              {review.person_comment}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">
              Acknowledged without a comment.
            </p>
          )}
        </Card>
      ) : null}
      {facts?.can_acknowledge ? (
        <Card id="review-acknowledge" title="Acknowledge">
          <AcknowledgeReviewForm
            key={review.id}
            id={review.id}
            personId={review.person.id}
          />
        </Card>
      ) : null}
      {facts?.can_correct ? (
        <Card id="review-correct" title="Correct a mistake">
          <p className="max-w-prose text-sm">
            A shared review is never changed. A correction is a new version with
            the same text to start from, and the KPI numbers of the day you
            share it.
          </p>
          <CorrectReviewForm key={review.id} id={review.id} personName={name} />
        </Card>
      ) : null}
      {facts?.can_manage || facts?.can_cancel ? (
        <Card id="review-manage" title="Manage this review">
          {facts.can_manage ? (
            reviewers === null ? (
              <Failed what="The people who may review" />
            ) : (
              <ManageReviewForm
                key={review.id}
                id={review.id}
                current={{
                  reviewer_id: review.reviewer.id,
                  due_on: review.due_on,
                }}
                reviewers={
                  reviewers.some((r) => r.id === review.reviewer.id)
                    ? reviewers
                    : [review.reviewer, ...reviewers]
                }
              />
            )
          ) : null}
          {facts.can_cancel ? (
            <CancelReviewForm
              key={`cancel-${review.id}`}
              id={review.id}
              what={review.version > 1 ? "correction" : "review"}
            />
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
