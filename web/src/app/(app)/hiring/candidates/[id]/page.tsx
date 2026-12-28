import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { isoToIstLocal } from "@/app/(app)/calendar/_lib/schema";
import { dayText, UUID } from "@/app/(app)/decisions/_lib/registers";
import { Card } from "@/app/(app)/people/_components/PeopleParts";
import { keepsRecords } from "@/app/(app)/people/_lib/model";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { StatusChip } from "@/components/data/StatusChip";
import type { Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  BookInterviewForm,
  type BookStart,
} from "../../_components/BookInterviewForm";
import {
  AskInterviewForm,
  CancelInterviewButton,
  DropInterviewButton,
  EditCandidateForm,
  FeedbackForm,
  Fold,
  MoveCandidateForm,
} from "../../_components/HiringForms";
import {
  Facts,
  Feedback,
  History,
  NoHiring,
  NotHere,
  Note,
  TEXT_LINK,
  When,
} from "../../_components/HiringParts";
import {
  type CandidateReach,
  loadCandidate,
  loadCandidateReach,
  loadRecruiters,
} from "../../_lib/data";
import {
  type Candidate,
  HIRING_ROLES,
  type Interview,
  interviewWord,
  owesFeedback,
  raisesRequisitions,
  runsHiring,
  started,
  takesCandidates,
} from "../../_lib/model";

/** Never the candidate's name: a title ends up in the browser's history. */
export const metadata: Metadata = { title: "Candidate · Kiganto OS" };

/**
 * One candidate (docs/02 F21), for Talent, HR, the Founder, the Business Head
 * and the hiring Team Lead (docs/04 §3). The Team Lead does not read the email.
 */
export default async function CandidatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return <NoHiring />;
  const { id } = await params;
  const c = UUID.test(id) ? await loadCandidate(id) : null;
  if (c === "error")
    return (
      <ErrorState description="The candidate could not be loaded. Try again in a moment." />
    );
  if (!c) return <NotHere what="candidate" />;
  const edits = runsHiring(me.role) && c.cleared_at === null;
  const [reach, recruiters] = await Promise.all([
    loadCandidateReach(c.id),
    edits ? loadRecruiters() : [],
  ]);
  return (
    <Page>
      <header>
        <PageHead
          title={c.name}
          lede={
            <>
              For{" "}
              {c.requisition ? (
                <Link
                  href={`/hiring/${c.requisition.id}`}
                  className={`${TEXT_LINK} break-words`}
                >
                  {c.requisition.role_title}
                </Link>
              ) : (
                "a requisition that is not available"
              )}
            </>
          }
          actions={<StatusChip enumName="candidate_stage" value={c.stage} />}
        />
      </header>
      {c.cleared_at ? (
        <Note>
          The personal details were cleared on {formatDate(c.cleared_at)}. The
          stages stay for the numbers.
        </Note>
      ) : null}
      <Cols
        main={
          reach === null ? (
            <ErrorState description="The steps and interviews could not be loaded. Try again in a moment." />
          ) : (
            <>
              <NextStep c={c} reach={reach} me={me} />
              <Interviews c={c} reach={reach} me={me} />
            </>
          )
        }
        side={
          <>
            <Card id="candidate-details" title="Details">
              <Facts facts={facts(c)} />
              {edits ? (
                recruiters === null ? (
                  <Note>The form could not be loaded.</Note>
                ) : (
                  <Fold label="Edit the details">
                    <EditCandidateForm
                      id={c.id}
                      recruiters={
                        c.owner && !recruiters.some((p) => p.id === c.owner?.id)
                          ? [...recruiters, c.owner]
                          : recruiters
                      }
                      current={{
                        name: c.name,
                        email: c.email ?? null,
                        source: c.source,
                        owner_id: c.owner?.id ?? null,
                        consent_on: c.consent_on,
                      }}
                    />
                  </Fold>
                )
              ) : null}
            </Card>
            {reach === null ? null : (
              <Card id="candidate-history" title="History">
                <History rows={reach.history} />
              </Card>
            )}
          </>
        }
      />
    </Page>
  );
}

function facts(c: Candidate): [string, ReactNode][] {
  const offer = c.offer_issued_on
    ? `Made ${dayText(c.offer_issued_on)}, ${
        c.offer_accepted === null
          ? "no answer yet"
          : c.offer_accepted
            ? "accepted"
            : "declined"
      }`
    : "None";
  return [
    [
      "Email",
      c.email === undefined
        ? "Read by Talent, HR, the Founder and the Business Head"
        : (c.email ?? "Not recorded"),
    ],
    ["Where they come from", c.source ?? "Not recorded"],
    ["Recruiter", c.owner?.name ?? "Not chosen"],
    [
      "Agreed that we keep their details",
      dayText(c.consent_on, "Not recorded"),
    ],
    ["Offer", offer],
    ["Joining", dayText(c.joining_on, "No day agreed")],
    ["Added", formatDate(c.created_at)],
  ];
}

function NextStep({
  c,
  reach,
  me,
}: {
  c: Candidate;
  reach: CandidateReach;
  me: Me;
}) {
  return (
    <Card id="candidate-next" title="Next step">
      {c.stage === "accepted" ? (
        <p className="text-sm">
          {keepsRecords(me.role) ? (
            <>
              They accepted.{" "}
              <Link href="/people?joiner=new" className={TEXT_LINK}>
                Start the joiner sheet
              </Link>
              , then mark them joined here on the day.
            </>
          ) : (
            "They accepted. HR starts the joiner sheet and marks them joined on the day."
          )}
        </p>
      ) : null}
      {reach.moves.length > 0 ? (
        <MoveCandidateForm
          key={c.stage}
          id={c.id}
          stage={c.stage}
          moves={reach.moves}
        />
      ) : (
        <Note>
          {c.cleared_at
            ? "Nothing more is recorded for them."
            : "The next step is someone else's."}
        </Note>
      )}
    </Card>
  );
}

const startOf = (i: Interview | null): BookStart => ({
  interview_id: i?.interview_id ?? null,
  version: i?.version ?? "",
  starts: i?.starts_at ? isoToIstLocal(i.starts_at) : "",
  ends: i?.ends_at ? isoToIstLocal(i.ends_at) : "",
  location: i?.location ?? "",
  people: (i?.panel ?? []).map((p) => p.person_id),
});

function Interviews({
  c,
  reach,
  me,
}: {
  c: Candidate;
  reach: CandidateReach;
  me: Me;
}) {
  const mine = me.person.id;
  const books =
    raisesRequisitions(me.role) &&
    c.stage === "interview" &&
    c.requisition !== null &&
    takesCandidates(c.requisition.status);
  const waiting = reach.interviews.some((i) => i.status === "waiting");
  const book = (i: Interview | null) => {
    const start = startOf(i);
    return (
      <BookInterviewForm
        // Made anew once something is saved, so an old clash or time does not stay.
        key={JSON.stringify(start)}
        candidateId={c.id}
        start={start}
        interviewers={reach.interviewers}
      />
    );
  };
  return (
    <Card id="candidate-interviews" title="Interviews">
      {reach.interviews.length === 0 ? (
        <Note>
          {books
            ? "None yet."
            : "None yet. They are booked once the candidate is at the interview stage."}
        </Note>
      ) : (
        <ul className="divide-y">
          {reach.interviews.map((i) => (
            <li
              key={i.interview_id}
              data-interview={i.interview_id}
              data-status={i.status}
              className="flex flex-col gap-2 py-3"
            >
              <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
                <span className="font-medium">
                  <When interview={i} />
                </span>
                <span>{interviewWord(i)}</span>
              </div>
              <p className="text-muted-foreground text-xs break-words">
                {i.meeting_id
                  ? `Booked by ${i.organizer_name ?? "someone not recorded"}${i.location ? ` · ${i.location}` : ""}`
                  : `Asked for on ${formatDateTime(i.asked_at)}`}
                {i.meeting_id && i.can_open ? (
                  <>
                    {" · "}
                    <Link
                      href={`/calendar/${i.meeting_id}`}
                      className={TEXT_LINK}
                    >
                      Open in the calendar
                    </Link>
                  </>
                ) : null}
              </p>
              <Feedback interview={i} hidden={owesFeedback(i, mine)} />
              {owesFeedback(i, mine) ? (
                started(i) ? (
                  <FeedbackForm id={i.interview_id} />
                ) : (
                  <Note>
                    You are an interviewer: your feedback opens here when it
                    starts.
                  </Note>
                )
              ) : null}
              {books && i.status === "waiting" ? (
                <>
                  <Fold label="Book it">{book(i)}</Fold>
                  <DropInterviewButton id={i.interview_id} />
                </>
              ) : null}
              {raisesRequisitions(me.role) &&
              i.status === "scheduled" &&
              !started(i) ? (
                <>
                  <Note>
                    Tell the candidate yourself: the panel does not write to
                    them.
                  </Note>
                  <CancelInterviewButton
                    key={i.version}
                    id={i.interview_id}
                    version={i.version}
                    about={i.starts_at ? formatDateTime(i.starts_at) : ""}
                  />
                </>
              ) : null}
              {books &&
              i.status === "scheduled" &&
              i.organizer_id === mine &&
              !started(i) ? (
                <Fold label="Change the time or the interviewers">
                  {book(i)}
                </Fold>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {books && !waiting ? (
        <Fold label="Another interview">
          <div className="flex flex-col gap-6">
            {book(null)}
            <AskInterviewForm id={c.id} />
          </div>
        </Fold>
      ) : null}
    </Card>
  );
}
