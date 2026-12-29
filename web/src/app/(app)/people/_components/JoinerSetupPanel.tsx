"use client";

import { Check, CircleAlert, Lock, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ownerLabel } from "@/app/(app)/admin/role-profiles/_lib/profile";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { writesDailyUpdates } from "@/app/(app)/updates/_lib/access";
import { Chip } from "@/components/data/Chip";
import { FormGrid, FormWide } from "@/components/data/FormCard";
import { Table, Td, Th } from "@/components/data/Table";
import { Button } from "@/components/ui/button";
import { APP_ROLES, type AppRole, roleLabel } from "@/lib/enums";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";
import { answerOr, asMessage, NOT_LOADED } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import {
  cancelJoiner,
  checkJoinerEmail,
  createJoiner,
  readJoinerSheet,
  saveJoinerDraft,
} from "./JoinerSetupPanel.actions";
import type {
  JoinerProgress,
  JoinerSheet,
  PanelOptions,
} from "./JoinerSetupPanel.data";
import { JoinerProgressView } from "./JoinerSetupPanel.Progress";
import {
  blockingChecks,
  canSave,
  checklistOf,
  defaultsFor,
  domainOk,
  dueText,
  EMPLOYMENT_TYPES,
  EMPTY_PRIVATE,
  emptyForm,
  hasPrivate,
  isDirectRole,
  type JoinerCheck,
  type JoinerChecks,
  type JoinerForm,
  JOINER_STEPS,
  type JoinerStepKey,
  MEMBER_ROLES,
  type PrivateStep,
  privateStepSchema,
  REQUEST_APPROVER,
  REQUEST_LABEL,
  type RequestKind,
  requestKindsFor,
  ROLE_CARD,
  scorecardOf,
  suggestDisplayName,
} from "./JoinerSetupPanel.schema";

/** Autosave a moment after the last change (docs/09 §8: every field saves by itself). */
export const AUTOSAVE_MS = 1200;

/** Which checks belong to which step (the review step shows them all). */
const STEP_CHECKS: Partial<Record<JoinerStepKey, string[]>> = {
  person: [
    "domain",
    "email_new",
    "google_account",
    "name",
    "employee_code",
    "employee_code_format",
  ],
  job: ["role", "unit", "department", "manager", "joining"],
  work: ["requests"],
  week: ["tools", "buddy", "intro_meeting"],
};

/** What each step is for, under its title. */
const STEP_LEDE: Record<JoinerStepKey, string> = {
  person:
    "Their company Google account is how they sign in. Nothing reaches them until the person is created.",
  private: "For HR alone. These details are never kept in the sheet.",
  job: "The role decides what they see and fill. Change it later and their access moves at once.",
  work: "Reach beyond the role. Each item becomes a setup request to the person allowed to approve it. Approval applies it at once.",
  daily: "What is asked of them every working day, and their scorecard.",
  week: "Who meets them first, and what they need on the first day.",
  review: "",
};

const MANAGING_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "team_lead",
];

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type SaveState =
  | { kind: "idle" }
  | { kind: "held" }
  | { kind: "waiting" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error"; message: string }
  /** The sheet has another version now: nothing is saved until it is loaded. */
  | { kind: "conflict"; message: string };

export interface JoinerSetupPanelProps {
  /** Null when the page could not read what the panel needs this time. */
  options: PanelOptions | null;
  /** The saved sheet, or null for a new one. */
  sheet: JoinerSheet | null;
  /** After Create: what has happened since. */
  progress: JoinerProgress | null;
  /** HR, the Founder and the Business Head fill sheets. */
  canEdit: boolean;
  /** HR alone adds the private details (docs/04 §5); the Founder and the Business Head create without them. */
  privateDetails: boolean;
  /** Where Close goes. */
  closeHref: string;
}

/**
 * Keeps one panel open for as long as the address means the same joiner. The
 * page is read again often (live changes, the refresh after a save), and the
 * first save turns ?joiner=new into the sheet's id; what is typed in the panel,
 * above all the private step that is stored nowhere, must outlive both. So the
 * panel starts anew only for another joiner, and a read that failed leaves the
 * last one that worked.
 */
export function JoinerSetupPanel({
  options,
  sheet,
  progress,
  ...rest
}: JoinerSetupPanelProps) {
  const address = useSearchParams().get("joiner");
  const read = options ? { options, sheet, progress } : null;
  const [open, setOpen] = useState({
    address,
    round: 0,
    /** The id a new sheet got from its first save. */
    own: null as string | null,
    read,
  });
  const same =
    address === open.address || (address !== null && address === open.own);
  const fresh =
    read !== null &&
    (read.options !== open.read?.options ||
      read.sheet !== open.read.sheet ||
      read.progress !== open.read.progress);
  if (address !== open.address || fresh) {
    setOpen({
      address,
      round: same ? open.round : open.round + 1,
      own: same ? open.own : null,
      read: read ?? (same ? open.read : null),
    });
  }
  const onFirstSave = useCallback(
    (id: string) => setOpen((now) => ({ ...now, own: id })),
    [],
  );
  return open.read ? (
    <Panel
      key={open.round}
      {...rest}
      {...open.read}
      onFirstSave={onFirstSave}
    />
  ) : null;
}

/**
 * The New joiner side panel (docs/09 §8): 560 px on the right under the top bar
 * (the whole width on a phone, over the bottom bar), with the People list still
 * in view: from 1180 px on the page moves aside for it (people/page.tsx). Seven steps, autosaved as a
 * draft; live checks from the database; a review preview; Create. After
 * Create it shows the progress view instead of the form.
 */
function Panel({
  options,
  sheet,
  progress,
  canEdit,
  privateDetails,
  closeHref,
  onFirstSave,
}: JoinerSetupPanelProps & {
  options: PanelOptions;
  onFirstSave: (id: string) => void;
}) {
  // Here and not in the form: somebody else may send or create the sheet
  // meanwhile, and the form goes. Never stored, not in the browser either.
  const [priv, setPriv] = useState<PrivateStep>(EMPTY_PRIVATE);
  // They are lost on a reload: say so first.
  useEffect(() => {
    if (!hasPrivate(priv)) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [priv]);
  const name = sheet?.form.full_name || "New person";
  const place = [
    sheet?.form.role ? roleLabel(sheet.form.role) : null,
    options.departments.find((d) => d.id === sheet?.form.department_id)?.name,
    sheet?.form.joining_on
      ? `joins ${formatDate(sheet.form.joining_on)}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <aside
      aria-labelledby="joiner-panel-title"
      data-joiner-panel=""
      className="bg-card text-card-foreground border-input fixed top-14 right-0 bottom-0 z-41 flex w-full flex-col shadow-[-18px_0_44px_var(--psh)] sm:w-[560px] sm:border-l"
    >
      {sheet && sheet.status !== "draft" ? (
        <>
          <PanelHeader title={name} status={place} closeHref={closeHref} />
          {sheet.status === "submitted" ? (
            <SubmittedView
              sheet={sheet}
              options={options}
              canCancel={canEdit}
              closeHref={closeHref}
            />
          ) : sheet.status === "created" ? (
            <JoinerProgressView
              sheet={sheet}
              progress={progress}
              options={options}
              canTick={canEdit}
              canAddPrivate={privateDetails}
              typed={priv}
              onTyped={setPriv}
            />
          ) : (
            <div className="p-5 text-sm" data-cancelled="">
              <p className="font-medium">This joiner sheet was cancelled.</p>
              {sheet.cancelledReason ? (
                <p className="text-muted-foreground mt-1">
                  Reason: {sheet.cancelledReason}
                </p>
              ) : null}
            </div>
          )}
        </>
      ) : canEdit ? (
        <JoinerForm
          options={options}
          sheet={sheet}
          privateDetails={privateDetails}
          closeHref={closeHref}
          priv={priv}
          setPriv={setPriv}
          onFirstSave={onFirstSave}
        />
      ) : (
        <>
          <PanelHeader title={`New joiner · ${name}`} closeHref={closeHref} />
          <p className="p-5 text-sm">
            Only HR fills in joiner sheets. You will see the progress here after
            the person is created.
          </p>
        </>
      )}
    </aside>
  );
}

function PanelHeader({
  title,
  status,
  closeHref,
  onClose,
}: {
  title: string;
  status?: ReactNode;
  closeHref: string;
  /** When set, closing runs this (the form flushes its autosave first) instead of a plain link. */
  onClose?: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b py-3 pr-2.5 pl-5">
      <div className="min-w-0 flex-1">
        <h2
          id="joiner-panel-title"
          data-plain=""
          className="truncate text-base font-semibold"
        >
          {title}
        </h2>
        {status ? (
          <div className="text-muted-foreground text-[13px]">{status}</div>
        ) : null}
      </div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg pointer-coarse:size-11"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Close the panel</span>
        </button>
      ) : (
        <Link
          href={closeHref}
          replace
          className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg pointer-coarse:size-11"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Close the panel</span>
        </Link>
      )}
    </div>
  );
}

function JoinerForm({
  options,
  sheet,
  privateDetails,
  closeHref,
  priv,
  setPriv,
  onFirstSave,
}: {
  options: PanelOptions;
  sheet: JoinerSheet | null;
  privateDetails: boolean;
  closeHref: string;
  priv: PrivateStep;
  setPriv: (next: PrivateStep) => void;
  onFirstSave: (id: string) => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<JoinerForm>(
    () => sheet?.form ?? emptyForm(),
  );
  const [step, setStep] = useState<number>(() => sheet?.step ?? 1);
  const [checks, setChecks] = useState<JoinerChecks | null>(
    sheet?.checks ?? null,
  );
  const [emailAnswer, setEmailAnswer] = useState<{
    email: string;
    checks: JoinerCheck[];
  } | null>(null);
  const [save, setSave] = useState<SaveState>(
    sheet ? { kind: "saved", at: sheet.updatedAt } : { kind: "idle" },
  );
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [setupId, setSetupId] = useState<string | null>(sheet?.id ?? null);
  // Every change bumps the revision; a save only counts as current when no
  // change came in while it ran. One save runs at a time, so a new sheet is
  // inserted once.
  const [revision, setRevision] = useState(0);
  const [savedEmail, setSavedEmail] = useState(sheet?.form.work_email ?? "");
  const latest = useRef({
    form,
    step,
    revision,
    id: sheet?.id ?? null,
    domain: null as boolean | null,
    /** updated_at of the sheet these fields were filled from; it changes with the person's own saves only, never with a refresh. */
    version: sheet?.updatedAt ?? null,
    /** The last save got no answer: it may have arrived. */
    unsure: false,
    conflict: false,
  });
  const inFlight = useRef(false);
  /** The id of a new sheet, so a first save without an answer adds it once. */
  const newId = useRef(crypto.randomUUID());
  const savedRevision = useRef(0);

  // The live email check, as HR types.
  const typedEmail = form.work_email.trim();
  useEffect(() => {
    if (!typedEmail.includes("@")) return;
    const timer = setTimeout(async () => {
      const result = await answerOr(
        checkJoinerEmail({
          email: typedEmail,
          id: latest.current.id ?? undefined,
        }),
        () => asMessage(NOT_LOADED),
      );
      if (result.ok)
        setEmailAnswer({ email: typedEmail, checks: result.checks });
    }, 500);
    return () => clearTimeout(timer);
  }, [typedEmail]);
  const emailChecks =
    emailAnswer && emailAnswer.email === typedEmail ? emailAnswer.checks : null;
  // Security L-1: the work email is stored only once its domain check is
  // green; until then it stays in the browser.
  const domain = domainOk(form.work_email, emailAnswer, {
    email: savedEmail,
    checks,
  });

  useEffect(() => {
    latest.current = { ...latest.current, form, step, revision, domain };
  }, [form, step, revision, domain]);

  const touch = useCallback(() => {
    setRevision((n) => n + 1);
    setSave((now) => (now.kind === "conflict" ? now : { kind: "waiting" }));
  }, []);
  const refuse = useCallback((message: string) => {
    latest.current.conflict = true;
    setSave({ kind: "conflict", message });
  }, []);
  const update = useCallback(
    (patch: Partial<JoinerForm>) => {
      setForm((current) => ({ ...current, ...patch }));
      touch();
    },
    [touch],
  );

  // Autosave the form (never the private step). Resolves true once the
  // current revision is saved.
  const runSave = useCallback(async (): Promise<boolean> => {
    if (inFlight.current || latest.current.conflict) return false;
    const {
      form: value,
      step: stepNow,
      revision: rev,
      domain: domainNow,
    } = latest.current;
    if (!canSave(value)) {
      setSave({ kind: "idle" });
      return false;
    }
    if (domainNow !== true) {
      setSave({ kind: "held" });
      return false;
    }
    inFlight.current = true;
    setSave({ kind: "saving" });
    let answered = true;
    const result = await answerOr(
      saveJoinerDraft({
        ...(latest.current.id
          ? {
              id: latest.current.id,
              seen: latest.current.version,
              ...(latest.current.unsure ? { unsure: true } : {}),
            }
          : { new_id: newId.current }),
        step: stepNow,
        form: value,
      }),
      (text) => {
        answered = false;
        return asMessage(text);
      },
      "harmless",
    );
    inFlight.current = false;
    if (!result.ok) {
      if (!answered) latest.current.unsure = true;
      if (result.conflict) refuse(result.message);
      else setSave({ kind: "error", message: result.message });
      return false;
    }
    latest.current.version = result.savedAt;
    latest.current.unsure = false;
    if (!latest.current.id) {
      latest.current.id = result.id;
      setSetupId(result.id);
      onFirstSave(result.id);
      window.history.replaceState(null, "", `/people?joiner=${result.id}`);
      // The list behind the panel has a new joiner now.
      router.refresh();
    }
    setChecks(result.checks);
    setSavedEmail(value.work_email);
    savedRevision.current = rev;
    if (latest.current.revision === rev) {
      setSave({ kind: "saved", at: result.savedAt });
      return true;
    }
    // Something changed while saving: save again.
    setSave({ kind: "waiting" });
    return runSaveRef.current();
  }, [onFirstSave, refuse, router]);
  const runSaveRef = useRef(runSave);

  useEffect(() => {
    if (revision === 0) return;
    const timer = setTimeout(() => void runSave(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [revision, runSave]);

  // A save held for the domain check goes once the check is green.
  useEffect(() => {
    if (domain === true && save.kind === "held") void runSave();
  }, [domain, save.kind, runSave]);

  // QA D-2: Save and close (and the cross) save what is pending first, and
  // warn before typed private details or an unsavable draft are lost.
  const [closing, setClosing] = useState(false);
  async function close() {
    if (
      hasPrivate(priv) &&
      !window.confirm(
        "The private details you typed are not saved. They are added with Create or after the approval. Close and lose them?",
      )
    ) {
      return;
    }
    setClosing(true);
    for (let i = 0; inFlight.current && i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const blank =
      !latest.current.form.work_email.trim() &&
      !latest.current.form.full_name.trim();
    let ok = blank || latest.current.revision === savedRevision.current;
    if (!ok) ok = await runSave();
    setClosing(false);
    if (
      !ok &&
      !window.confirm(
        canSave(latest.current.form) && latest.current.domain === true
          ? "The last changes could not be saved. Close and lose them?"
          : "This draft is not saved: it needs the full name and a work email on an allowed domain. Close and lose it?",
      )
    ) {
      return;
    }
    // In place of the panel: Back must not open it again.
    router.replace(closeHref, { scroll: false });
    router.refresh();
  }

  /** After a conflict: the sheet as it is now, in place of what was typed. The private step stays. */
  const [loadingNew, setLoadingNew] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  async function loadNew() {
    const id = latest.current.id ?? newId.current;
    setLoadingNew(true);
    setLoadError(null);
    const result = await answerOr(readJoinerSheet(id), () =>
      asMessage(NOT_LOADED),
    );
    setLoadingNew(false);
    if (!result.ok) {
      setLoadError(result.message);
      return;
    }
    const now = result.sheet;
    if (now.status !== "draft") {
      // Another view shows it: the page reads the sheet again.
      router.refresh();
      return;
    }
    latest.current = {
      ...latest.current,
      id: now.id,
      version: now.updatedAt,
      unsure: false,
      conflict: false,
    };
    savedRevision.current = latest.current.revision;
    if (!setupId) {
      onFirstSave(now.id);
      window.history.replaceState(null, "", `/people?joiner=${now.id}`);
    }
    setSetupId(now.id);
    setForm(now.form);
    setChecks(now.checks);
    setSavedEmail(now.form.work_email);
    setCreateError(null);
    setSave({ kind: "saved", at: now.updatedAt });
  }

  const stepKey = JOINER_STEPS[step - 1]?.key ?? "person";
  const body = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const byButton = useRef(false);
  const goTo = (n: number) => {
    setStep(Math.min(Math.max(n, 1), JOINER_STEPS.length));
    touch();
  };
  /** Back and Next: the pressed button may go with its step, so the focus goes to the title. */
  const turnTo = (n: number) => {
    byButton.current = true;
    goTo(n);
  };
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    if (byButton.current) heading.current?.focus();
    byButton.current = false;
  }, [step]);

  const allChecks = useMemo(() => {
    const items = checks?.items ?? [];
    if (!emailChecks) return items;
    // The typed email's live answer replaces the saved one until the next save.
    return items
      .filter((c) => c.code !== "domain" && c.code !== "email_new")
      .concat(emailChecks);
  }, [checks, emailChecks]);
  const blocking = blockingChecks({
    items: allChecks,
    approvers: [],
    blocking: 0,
  });
  const privateCheck = privateStepSchema.safeParse(priv);
  const pending = save.kind === "waiting" || save.kind === "saving";
  // H-1 (user decision "approval first"): HR creates employees, sales
  // executives and talent at once; any other role is sent to its approver. The
  // Founder and the Business Head approve with Create, whatever the role.
  const direct = !privateDetails || isDirectRole(form.role);
  const approverName = checks?.sheet_approver_name ?? "the Business Head";
  const createBlockedBy: string | null = !setupId
    ? "Add the work email and the full name first"
    : save.kind === "held"
      ? "Use a work email on an allowed domain: the draft is saved once that check is green"
      : pending
        ? "Saving the draft…"
        : save.kind === "error" || save.kind === "conflict"
          ? save.kind === "conflict"
            ? "Load the new values first"
            : "Save the draft first"
          : !checks
            ? "The checks have not run yet"
            : blocking.length > 0
              ? `Fix ${blocking.length} ${blocking.length === 1 ? "check" : "checks"} first`
              : !direct && hasPrivate(priv)
                ? "Clear the private details in step 2 first: you add them after the approval"
                : !privateCheck.success
                  ? "Check the private details"
                  : null;

  async function create() {
    const { version } = latest.current;
    if (!setupId || !version || createBlockedBy) return;
    setCreating(true);
    setCreateError(null);
    const result = await answerOr(
      createJoiner({
        id: setupId,
        seen: version,
        private: direct && privateDetails ? priv : EMPTY_PRIVATE,
      }),
      asMessage,
      "harmless",
    );
    setCreating(false);
    if (!result.ok) {
      if (result.conflict) refuse(result.message);
      else setCreateError(result.message);
      return;
    }
    setPriv(EMPTY_PRIVATE);
    router.replace(`/people?joiner=${setupId}`, { scroll: false });
    router.refresh();
  }

  const stepChecks =
    stepKey === "review"
      ? allChecks
      : allChecks.filter((c) => (STEP_CHECKS[stepKey] ?? []).includes(c.code));

  return (
    <>
      <PanelHeader
        title={
          form.full_name.trim()
            ? `New joiner · ${form.full_name.trim()}`
            : "New joiner"
        }
        status={<SaveStatus state={save} />}
        closeHref={closeHref}
        onClose={() => void close()}
      />
      {save.kind === "conflict" ? (
        <div
          role="alert"
          data-conflict=""
          className="border-status-attention/40 bg-status-attention/8 flex shrink-0 flex-col items-start gap-2 border-b px-5 py-2.5 text-sm"
        >
          <p>{save.message}</p>
          {loadError ? <p>{loadError}</p> : null}
          <Button
            variant="outline"
            size="sm"
            disabled={loadingNew}
            onClick={() => void loadNew()}
          >
            {loadingNew ? "Loading…" : "Load the new values"}
          </Button>
        </div>
      ) : null}
      {sheet?.decisionNote ? (
        <div
          role="note"
          data-declined=""
          className="border-status-attention/40 bg-status-attention/8 shrink-0 border-b px-5 py-2.5 text-sm"
        >
          Declined
          {sheet.decidedAt ? ` ${formatDateTime(sheet.decidedAt)}` : ""}
          {sheet.approverId
            ? ` by ${options.people.find((p) => p.id === sheet.approverId)?.name ?? "the approver"}`
            : ""}
          : {sheet.decisionNote}. Change the sheet and send it again.
        </div>
      ) : null}
      <nav
        aria-label="Joiner sheet steps"
        className="shrink-0 border-b px-3.5 py-2.5"
      >
        <ol className="flex flex-wrap gap-1">
          {JOINER_STEPS.map((s) => {
            const now = s.n === step;
            // Behind the person and nothing red in it. Private details are only
            // in this window, so that step counts once something is typed.
            const done =
              s.n < step &&
              (s.key === "private"
                ? hasPrivate(priv)
                : !blocking.some((c) => STEP_CHECKS[s.key]?.includes(c.code)));
            return (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => goTo(s.n)}
                  aria-current={now ? "step" : undefined}
                  className={cn(
                    "relative inline-flex min-h-[30px] items-center gap-1.5 rounded-full border pr-2.5 pl-1 text-xs font-medium transition-colors pointer-coarse:min-h-10",
                    now
                      ? "bg-selected text-link border-primary/30"
                      : "text-muted-foreground hover:bg-surface-2 hover:text-foreground border-transparent",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-5 place-items-center rounded-full text-[11px]",
                      now
                        ? "bg-primary text-primary-foreground"
                        : done
                          ? "bg-status-ok/20 text-status-ok"
                          : "bg-accent",
                    )}
                  >
                    {done ? (
                      <>
                        <Check aria-hidden="true" className="size-3" />
                        <span className="sr-only">{s.n}</span>
                      </>
                    ) : (
                      s.n
                    )}
                  </span>{" "}
                  {s.label}
                  {s.key === "private" ? (
                    <Lock aria-hidden="true" className="size-3" />
                  ) : null}
                  {done ? <span className="sr-only">, done</span> : null}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <section
        ref={body}
        aria-label={JOINER_STEPS[step - 1]?.label}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pt-[18px] pb-6"
      >
        <div>
          <h3
            ref={heading}
            tabIndex={-1}
            data-plain=""
            className="text-lg font-semibold outline-none"
          >
            {JOINER_STEPS[step - 1]?.label}
          </h3>
          <p className="text-muted-foreground text-[13px]">
            {stepKey === "review"
              ? direct
                ? "Everything below happens when you click Create."
                : `Everything below happens when ${approverName} approves this sheet.`
              : STEP_LEDE[stepKey]}
          </p>
        </div>
        {stepKey === "person" ? (
          <PersonStep form={form} update={update} />
        ) : stepKey === "private" ? (
          <PrivateStepView
            forHr={privateDetails}
            value={priv}
            onChange={setPriv}
            role={form.role}
            approverName={approverName}
          />
        ) : stepKey === "job" ? (
          <JobStep form={form} update={update} options={options} />
        ) : stepKey === "work" ? (
          <WorkStep
            form={form}
            update={update}
            options={options}
            checks={checks}
          />
        ) : stepKey === "daily" ? (
          <DailyStep form={form} update={update} options={options} />
        ) : stepKey === "week" ? (
          <WeekStep form={form} update={update} options={options} />
        ) : (
          <ReviewStep
            form={form}
            options={options}
            checks={checks}
            priv={priv}
            privateDetails={privateDetails}
            direct={direct}
            approverName={approverName}
          />
        )}
        {stepChecks.length > 0 ? <CheckList checks={stepChecks} /> : null}
        {stepKey === "review" && setupId ? (
          <CancelSheet
            id={setupId}
            version={async () => {
              // A save on its way changes the version.
              for (let i = 0; inFlight.current && i < 100; i++)
                await new Promise((resolve) => setTimeout(resolve, 100));
              return latest.current.version;
            }}
            onConflict={refuse}
            onDone={() => {
              router.replace(closeHref);
              router.refresh();
            }}
          />
        ) : null}
      </section>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-3">
        {stepKey === "review" ? (
          <div className="w-full">
            <p
              id="create-blocked"
              className="text-muted-foreground text-xs"
              aria-live="polite"
            >
              {createBlockedBy ??
                (direct
                  ? "Create makes the person and starts everything above, in one go."
                  : `Create sends this sheet to ${approverName} to approve. Their approval makes the person and starts everything above; then you add the private details.`)}
            </p>
            {createError ? (
              <p role="alert" className="text-status-critical text-sm">
                {createError}
              </p>
            ) : null}
          </div>
        ) : null}
        <Button
          variant="outline"
          onClick={() => void close()}
          disabled={closing}
        >
          {closing ? "Saving…" : "Save and close"}
        </Button>
        <span className="flex-1" />
        {step > 1 ? (
          <Button key="back" variant="outline" onClick={() => turnTo(step - 1)}>
            Back
          </Button>
        ) : null}
        {stepKey === "review" ? (
          <Button
            key="create"
            onClick={() => void create()}
            disabled={createBlockedBy !== null || creating}
            aria-describedby="create-blocked"
          >
            {creating ? (
              direct ? (
                "Creating…"
              ) : (
                "Sending…"
              )
            ) : direct ? (
              <span className="max-w-[12em] truncate">
                {`Create ${form.full_name.trim().split(/\s+/)[0]}`.trim()}
              </span>
            ) : (
              "Send for approval"
            )}
          </Button>
        ) : (
          <Button key="next" onClick={() => turnTo(step + 1)}>
            Next
          </Button>
        )}
      </div>
    </>
  );
}

function SaveStatus({ state }: { state: SaveState }) {
  const text =
    state.kind === "saved"
      ? `Draft saved ${formatTime(state.at)}`
      : state.kind === "saving"
        ? "Saving…"
        : state.kind === "waiting"
          ? "Changes not saved yet"
          : state.kind === "held"
            ? "Not saved: the work email needs an allowed domain"
            : state.kind === "conflict"
              ? "Not saved: the sheet was changed meanwhile"
              : state.kind === "error"
                ? state.message
                : "Add the work email and name to save a draft";
  return (
    <span
      aria-live="polite"
      data-save-state={state.kind}
      className={cn(
        "block",
        ["error", "held", "conflict"].includes(state.kind) &&
          "text-status-critical",
      )}
    >
      {text}
    </span>
  );
}

function CheckList({ checks }: { checks: JoinerCheck[] }) {
  return (
    <ul
      aria-label="Checks"
      className="bg-surface-2 flex flex-col gap-[7px] rounded-[10px] border px-3.5 py-3 text-sm"
    >
      {checks.map((c) => (
        <li
          key={c.code}
          data-check={c.code}
          data-ok={c.ok}
          className="flex items-start gap-2"
        >
          {c.ok ? (
            <Check
              aria-hidden="true"
              className="text-status-ok mt-0.5 size-4 shrink-0"
            />
          ) : (
            <CircleAlert
              aria-hidden="true"
              className={cn(
                "mt-0.5 size-4 shrink-0",
                c.blocking ? "text-status-critical" : "text-status-attention",
              )}
            />
          )}
          <span>
            <span className="sr-only">
              {c.ok ? "Passed: " : c.blocking ? "Blocks Create: " : "Warning: "}
            </span>
            {c.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

const inputClass = `${INPUT} w-full min-w-0`;
const tickClass = "accent-primary mt-0.5 size-4 shrink-0";

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: ReactNode;
  required?: boolean;
  children: (id: string) => ReactNode;
}) {
  const id = `jf-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-status-critical">
            {" "}
            *
          </span>
        ) : null}
      </label>
      {children(id)}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}

type Update = (patch: Partial<JoinerForm>) => void;

function PersonStep({ form, update }: { form: JoinerForm; update: Update }) {
  return (
    <FormGrid>
      <FormWide>
        <Field label="Work email" required hint="Their company Google address.">
          {(id) => (
            <input
              id={id}
              type="email"
              autoComplete="off"
              className={inputClass}
              value={form.work_email}
              onChange={(e) => update({ work_email: e.target.value })}
              required
            />
          )}
        </Field>
      </FormWide>
      <Field label="Full name" required>
        {(id) => (
          <input
            id={id}
            className={inputClass}
            value={form.full_name}
            onChange={(e) => {
              const full = e.target.value;
              const autoName =
                form.display_name === "" ||
                form.display_name === suggestDisplayName(form.full_name);
              update({
                full_name: full,
                ...(autoName ? { display_name: suggestDisplayName(full) } : {}),
              });
            }}
            required
          />
        )}
      </Field>
      <Field label="Display name" hint="Filled in from the full name.">
        {(id) => (
          <input
            id={id}
            className={inputClass}
            value={form.display_name}
            onChange={(e) => update({ display_name: e.target.value })}
          />
        )}
      </Field>
      <Field label="Employee code" hint="For example KG-0001.">
        {(id) => (
          <input
            id={id}
            className={inputClass}
            value={form.employee_code}
            onChange={(e) => update({ employee_code: e.target.value })}
          />
        )}
      </Field>
      <Field label="Location">
        {(id) => (
          <input
            id={id}
            className={inputClass}
            value={form.location}
            onChange={(e) => update({ location: e.target.value })}
          />
        )}
      </Field>
      <FormWide>
        <Field
          label="Work phone"
          hint="An office number. The person turns WhatsApp alerts on in their own settings."
        >
          {(id) => (
            <input
              id={id}
              type="tel"
              className={inputClass}
              value={form.work_phone}
              onChange={(e) => update({ work_phone: e.target.value })}
            />
          )}
        </Field>
      </FormWide>
    </FormGrid>
  );
}

function PrivateStepView({
  forHr,
  value,
  onChange,
  role,
  approverName,
}: {
  value: PrivateStep;
  onChange: (next: PrivateStep) => void;
  role: AppRole | "";
  approverName: string;
  forHr: boolean;
}) {
  const set = (patch: Partial<PrivateStep>) => onChange({ ...value, ...patch });
  if (!forHr) {
    return (
      <p role="note" data-private-later="" className="text-sm">
        HR adds the private details after you create the person. Nobody else
        reads or writes them.
      </p>
    );
  }
  if (role !== "" && !isDirectRole(role)) {
    return (
      <div
        role="note"
        data-private-later=""
        className="border-status-attention/40 bg-status-attention/8 flex flex-col gap-2 rounded-[10px] border px-3 py-2.5 text-sm"
      >
        <p className="font-medium">
          You add these after the approval. Never enter salary, bank, PAN or
          Aadhaar here.
        </p>
        <p className="text-muted-foreground">
          A {roleLabel(role)} is approved by {approverName} first, and the
          private details are never kept in the sheet they read. Once the person
          is created, you are told, and you add the personal email, phone, date
          of birth and emergency contact from this panel.
        </p>
        {hasPrivate(value) ? (
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onChange(EMPTY_PRIVATE)}
            >
              Clear what was typed
            </Button>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <>
      <div
        role="note"
        className="border-status-attention/40 bg-status-attention/8 rounded-[10px] border px-3 py-2.5 text-sm"
      >
        <p className="font-medium">
          <Lock
            aria-hidden="true"
            className="text-status-attention mr-1.5 inline size-4 align-[-3px]"
          />
          HR only. Never enter salary, bank, PAN or Aadhaar here.
        </p>
        <p className="text-muted-foreground mt-1">
          These details are not saved in the draft. They go straight to the
          person&apos;s private record when you click Create. If you close or
          reload the page before Create, type them again. For a role that is
          approved first, you add them after the approval.
        </p>
      </div>
      <FormGrid>
        <Field label="Personal email">
          {(id) => (
            <input
              id={id}
              type="email"
              autoComplete="off"
              className={inputClass}
              value={value.personal_email}
              onChange={(e) => set({ personal_email: e.target.value })}
            />
          )}
        </Field>
        <Field label="Personal phone">
          {(id) => (
            <input
              id={id}
              type="tel"
              autoComplete="off"
              className={inputClass}
              value={value.personal_phone}
              onChange={(e) => set({ personal_phone: e.target.value })}
            />
          )}
        </Field>
        <Field label="Date of birth">
          {(id) => (
            <input
              id={id}
              type="date"
              className={inputClass}
              value={value.date_of_birth}
              onChange={(e) => set({ date_of_birth: e.target.value })}
            />
          )}
        </Field>
        <Field label="Emergency contact" hint="Name and number.">
          {(id) => (
            <input
              id={id}
              autoComplete="off"
              className={inputClass}
              value={value.emergency_contact}
              onChange={(e) => set({ emergency_contact: e.target.value })}
            />
          )}
        </Field>
      </FormGrid>
    </>
  );
}

/** The manager docs/09 §8 suggests: the department lead, or the unit head for heads and Team Leads. */
export function suggestedManager(
  form: Pick<JoinerForm, "role" | "department_id" | "unit_id">,
  options: Pick<PanelOptions, "departments" | "units">,
): string | null {
  const dept = options.departments.find((d) => d.id === form.department_id);
  const unitId = form.unit_id || dept?.unit_id || "";
  const unit = options.units.find((u) => u.id === unitId);
  if (form.role === "employee" && dept?.lead_person_id) {
    return dept.lead_person_id;
  }
  return unit?.head_person_id ?? dept?.lead_person_id ?? null;
}

function JobStep({
  form,
  update,
  options,
}: {
  form: JoinerForm;
  update: Update;
  options: PanelOptions;
}) {
  const nameOf = (id: string | null) =>
    options.people.find((p) => p.id === id)?.name ?? null;
  const suggestion = suggestedManager(form, options);
  const managers = options.people.filter((p) =>
    MANAGING_ROLES.includes(p.role),
  );
  return (
    <FormGrid>
      <Field label="Role" required>
        {(id) => (
          <select
            id={id}
            className={inputClass}
            value={form.role}
            onChange={(e) => {
              const role = e.target.value as AppRole | "";
              update({
                role,
                requests: [],
                ...(role ? defaultsFor(role, options.roleProfiles) : {}),
              });
            }}
          >
            <option value="">Pick a role</option>
            {APP_ROLES.filter(
              (r) => r !== "founder" && r !== "business_head",
            ).map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Unit" required>
        {(id) => (
          <select
            id={id}
            className={inputClass}
            value={form.unit_id}
            onChange={(e) => update({ unit_id: e.target.value })}
          >
            <option value="">Pick a unit</option>
            {options.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label="Department"
        required={form.role === "team_lead" || form.role === "employee"}
      >
        {(id) => (
          <select
            id={id}
            className={inputClass}
            value={form.department_id}
            onChange={(e) => {
              const dept = options.departments.find(
                (d) => d.id === e.target.value,
              );
              const hadLead = form.requests.some(
                (r) => r.kind === "department_lead",
              );
              update({
                department_id: e.target.value,
                ...(dept && !form.unit_id ? { unit_id: dept.unit_id } : {}),
                // QA L-2: a lead request names their own department, so a
                // new department replaces it.
                requests: [
                  ...form.requests.filter((r) => r.kind !== "department_lead"),
                  ...(hadLead && dept
                    ? [{ kind: "department_lead" as const, scope_id: dept.id }]
                    : []),
                ],
              });
            }}
          >
            <option value="">No department</option>
            {options.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <FormWide>
        <RoleCard form={form} options={options} />
      </FormWide>
      <Field label="Designation">
        {(id) => (
          <input
            id={id}
            className={inputClass}
            value={form.designation}
            onChange={(e) => update({ designation: e.target.value })}
          />
        )}
      </Field>
      <Field
        label="Manager"
        required
        hint={
          suggestion && suggestion !== form.manager_id ? (
            <>
              Suggested: {nameOf(suggestion)}.{" "}
              <button
                type="button"
                className="text-link underline underline-offset-4"
                onClick={() => update({ manager_id: suggestion })}
              >
                Use {nameOf(suggestion)}
              </button>
            </>
          ) : suggestion ? (
            "Suggested from the department or unit."
          ) : undefined
        }
      >
        {(id) => (
          <select
            id={id}
            className={inputClass}
            value={form.manager_id}
            onChange={(e) => update({ manager_id: e.target.value })}
          >
            <option value="">Pick a manager</option>
            {managers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({roleLabel(p.role)})
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Employment type">
        {(id) => (
          <select
            id={id}
            className={inputClass}
            value={form.employment_type}
            onChange={(e) =>
              update({
                employment_type: e.target
                  .value as JoinerForm["employment_type"],
              })
            }
          >
            {EMPLOYMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.replace("_", " ").replace(/^./, (c) => c.toUpperCase())}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Joining date" required>
        {(id) => (
          <input
            id={id}
            type="date"
            className={inputClass}
            value={form.joining_on}
            onChange={(e) => update({ joining_on: e.target.value })}
          />
        )}
      </Field>
      <Field
        label="Reason for a joining date in the past"
        hint="Only needed when the joining date has passed."
      >
        {(id) => (
          <input
            id={id}
            className={inputClass}
            value={form.joining_override_reason}
            onChange={(e) =>
              update({ joining_override_reason: e.target.value })
            }
          />
        )}
      </Field>
      <Field label="Probation ends">
        {(id) => (
          <input
            id={id}
            type="date"
            className={inputClass}
            value={form.probation_ends_on}
            onChange={(e) => update({ probation_ends_on: e.target.value })}
          />
        )}
      </Field>
      <FormWide>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[13px] font-medium">
            Working days
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((label, i) => {
              const day = i + 1;
              const on = form.working_days.includes(day);
              return (
                <label
                  key={label}
                  className="border-input inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium"
                >
                  <input
                    type="checkbox"
                    className="accent-primary size-4"
                    checked={on}
                    onChange={() =>
                      update({
                        working_days: on
                          ? form.working_days.filter((d) => d !== day)
                          : [...form.working_days, day].sort(),
                      })
                    }
                  />
                  {label}
                </label>
              );
            })}
          </div>
        </fieldset>
      </FormWide>
    </FormGrid>
  );
}

/** What the picked role sees and fills. */
function RoleCard({
  form,
  options,
}: {
  form: JoinerForm;
  options: PanelOptions;
}) {
  if (!form.role)
    return (
      <p className="text-muted-foreground text-[13px]">
        Each role sets what the person sees and fills.
      </p>
    );
  const card = ROLE_CARD[form.role];
  const unit = options.units.find((u) => u.id === form.unit_id)?.name;
  return (
    <div
      data-role-card={form.role}
      className="bg-selected border-primary/30 rounded-[10px] border px-3 py-2.5 text-sm"
    >
      <p>
        <span className="font-semibold">{roleLabel(form.role)}</span>
        {unit ? ` · ${unit}` : ""}
      </p>
      <p className="mt-1">
        <span className="text-soft text-[13px]">Sees:</span> {card.sees}
      </p>
      <p>
        <span className="text-soft text-[13px]">Fills:</span> {card.fills}
      </p>
    </div>
  );
}

function WorkStep({
  form,
  update,
  options,
  checks,
}: {
  form: JoinerForm;
  update: Update;
  options: PanelOptions;
  checks: JoinerChecks | null;
}) {
  const kinds = requestKindsFor(form.role);
  const nameOf = (id: string | null | undefined) =>
    options.people.find((p) => p.id === id)?.name ?? null;
  const approverFor = (kind: RequestKind, scope: string) =>
    checks?.approvers.find((a) => a.kind === kind && a.scope_id === scope)
      ?.approver_name ?? null;
  const [scope, setScope] = useState("");
  const [roleOnBrand, setRoleOnBrand] =
    useState<(typeof MEMBER_ROLES)[number]>("executor");
  const [note, setNote] = useState("");

  if (!form.role) {
    return <p className="text-sm">Pick the role in step 3 first.</p>;
  }
  if (kinds.length === 0) {
    return (
      <p className="text-sm">
        Nothing extra for {roleLabel(form.role)}: their reach comes from the
        role.
        {form.role === "sales_exec"
          ? " Sales Operations adds them to lead routing after Create."
          : ""}
      </p>
    );
  }

  const add = (kind: RequestKind, scopeId: string) => {
    if (!scopeId) return;
    if (form.requests.some((r) => r.kind === kind && r.scope_id === scopeId)) {
      return;
    }
    update({
      requests: [
        ...form.requests,
        {
          kind,
          scope_id: scopeId,
          ...(kind === "brand_member" ? { role_on_brand: roleOnBrand } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      ],
    });
    setScope("");
    setNote("");
  };
  const remove = (i: number) =>
    update({ requests: form.requests.filter((_, n) => n !== i) });

  const dept = options.departments.find((d) => d.id === form.department_id);
  const scopeName = (kind: RequestKind, id: string) => {
    if (kind === "department_lead" || kind === "scope_grant") {
      const d = options.departments.find((x) => x.id === id);
      if (d) return d.name;
    }
    if (kind === "unit_head" || kind === "scope_grant") {
      const u = options.units.find((x) => x.id === id);
      if (u) return u.name;
    }
    return options.scopes.find((s) => s.id === id)?.name ?? "Unknown";
  };

  return (
    <>
      {kinds.includes("department_lead") ? (
        dept ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className={tickClass}
              checked={form.requests.some(
                (r) => r.kind === "department_lead" && r.scope_id === dept.id,
              )}
              onChange={(e) =>
                e.target.checked
                  ? add("department_lead", dept.id)
                  : update({
                      requests: form.requests.filter(
                        (r) => r.kind !== "department_lead",
                      ),
                    })
              }
            />
            <span>
              Make them the lead of {dept.name}
              <span className="text-muted-foreground block text-xs">
                {dept.lead_person_id
                  ? `${nameOf(dept.lead_person_id)} is the ${dept.name} lead today.`
                  : `${dept.name} has no lead today.`}{" "}
                Approver: {REQUEST_APPROVER.department_lead}.
              </span>
            </span>
          </label>
        ) : (
          <p className="text-sm">Pick their department in step 3 first.</p>
        )
      ) : null}
      {kinds
        .filter((k) => k !== "department_lead")
        .map((kind) => {
          const choices =
            kind === "unit_head"
              ? options.units.map((u) => ({
                  id: u.id,
                  name: u.name,
                  detail: u.head_person_id
                    ? `${nameOf(u.head_person_id)} heads it today`
                    : "no head today",
                }))
              : options.scopes
                  .filter((s) =>
                    kind === "project_member"
                      ? s.kind === "project"
                      : s.kind === "brand",
                  )
                  .map((s) => ({
                    id: s.id,
                    name: s.name,
                    detail: s.holder_name
                      ? kind === "brand_account_manager"
                        ? `from ${s.holder_name}`
                        : `held by ${s.holder_name}`
                      : "",
                  }));
          return (
            <fieldset
              key={kind}
              className="flex flex-col gap-2 rounded-[10px] border p-3.5"
            >
              <legend className="px-1 text-sm font-medium">
                {REQUEST_LABEL[kind]}
              </legend>
              <p className="text-muted-foreground text-xs">
                Approver: {REQUEST_APPROVER[kind]}.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-xs">
                  Pick one
                  <select
                    className={inputClass}
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                  >
                    <option value="">Choose</option>
                    {choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.detail ? ` · ${c.detail}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                {kind === "brand_member" ? (
                  <label className="flex flex-col gap-1 text-xs">
                    Their role on it
                    <select
                      className={inputClass}
                      value={roleOnBrand}
                      onChange={(e) =>
                        setRoleOnBrand(
                          e.target.value as (typeof MEMBER_ROLES)[number],
                        )
                      }
                    >
                      {MEMBER_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r.replace("_", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
              {kind === "brand_account_manager" ? (
                <label className="flex flex-col gap-1 text-xs">
                  Handover note
                  <input
                    className={inputClass}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
              ) : null}
              <div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => add(kind, scope)}
                  disabled={!scope}
                >
                  <Plus aria-hidden="true" />
                  Add
                </Button>
              </div>
              {choices.length === 0 ? (
                <p className="text-muted-foreground text-xs">
                  Nothing to pick yet.
                </p>
              ) : null}
            </fieldset>
          );
        })}
      {form.requests.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h4 className="text-sm font-semibold">
            Approvals that will be requested
          </h4>
          <ul
            aria-label="Setup requests"
            className="flex flex-col gap-1 text-sm"
          >
            {form.requests.map((r, i) => (
              <li
                key={`${r.kind}-${r.scope_id}`}
                className="flex items-center gap-2 rounded-lg border px-2 py-1"
              >
                <span className="flex-1">
                  {REQUEST_LABEL[r.kind]}: {scopeName(r.kind, r.scope_id)}
                  {r.role_on_brand
                    ? ` as ${r.role_on_brand.replace("_", " ")}`
                    : ""}
                  <span className="text-muted-foreground block text-xs">
                    Approver:{" "}
                    {approverFor(r.kind, r.scope_id) ??
                      `${REQUEST_APPROVER[r.kind]} (worked out on save)`}
                  </span>
                </span>
                {r.kind !== "department_lead" ? (
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    className="hover:bg-accent flex size-8 items-center justify-center rounded-lg"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    <span className="sr-only">
                      Remove {scopeName(r.kind, r.scope_id)}
                    </span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

const writes = (form: JoinerForm) =>
  form.role === "" || writesDailyUpdates(form.role);

function DailyStep({
  form,
  update,
  options,
}: {
  form: JoinerForm;
  update: Update;
  options: PanelOptions;
}) {
  return (
    <>
      {writes(form) ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className={tickClass}
            checked={form.daily_update_required}
            onChange={(e) =>
              update({ daily_update_required: e.target.checked })
            }
          />
          Daily update on
        </label>
      ) : (
        <p className="text-sm">This role writes no daily updates.</p>
      )}
      <FormGrid>
        <Field
          label="Capacity points per week"
          hint="From the role profile; change it if this person carries less or more."
        >
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              max={200}
              className={inputClass}
              value={form.capacity_points_per_week}
              onChange={(e) =>
                update({
                  capacity_points_per_week: Math.max(
                    0,
                    Math.min(200, Math.trunc(Number(e.target.value) || 0)),
                  ),
                })
              }
            />
          )}
        </Field>
      </FormGrid>
      <Scorecard form={form} options={options} />
    </>
  );
}

/** A titled part of a step. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <h4 className="font-semibold">{title}</h4>
      {children}
    </div>
  );
}

const NOT_READ =
  "The role profile could not be read, so this cannot be shown now. Create works all the same.";

/** The KPIs this role and place put on the person's scorecard. */
function Scorecard({
  form,
  options,
}: {
  form: JoinerForm;
  options: PanelOptions;
}) {
  const kpis = form.role ? scorecardOf(form, options) : [];
  return (
    <Part title={`KPI scorecard${kpis?.length ? ` · ${kpis.length}` : ""}`}>
      {!form.role ? (
        <p>Pick the role in step 3 first.</p>
      ) : kpis === null ? (
        <p>{NOT_READ}</p>
      ) : kpis.length === 0 ? (
        <p>No KPIs for this role.</p>
      ) : (
        <>
          <ul className="flex flex-wrap gap-1.5" aria-label="KPI scorecard">
            {kpis.map((name) => (
              <li key={name} className="flex max-w-full">
                <Chip className="shrink whitespace-normal">{name}</Chip>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-[13px]">
            KPI targets: set later by the manager. The scorecard shows
            &quot;tracking only&quot; until targets exist.
          </p>
        </>
      )}
    </Part>
  );
}

function WeekStep({
  form,
  update,
  options,
}: {
  form: JoinerForm;
  update: Update;
  options: PanelOptions;
}) {
  const [policy, setPolicy] = useState("");
  const policies = [...new Set([...options.policies, ...form.policies])];
  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  return (
    <>
      <FormGrid>
        <Field
          label="Intro meeting (IST)"
          hint="A meeting on the joining day with the joiner, their manager and the buddy."
        >
          {(id) => (
            <input
              id={id}
              type="datetime-local"
              className={inputClass}
              value={form.intro_meeting_at}
              onChange={(e) => update({ intro_meeting_at: e.target.value })}
            />
          )}
        </Field>
        <Field label="Buddy">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={form.buddy_id}
              onChange={(e) => update({ buddy_id: e.target.value })}
            >
              <option value="">No buddy</option>
              {options.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </FormGrid>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">
          Tools and access needed
        </legend>
        <p className="text-muted-foreground text-xs">
          Access requests only, never passwords. Each becomes a checklist item
          for its owner.
        </p>
        {options.tools.map((t) => (
          <label key={t.code} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className={tickClass}
              checked={form.tools.includes(t.code)}
              onChange={() => update({ tools: toggle(form.tools, t.code) })}
            />
            <span>
              {t.label}
              {t.owner ? (
                <span className="text-muted-foreground block text-xs">
                  Given by{" "}
                  {ownerLabel(t.owner, roleLabel).replace(/^Their/, "their")}
                </span>
              ) : null}
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">
          Policies to acknowledge
        </legend>
        {policies.map((p) => (
          <label key={p} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className={tickClass}
              checked={form.policies.includes(p)}
              onChange={() => update({ policies: toggle(form.policies, p) })}
            />
            {p}
          </label>
        ))}
        <div className="flex items-end gap-2">
          <label className="flex flex-1 flex-col gap-1 text-xs">
            Add a policy
            <input
              className={inputClass}
              value={policy}
              onChange={(e) => setPolicy(e.target.value)}
            />
          </label>
          <Button
            variant="outline"
            onClick={() => {
              const p = policy.trim();
              if (p && !form.policies.includes(p)) {
                update({ policies: [...form.policies, p] });
              }
              setPolicy("");
            }}
            disabled={!policy.trim()}
          >
            Add policy
          </Button>
        </div>
      </fieldset>
      <Field label="Welcome note" hint="Shown on their first sign-in.">
        {(id) => (
          <textarea
            id={id}
            rows={3}
            className={inputClass}
            value={form.welcome_note}
            onChange={(e) => update({ welcome_note: e.target.value })}
          />
        )}
      </Field>
    </>
  );
}

function ReviewStep({
  form,
  options,
  checks,
  priv,
  privateDetails,
  direct,
  approverName,
}: {
  form: JoinerForm;
  options: PanelOptions;
  checks: JoinerChecks | null;
  priv: PrivateStep;
  privateDetails: boolean;
  direct: boolean;
  approverName: string;
}) {
  const nameOf = (id: string) =>
    options.people.find((p) => p.id === id)?.name ?? "not set";
  const dept = options.departments.find((d) => d.id === form.department_id);
  const who = form.full_name.trim() || "The joiner";
  const card = form.role ? ROLE_CARD[form.role] : null;
  const lines = form.role ? checklistOf(form, options) : [];
  const steps =
    options.roleProfiles.find((p) => p.role === form.role)?.steps ?? null;
  const approvers = checks?.approvers ?? [];
  const daily = form.daily_update_required && writes(form);
  const manager = form.manager_id ? nameOf(form.manager_id) : null;
  /** An owner by name where the sheet says who it is, else by role. */
  const ownerOf = (code: string) => {
    const lead = options.people.find(
      (p) => p.id === dept?.lead_person_id && p.role === "team_lead",
    )?.name;
    return (
      (code === "manager"
        ? manager
        : code === "team_lead"
          ? (lead ?? manager)
          : null) ?? (code ? ownerLabel(code, roleLabel) : "Nobody yet")
    );
  };
  const rows: [string, ReactNode][] = [
    [
      "Created by",
      !form.role
        ? "Role not set"
        : direct
          ? "You, when you click Create"
          : `${approverName}, who approves this sheet; you send it with Create`,
    ],
    [
      "Role",
      `${form.role ? roleLabel(form.role) : "not set"}${dept ? ` · ${dept.name}` : ""} · manager ${manager ?? "not set"}`,
    ],
    [
      "Daily update",
      `${daily ? "On" : "Off"}, ${form.capacity_points_per_week} capacity points a week`,
    ],
    [
      "Private details",
      !privateDetails
        ? "HR adds them after you create the person"
        : !direct
          ? "You add them after the approval"
          : hasPrivate(priv)
            ? "Saved to the private record on Create"
            : "None typed (you can add them later)",
    ],
  ];
  const start = direct ? "On Create" : "On the approval";
  const messages: [string, string][] = [
    ...(direct
      ? []
      : ([
          ["When you send it", `${approverName}: the sheet, with your request`],
        ] as [string, string][])),
    [
      start,
      `${manager ?? "Their manager"}: “${who} joins${form.joining_on ? ` on ${formatDate(form.joining_on)}` : ""}: set their first tasks”`,
    ],
    ...approvers
      .filter((a) => !a.with_sheet)
      .map((a): [string, string] => [
        start,
        `${a.approver_name ?? "Nobody yet"}: approval request, ${a.label}`,
      ]),
    ...(form.intro_meeting_at
      ? ([
          [
            start,
            "The intro meeting is booked with them, their manager and the buddy",
          ],
        ] as [string, string][])
      : []),
    [
      "1 working day before joining, or at once if that has passed",
      `${who}: welcome email to ${form.work_email || "their work email"}, with how to sign in`,
    ],
  ];
  return (
    <>
      <Part title="Sign-in">
        <p>
          {form.joining_on ? (
            <>
              {who} can sign in with Google as{" "}
              <span className="font-semibold">
                {form.work_email || "their work email"}
              </span>{" "}
              from {formatDate(form.joining_on)}.
            </>
          ) : (
            "Joining date not set."
          )}
        </p>
      </Part>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        {rows.map(([term, detail]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
      <Part title="What they will see">
        <p>{card?.sees ?? "Role not set."}</p>
      </Part>
      <Part title="What they will fill">
        <p>{card?.fills ?? "Role not set."}</p>
      </Part>
      <Scorecard form={form} options={options} />
      <Part
        title={`Joiner checklist${lines?.length ? ` · ${lines.length}` : ""}`}
      >
        {lines === null ? (
          <p>{NOT_READ}</p>
        ) : lines.length === 0 ? (
          <p>Role not set.</p>
        ) : (
          <Table label="Joiner checklist" stack>
            <thead>
              <tr>
                <Th>Item</Th>
                <Th>Owner</Th>
                <Th>Due</Th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.item}>
                  <Td l="Item">{line.item}</Td>
                  <Td l="Owner">{ownerOf(line.owner)}</Td>
                  <Td l="Due">{dueText(line.days)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Part>
      <Part
        title={`Their get-started steps${steps?.length ? ` · ${steps.length}` : ""}`}
      >
        {!form.role ? (
          <p>Role not set.</p>
        ) : steps === null ? (
          <p>{NOT_READ}</p>
        ) : steps.length === 0 ? (
          <p>None for this role.</p>
        ) : (
          <>
            <ol className="text-muted-foreground list-decimal pl-5 text-[13px]">
              {steps.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ol>
            <p className="text-muted-foreground text-[13px]">
              Due from their first sign-in.
            </p>
          </>
        )}
      </Part>
      <Part
        title={`Approvals requested${approvers.length ? ` · ${approvers.length}` : ""}`}
      >
        {approvers.length === 0 ? (
          <p>None. Their reach comes from the role.</p>
        ) : (
          <ul className="divide-y">
            {approvers.map((a) => (
              <li
                key={`${a.kind}-${a.scope_id}`}
                className="flex items-baseline justify-between gap-3 py-1.5"
              >
                <span className="min-w-0">{a.label}</span>
                <span className="text-muted-foreground max-w-[45%] text-right text-[13px]">
                  {a.with_sheet
                    ? "Approved with the sheet"
                    : (a.approver_name ?? "Nobody yet")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Part>
      <Part title="Messages that go out">
        <ul className="divide-y">
          {messages.map(([when, text]) => (
            <li
              key={`${when}-${text}`}
              className="flex items-baseline justify-between gap-3 py-1.5"
            >
              <span className="min-w-0">{text}</span>
              <span className="text-muted-foreground max-w-[38%] text-right text-[13px]">
                {when}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground text-[13px]">
          The welcome note is kept on the sheet; showing it at first sign-in is
          not available yet.
        </p>
      </Part>
    </>
  );
}

/** A sheet sent for approval: frozen until its approver decides (HR may still cancel it). */
function SubmittedView({
  sheet,
  options,
  canCancel,
  closeHref,
}: {
  sheet: JoinerSheet;
  options: PanelOptions;
  canCancel: boolean;
  closeHref: string;
}) {
  const router = useRouter();
  const approver =
    options.people.find((p) => p.id === sheet.approverId)?.name ??
    "the approver";
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5 text-sm"
      data-submitted=""
    >
      <p className="font-medium">
        Sent to {approver} for approval
        {sheet.submittedAt ? ` ${formatDateTime(sheet.submittedAt)}` : ""}.
      </p>
      <p className="text-muted-foreground">
        Nothing is created yet. When {approver} approves, the person is created
        with everything on the sheet, and you are told to add the private
        details. A decline comes back here as a draft, with the note.
      </p>
      {canCancel ? (
        <CancelSheet
          id={sheet.id}
          version={async () => sheet.updatedAt}
          onDone={() => {
            router.replace(closeHref);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function CancelSheet({
  id,
  version,
  onConflict,
  onDone,
}: {
  id: string;
  /** The version the person sees when they press. */
  version: () => Promise<string | null>;
  /** Where the form says it; without one it is said here. */
  onConflict?: (message: string) => void;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          Cancel this joiner sheet
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-[10px] border p-3.5">
      <label className="flex flex-col gap-1 text-sm">
        Why is it cancelled?
        <input
          className={inputClass}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {error ? (
        <p role="alert" className="text-status-critical text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={!reason.trim()}
          onClick={async () => {
            const result = await answerOr(
              cancelJoiner({ id, seen: await version(), reason }),
              asMessage,
              "harmless",
            );
            if (result.ok) onDone();
            else if (result.conflict && onConflict) onConflict(result.message);
            else setError(result.message);
          }}
        >
          Cancel the sheet
        </Button>
        <Button variant="outline" onClick={() => setOpen(false)}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
