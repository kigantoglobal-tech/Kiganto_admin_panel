import { BackLink as BackToList } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { loadSowLines } from "@/app/(app)/tasks/_lib/data";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { isTop } from "@/lib/top";
import {
  BackLink,
  Facts,
  OutLink,
  RightsUnknown,
} from "../../influencers/_components/parts";
import {
  CorrectForm,
  LiveForm,
  MoveForm,
  PeopleForm,
  PostForm,
  PublishForm,
  QcForm,
  RecordLiveForm,
  ReviewForm,
  TakeBackForm,
} from "../_components/forms";
import { PlainText, PostBadge, PostNote } from "../_components/parts";
import {
  accountLabel,
  loadBrandChoices,
  loadOptions,
  loadPost,
  loadPostReviews,
  loadPostRights,
  loadQcReviewers,
  loadTemplates,
  type PostDetail,
  type PostReview,
} from "../_lib/data";
import {
  ANSWER_TEXT,
  answeredPoints,
  changeClearsQc,
  checkPoints,
  contentAccess,
  editable,
  isLead,
  isTeamLead,
  needsAccount,
  nextStatuses,
  qcSkipped,
} from "../_lib/model";
import { liveStart, peopleStart, postStart } from "../_lib/start";

export const metadata: Metadata = { title: "Post · Kiganto OS" };

const BASE = "/agency/content";
const SUMMARY =
  "text-link cursor-pointer text-sm underline-offset-4 hover:underline";

function NotFound() {
  return (
    <Page>
      <PageHead title="Post" lede="One post of a brand's calendar." />
      <NoAccess
        title="This post is not available"
        actions={
          <BackToList
            href={BASE}
            className={buttonVariants({ variant: "outline" })}
          >
            Back to the calendar
          </BackToList>
        }
      >
        It does not exist, or it is for a brand that is not shared with you. Ask
        your team lead if you need it.
      </NoAccess>
    </Page>
  );
}

const count = (n: number | null) =>
  n === null ? "Not available" : n.toLocaleString("en-IN");

/** What the platform said about the post, or why there is nothing (G-10: never a zero that was not read). */
function Figures({ post }: { post: PostDetail }) {
  if (!post.published_url || post.external_post_id === null)
    return (
      <p className="text-muted-foreground text-sm">
        {post.published_url
          ? "No figures read yet. They come the night after the link is added, when the account is connected and the link is one of its posts."
          : "Add the link to the live post to read its figures."}
      </p>
    );
  return (
    <Facts
      rows={[
        ["Views", count(post.views)],
        ["Reach", count(post.reach)],
        ["Interactions", count(post.engagements)],
      ]}
    />
  );
}

function Reviews({ reviews }: { reviews: PostReview[] | null }) {
  if (reviews === null)
    return (
      <p role="alert" className="text-sm">
        The reviews could not be loaded. Reload the page to try again.
      </p>
    );
  if (reviews.length === 0)
    return <p className="text-muted-foreground text-sm">No review yet.</p>;
  return (
    <ul
      aria-label="Reviews"
      className="flex max-w-2xl flex-col divide-y rounded-xl border"
    >
      {reviews.map((review) => (
        <li key={review.id} className="flex flex-col gap-1 px-3 py-2 text-sm">
          <span className="flex flex-wrap items-center gap-2">
            {review.kind === "client" ? "Client answer" : "Internal review"}
            {review.round === null ? "" : `, round ${review.round}`}
            <StatusChip enumName="review_decision" value={review.decision} />
          </span>
          {review.note ? (
            <span className="wrap-anywhere whitespace-pre-line">
              {review.note}
            </span>
          ) : null}
          <span className="text-muted-foreground text-xs">
            Recorded by {review.reviewer?.name ?? "someone"},{" "}
            {formatDateTime(review.decided_at)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The answers that were kept with the passed QC. */
function CheckedPoints({ checklist }: { checklist: unknown }) {
  const answers = answeredPoints(checklist);
  if (answers.length === 0) return null;
  return (
    <details>
      <summary className={SUMMARY}>Show the checklist</summary>
      <ul
        aria-label="Checked points"
        className="mt-2 flex max-w-2xl flex-col divide-y rounded-xl border text-sm"
      >
        {answers.map((point) => (
          <li
            key={point.code}
            className="flex flex-wrap justify-between gap-x-4 px-3 py-2"
          >
            <span className="min-w-0 wrap-anywhere">{point.question}</span>
            <span>{ANSWER_TEXT[point.answer] ?? "Not answered"}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Creative({ post }: { post: PostDetail }) {
  const item = post.studio_item;
  const rows: [string, React.ReactNode][] = [
    [
      "Creative",
      <OutLink
        key="creative"
        url={post.asset_url}
        missing={
          item
            ? "The Studio item"
            : post.studio_item_id
              ? "A Studio item that is hidden from you"
              : "Not added yet"
        }
      >
        Open the final creative
      </OutLink>,
    ],
  ];
  if (item)
    rows.push(
      [
        "Studio item",
        <Link
          key="item"
          href={`/studio/${item.id}`}
          className="text-link underline underline-offset-4"
        >
          {item.title}
        </Link>,
      ],
      [
        "Its files",
        <OutLink key="files" url={item.asset_url} missing="Not added yet">
          Open the files
        </OutLink>,
      ],
    );
  return <Facts rows={rows} />;
}

/** One post: what goes out, QC, the client's answer, and what went out (docs/02 F11). */
export default async function PostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!contentAccess(me.role) || !UUID.test(id)) return <NotFound />;
  const post = await loadPost(id);
  if (post === "error")
    return (
      <ErrorState description="The post could not be loaded. Try again in a moment." />
    );
  if (!post) return <NotFound />;

  const [rights, reviews, alerts] = await Promise.all([
    loadPostRights(post),
    loadPostReviews(post.id),
    loadAlertBadges("content_item", [post.id]),
  ]);
  const write = rights?.write ?? false;
  const lead = write && isLead(me.role);
  const teamLead = write && isTeamLead(me.role);
  const top = isTop(me.role);
  const live = post.published_at !== null;
  const late = qcSkipped(post);
  const internal = post.brand?.kind === "internal";
  /** The people of its Studio item too, as private.content_workers has it. */
  const film = post.studio_item;
  const mine =
    !top &&
    [
      post.owner_id,
      post.designer_id,
      ...(post.worker_ids ?? []),
      ...(film?.worker_ids ?? []),
      film && !["brief", "scheduled"].includes(film.stage)
        ? film.owner_id
        : null,
    ].includes(me.person.id);
  /** QC waits: at internal review, or afterwards for a post that went past it. */
  const wantsQc =
    post.qc_passed_at === null && (post.status === "internal_review" || late);
  const checks = wantsQc && teamLead && !mine;
  const atClient = post.status === "client_review";
  const reviewsNow =
    !live &&
    (atClient
      ? rights?.clientAnswer
      : post.status === "internal_review" &&
        rights?.review &&
        me.role !== "account_manager" &&
        !mine);
  const edits = write && editable(post);
  const [choices, sowLines, options, templates, reviewers] = await Promise.all([
    edits ? loadBrandChoices(post.brand_id) : null,
    edits ? loadSowLines(post.brand_id) : null,
    teamLead ? loadOptions() : null,
    checks ? loadTemplates() : null,
    wantsQc && !checks ? loadQcReviewers(post.id) : null,
  ]);
  const template = templates?.find((t) => t.active) ?? null;
  const moves = write
    ? nextStatuses(post, {
        lead,
        internal,
        account: !needsAccount(post),
      }).filter((s) => s !== "published")
    : [];
  const publishes = write && post.status === "scheduled" && !late;

  return (
    <Page data-post={post.id}>
      {alerts.has(post.id) ? (
        <RecordAlerts
          recordType="content_item"
          recordId={post.id}
          what="post"
          path={`${BASE}/${post.id}`}
          pageKey="content"
        />
      ) : null}
      <PageHead
        above={<BackLink href={BASE}>Back to the calendar</BackLink>}
        title={post.title}
        lede={`${enumLabel("content_format", post.format)} for ${brandText(post.brand_id, post.brand?.name ?? null)}, planned for ${formatDateTime(post.planned_publish_at)}.`}
      >
        <div className="group/badge flex flex-wrap items-center gap-2">
          <StatusChip enumName="content_status" value={post.status} />
          <PostNote post={post} now={new Date()} />
          <PostBadge post={post} />
          <AlertBadge label={post.title} count={alerts.get(post.id)} />
        </div>
      </PageHead>
      <Card>
        <Facts
          rows={[
            ["Brand", brandText(post.brand_id, post.brand?.name ?? null)],
            ["Format", enumLabel("content_format", post.format)],
            [
              "Account",
              post.account
                ? accountLabel(post.account)
                : post.social_account_id
                  ? "Hidden from you"
                  : "Not chosen yet",
            ],
            ["Planned for", formatDateTime(post.planned_publish_at)],
            ["Owner", post.owner?.name ?? "Owner hidden"],
            [
              "Designer",
              post.designer?.name ?? (post.designer_id ? "Hidden" : "None"),
            ],
            [
              "SOW line",
              post.sow_item?.deliverable ??
                (post.sow_item_id ? "Hidden from you" : "Not linked"),
            ],
          ]}
        />
      </Card>

      {rights === null ? <RightsUnknown /> : null}
      {rights && !write && post.owner_id === me.person.id ? (
        <p role="note" className="text-sm">
          You own this post but you are not on its brand, so you cannot work on
          it. Ask the brand&apos;s Account Manager to add you.
        </p>
      ) : null}
      {late ? (
        <p
          role="note"
          className="border-status-critical/40 max-w-2xl rounded-lg border px-3 py-2 text-sm"
        >
          {live
            ? "This post is live without QC."
            : "This post was scheduled without QC."}{" "}
          A Team Lead who did not work on it checks it now and says why QC was
          skipped.
        </p>
      ) : null}

      <Section id="post-out" title="What goes out">
        <PlainText>{post.caption ?? "No caption yet."}</PlainText>
        <Creative post={post} />
        {live ? (
          <p className="text-muted-foreground text-sm">
            The post is live, so what went out stays as it was.
          </p>
        ) : !write ? null : choices ? (
          <details>
            <summary className={SUMMARY}>Edit the post</summary>
            <div className="mt-3 flex flex-col gap-3">
              {changeClearsQc(post) ? (
                <p className="text-muted-foreground max-w-xl text-sm">
                  Another format, caption, account or creative takes QC and the
                  client&apos;s approval away, and the post goes back to
                  internal review. Another time or title does not.
                </p>
              ) : null}
              <PostForm
                id={post.id}
                start={postStart(post)}
                accounts={choices.accounts}
                studioItems={choices.studioItems}
                sowLines={sowLines}
              />
            </div>
          </details>
        ) : (
          <p role="alert" className="text-sm">
            The form could not be loaded. Reload the page to try again.
          </p>
        )}
      </Section>

      {moves.length > 0 || publishes ? (
        <Section id="post-next" title="Next step">
          {post.status === "internal_review" && !post.qc_passed_at ? (
            <p className="text-muted-foreground text-sm">
              It goes on once QC has passed.
            </p>
          ) : null}
          {post.status === "approved" && needsAccount(post) ? (
            <p className="text-muted-foreground text-sm">
              Choose the account under Edit the post before it is scheduled.
            </p>
          ) : null}
          {post.status === "published" ? (
            <p className="text-muted-foreground max-w-xl text-sm">
              Marked as published by mistake? It goes back to internal review
              without its link, and QC is done again.
            </p>
          ) : null}
          {moves.length > 0 ? (
            <MoveForm id={post.id} from={post.status} to={moves} />
          ) : null}
          {publishes ? <PublishForm id={post.id} /> : null}
        </Section>
      ) : null}

      <Section id="post-qc" title="QC">
        {post.qc_passed_at ? (
          <>
            <p className="text-sm">
              Passed by {post.qc_passer?.name ?? "someone"},{" "}
              {formatDateTime(post.qc_passed_at)}.
            </p>
            {post.qc_late_reason ? (
              <PlainText>Recorded afterwards: {post.qc_late_reason}</PlainText>
            ) : null}
            <CheckedPoints checklist={post.qc_checklist} />
          </>
        ) : (
          <p className="text-sm">
            {wantsQc
              ? "Not passed yet."
              : "Not passed. It is done while the post is at internal review; nothing is scheduled without it."}
          </p>
        )}
        {checks && template ? (
          <QcForm
            key={JSON.stringify([
              post.content_version,
              template.id,
              template.items,
            ])}
            id={post.id}
            version={post.content_version}
            template={{
              id: template.id,
              name: template.name,
              points: checkPoints(template.items),
            }}
            late={late}
          />
        ) : checks ? (
          <p role="alert" className="text-sm">
            {templates === null
              ? "The checklist could not be loaded. Reload the page to try again."
              : "No checklist is in use. Choose one under QC checklists first."}
          </p>
        ) : wantsQc ? (
          <p className="text-muted-foreground text-sm">
            {teamLead && mine
              ? "You worked on this post, so another Team Lead does its QC. "
              : ""}
            {reviewers === null
              ? "A Team Lead who did not work on this post fills the checklist here."
              : reviewers.length === 0
                ? "Nobody else can do its QC yet. Ask the Account Manager to add another Team Lead to the brand."
                : `Can do it: ${reviewers.join(", ")}`}
          </p>
        ) : null}
      </Section>

      <Section id="post-reviews" title="Reviews">
        <Reviews reviews={reviews} />
        {!internal &&
        post.client_approved_at === null &&
        ["client_review", "approved", "scheduled", "published"].includes(
          post.status,
        ) ? (
          <p className="text-muted-foreground text-sm">
            The client&apos;s approval is not recorded. The brand&apos;s Account
            Manager records it here while the post is at client review.
          </p>
        ) : null}
        {reviewsNow ? (
          <ReviewForm
            key={`${post.content_version}:${reviews?.length}`}
            id={post.id}
            version={post.content_version}
            client={atClient}
          />
        ) : null}
      </Section>

      <Section id="post-live" title="Published">
        {live ? (
          <>
            <Facts
              rows={[
                ["Live since", formatDateTime(post.published_at)],
                [
                  "Link",
                  <OutLink
                    key="link"
                    url={post.published_url}
                    missing="Not added yet"
                  >
                    Open the live post
                  </OutLink>,
                ],
              ]}
            />
            <Figures post={post} />
            {teamLead && post.status === "published" ? (
              <CorrectForm
                id={post.id}
                correct={post.publish_correct !== false}
              />
            ) : post.publish_correct === false ? (
              <p className="text-sm">
                The Team Lead marked it as wrong: copy, creative, tags or time.
              </p>
            ) : null}
            {write ? (
              <details>
                <summary className={SUMMARY}>Correct the link</summary>
                <div className="mt-3 flex flex-col gap-4">
                  <LiveForm id={post.id} start={liveStart(post)} />
                  {lead && post.status !== "published" ? (
                    <TakeBackForm id={post.id} />
                  ) : null}
                </div>
              </details>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">Not published yet.</p>
            {write && !post.qc_passed_at && post.status !== "cancelled" ? (
              <details>
                <summary className={SUMMARY}>
                  It went out already, without QC
                </summary>
                <div className="mt-3 flex flex-col gap-3">
                  <p className="text-muted-foreground max-w-xl text-sm">
                    Record it here. The Team Lead is told, checks it afterwards
                    and says why QC was skipped.
                  </p>
                  <RecordLiveForm id={post.id} />
                </div>
              </details>
            ) : null}
          </>
        )}
      </Section>

      {teamLead ? (
        <Section id="post-people" title="Owner and designer">
          <p className="text-muted-foreground max-w-xl text-sm">
            Whoever owns or designs the post does not do its QC.
          </p>
          {options ? (
            <PeopleForm
              id={post.id}
              start={peopleStart(post)}
              people={options.owners}
            />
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
