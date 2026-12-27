import Link from "next/link";
import { MeetLink } from "@/app/(app)/calendar/_components/WeekAgenda";
import { ActionButton } from "@/app/(app)/sales/_components/ActionButton";
import { time, words } from "@/app/(app)/sales/_components/fields";
import {
  type FieldSpec,
  RecordForm,
} from "@/app/(app)/sales/_components/RecordForm";
import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { formatDate, formatDateTime } from "@/lib/format";
import type { BrandRecord } from "../_lib/brand-data";
import { type AccountReview, loadReviews } from "../_lib/reviews";
import { cancelReview, saveReview } from "../review-actions";
import { Panel } from "./BrandParts";

const FIELDS: FieldSpec[] = [
  {
    name: "at",
    label: "Held at (IST)",
    type: "datetime-local",
    required: true,
    hint: "A time still to come plans the review and puts it in the calendar. The client gets no invitation.",
  },
  {
    name: "summary",
    label: "Summary",
    type: "textarea",
    hint: "What was said. Needed once the review was held. Everyone who can open the brand reads it.",
  },
  { name: "next_action", label: "Next step", wide: true },
];

const isAhead = (at: string) => Date.parse(at) > Date.now();

/**
 * Account reviews (docs/02 F7, KPI AM-08). A client from before the panel has
 * no deal, so they are recorded here, on the brand.
 */
export async function AccountReviews({
  brand,
  mayEdit,
}: {
  brand: BrandRecord;
  mayEdit: boolean;
}) {
  const reviews = await loadReviews(brand.id);
  return (
    <Panel id="brand-reviews" title="Account reviews">
      <p className="text-sm">
        Next review due:{" "}
        {formatDate(brand.next_review_on, { missing: "no date yet" })}. One is
        due every{" "}
        {(brand.review_cadence_months ?? 3) === 1
          ? "month"
          : `${brand.review_cadence_months ?? 3} months`}
        .
      </p>
      {reviews === null ? (
        <ErrorState description="The account reviews could not be loaded. Try again in a moment." />
      ) : reviews.rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No account review recorded yet.
        </p>
      ) : (
        <ul
          aria-label="Account reviews"
          className="bg-card divide-y rounded-xl border"
        >
          {reviews.rows.map((review) => {
            const at = review.held_at ?? review.scheduled_at;
            const planned = review.status !== "completed";
            const day = formatDate(at, { year: "always" });
            return (
              <li
                key={review.id}
                data-review={review.id}
                className="flex min-w-0 flex-col gap-2 px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{formatDateTime(at)} IST</span>
                  <StatusChip enumName="call_status" value={review.status} />
                  <span className="text-muted-foreground">
                    {review.owner ?? "Nobody named"}
                  </span>
                </div>
                {review.meeting && planned ? (
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Link
                      href={`/calendar/${review.meeting.id}`}
                      className="text-link underline underline-offset-4"
                      aria-label={`Open in the calendar: account review of ${day}`}
                    >
                      Open in the calendar
                    </Link>
                    <MeetLink
                      meeting={review.meeting}
                      status={reviews.calendar}
                    />
                  </p>
                ) : null}
                {planned && !review.meeting_id && isAhead(at) ? (
                  <p data-no-meeting="" className="text-status-attention">
                    Not in the calendar.
                    {mayEdit
                      ? " Open the review and save it to book its meeting."
                      : ""}
                  </p>
                ) : null}
                {planned ? null : (
                  <p className="break-words whitespace-pre-wrap">
                    {review.summary ?? "No summary yet"}
                  </p>
                )}
                {review.next_action ? (
                  <p className="break-words">Next step: {review.next_action}</p>
                ) : null}
                {mayEdit ? (
                  <Change
                    brandId={brand.id}
                    review={review}
                    planned={planned}
                    day={day}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {reviews?.cut ? (
        <p className="text-muted-foreground text-sm">
          Only the latest reviews are listed here.
        </p>
      ) : null}
      {mayEdit ? (
        <RecordForm
          title="Record an account review"
          openLabel="Record an account review"
          fields={FIELDS}
          adds
          action={saveReview.bind(null, brand.id, null)}
          submitLabel="Save review"
        />
      ) : null}
    </Panel>
  );
}

function Change({
  brandId,
  review,
  planned,
  day,
}: {
  brandId: string;
  review: AccountReview;
  planned: boolean;
  day: string;
}) {
  const name = planned
    ? `Write up or move the review of ${day}`
    : `Correct the review of ${day}`;
  return (
    <>
      <RecordForm
        title={name}
        openLabel={name}
        fields={FIELDS}
        initial={{
          at: time(review.held_at ?? review.scheduled_at),
          summary: words(review.summary),
          next_action: words(review.next_action),
        }}
        base={review.updated_at}
        action={saveReview.bind(null, brandId, review.id)}
        submitLabel="Save review"
      />
      <ActionButton
        label={planned ? "Cancel this review" : "Take this review back"}
        name={`${planned ? "Cancel this review" : "Take this review back"}: ${day}`}
        confirm={
          planned
            ? {
                text: "The meeting in the calendar is cancelled too, and the people on it are told.",
                yes: "Yes, cancel it",
              }
            : {
                text: "Only for a review that was recorded by mistake. The next review is due by the one before it again.",
                yes: "Yes, take it back",
              }
        }
        action={cancelReview.bind(null, review.id, review.updated_at)}
      />
    </>
  );
}
