"use client";

import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  LockKeyhole,
  MessageSquare,
  X,
} from "lucide-react";
import {
  type ElementType,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { useNotificationsOptional } from "@/components/notifications/NotificationsProvider";
import { useBadge } from "@/components/threads/BadgeProvider";
import { Conversation } from "@/components/threads/Conversation";
import { badgeName, type ConversationKey } from "@/components/threads/model";
import {
  type ChatTarget,
  useThreads,
} from "@/components/threads/PopoverProvider";
import { Button } from "@/components/ui/button";
import {
  formatDateTime,
  formatRelative,
  formatTime,
  ruleText,
} from "@/lib/format";
import { AlertForm, type FormKind } from "./AlertForms";
import { useAlertsOptional } from "./AlertsProvider";
import { actOnAlert, AlertsError, loadAlert } from "./data";
import {
  type AlertDetails,
  alertTargets,
  eventText,
  nextStep,
  noTask,
  recordHref,
  recordNoun,
  standing,
  withheld,
} from "./model";
import { forgetAlert } from "./unsent";

const REFRESH_MS = 60_000;

const CHANGED =
  "Someone changed this alert while you had it open, so nothing was done. This is how it is now.";

/**
 * One alert (docs/03 §5, docs/09 AlertPopover): what is wrong and since when,
 * the record, whose it is, who was told and who is next, its history, and
 * what this person may do about it. Shown in the window in the middle of the
 * screen (AlertPopover) and inside the bell's. Everything comes from one call
 * that runs as the person; the offers are the database's, and it checks them
 * again on each write.
 */
export function AlertView({
  alertId,
  outline = false,
  onBack,
  onClose,
  onOpenOther,
  TitleAs = "h2",
}: {
  alertId: string;
  /** Opened by a link: outline the row it belongs to on the page behind. */
  outline?: boolean;
  onBack?: () => void;
  onClose: () => void;
  onOpenOther: (id: string) => void;
  TitleAs?: ElementType;
}) {
  const { visit, openThread, outline: outlineOnPage } = useThreads();
  const notifications = useNotificationsOptional();
  const changed = useAlertsOptional()?.changed;
  const [alert, setAlert] = useState<AlertDetails | null | undefined>(
    undefined,
  );
  const [failed, setFailed] = useState(false);
  const [readAt, setReadAt] = useState<Date | null>(null);
  const [view, setView] = useState<"alert" | "comments">("alert");
  const [form, setForm] = useState<{ kind: FormKind; seen: string } | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const root = useRef<HTMLDivElement | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    try {
      const next = await loadAlert(alertId);
      if (!live.current || mine !== request.current) return;
      setAlert(next);
      setReadAt(new Date());
      setFailed(false);
      // Closed, or not mine to read any more: words typed for it have nowhere to go.
      if (!next?.live) forgetAlert(alertId);
    } catch {
      if (live.current && mine === request.current) setFailed(true);
    }
  }, [alertId]);

  // Read when it opens, when something new arrives for the person, when the tab comes back, and every minute.
  const news = notifications?.version;
  useEffect(() => {
    live.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      live.current = false;
    };
  }, [load, news]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [load]);

  // Opening it marks its notifications read (docs/03 §2 Unread).
  const marked = useRef(new Set<string>());
  useEffect(() => {
    if (!alert || !notifications) return;
    const ids = notifications.rows
      .filter(
        (r) =>
          r.alert_id === alertId &&
          !(r.read_at && r.seen_at) &&
          !marked.current.has(r.id),
      )
      .map((r) => r.id);
    if (ids.length === 0) return;
    ids.forEach((id) => marked.current.add(id));
    const now = new Date().toISOString();
    void notifications.patch(ids, { read_at: now, seen_at: now });
  }, [alert, alertId, notifications]);

  const outlined = useRef(false);
  useEffect(() => {
    if (!alert || !outline || outlined.current) return;
    outlined.current = true;
    outlineOnPage(alertTargets(alert));
  }, [alert, outline, outlineOnPage]);

  // What had the focus is gone after an action: the box that says what happened takes it, once it is on the page.
  const wanted = useRef<string | null>(null);
  const focusOn = (selector: string) => {
    wanted.current = selector;
  };
  useEffect(() => {
    if (!wanted.current) return;
    const target = root.current?.querySelector<HTMLElement>(wanted.current);
    if (!target) return;
    wanted.current = null;
    target.focus();
  });

  /** Shows the answer of a write; true when it was done. */
  function settle(
    result: { done: boolean; alert: AlertDetails | null },
    said: string,
  ) {
    request.current += 1; // a read that started before the write is old
    setAlert(result.alert);
    setReadAt(new Date());
    setFailed(false);
    setError(null);
    setMessage(result.done ? said : CHANGED);
    if (result.done) {
      setForm(null);
      changed?.();
      notifications?.refresh();
      focusOn("[data-alert-message]");
      return;
    }
    // The form stays with what was typed, now over the alert as it is.
    setForm((f) =>
      f && result.alert?.live ? { ...f, seen: result.alert.version } : null,
    );
    if (!result.alert?.live) focusOn("[data-alert-message]");
  }

  async function wake(seen: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      settle(
        await actOnAlert({ id: alertId, seen, action: "wake" }),
        "The alert is open again.",
      );
    } catch (e) {
      setError(
        e instanceof AlertsError ? e.message : "That did not work. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const header = (title: string, action?: ReactNode) => (
    <div className="flex items-center gap-2 border-b px-3 py-2">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span className="sr-only">Back to notifications</span>
        </button>
      ) : null}
      <span className="bg-selected text-link flex size-8 shrink-0 items-center justify-center rounded-lg">
        <BellRing aria-hidden="true" className="size-4" />
      </span>
      <TitleAs className="line-clamp-3 min-w-0 flex-1 text-sm leading-tight font-semibold break-words">
        {ruleText(title)}
      </TitleAs>
      {action}
      <button
        type="button"
        onClick={onClose}
        className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg"
      >
        <X aria-hidden="true" className="size-4" />
        <span className="sr-only">Close</span>
      </button>
    </div>
  );

  if (alert === undefined)
    return (
      <div className="flex h-full flex-col">
        {header("Alert")}
        {failed ? (
          <div className="p-4">
            <ErrorState
              title="This alert could not be loaded"
              description="Nothing was changed. Try again in a moment."
              retry={() => void load()}
            />
          </div>
        ) : (
          <p role="status" className="text-muted-foreground p-6 text-sm">
            Loading the alert…
          </p>
        )}
      </div>
    );

  if (alert === null)
    return (
      <div className="flex h-full flex-col">
        {header("No access to this alert")}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="bg-selected text-link flex size-11 items-center justify-center rounded-full">
            <LockKeyhole aria-hidden="true" className="size-5" />
          </span>
          <p className="text-base font-semibold">
            You can&apos;t open this alert
          </p>
          <p className="text-muted-foreground max-w-sm text-sm">
            It is not shared with you, or it no longer exists. Ask your team
            lead if you need it.
          </p>
        </div>
      </div>
    );

  if (view === "comments") {
    const chat: ChatTarget = {
      key: alertKey(alert.id),
      meta: {
        label: `Alert: ${alert.title}`,
        place: "Alerts",
        // From the dock, on any page, this brings the alert back.
        goToHref: `/inbox?alert=${alert.id}`,
        goToLabel: "Go to alert",
        pageKey: "home",
      },
    };
    return (
      <Conversation
        chat={chat}
        variant="window"
        onBack={() => setView("alert")}
        backLabel="Back to the alert"
        onClose={onClose}
        onGoTo={onClose}
        TitleAs={TitleAs}
      />
    );
  }

  const current = alert;
  const noun = recordNoun(alert.record_type);
  const thread = alert.record_type === "thread" ? alert.record_id : null;
  const box = standing(alert);
  const why = withheld(alert);
  const task = noTask(alert);

  function goTo() {
    onClose();
    if (thread) void openThread(thread);
    else visit(recordHref(current), alertTargets(current));
  }

  return (
    <div
      ref={root}
      className="flex h-full min-h-0 flex-col"
      data-alert-view={alert.id}
    >
      {header(
        alert.title,
        alert.record_open ? (
          <button
            type="button"
            onClick={goTo}
            className="min-h-8 shrink-0 rounded-lg border px-2.5 text-xs font-medium hover:bg-[var(--s3)]"
          >
            Go to {noun}
          </button>
        ) : null,
      )}
      <div
        role="region"
        aria-label="About this alert"
        tabIndex={0}
        className="focus-visible:ring-ring/50 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 text-sm outline-none focus-visible:ring-3 focus-visible:ring-inset"
      >
        {failed ? (
          <p role="status" className="text-status-attention">
            This alert could not be read again just now. It is shown as it was
            at {formatTime(readAt)}.
          </p>
        ) : null}
        <div className="flex flex-col gap-2">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-xs">Severity</span>
            <StatusChip enumName="severity" value={alert.severity} />
            <span className="sr-only">. State: </span>
            <StatusChip enumName="alert_state" value={alert.state} />
            <span className="text-muted-foreground text-xs">
              Since {formatDateTime(alert.first_seen_at)}
              {alert.live ? ` (${formatRelative(alert.first_seen_at)})` : ""}
            </span>
          </p>
          <p className="break-words whitespace-pre-line">
            {ruleText(alert.detail)}
          </p>
        </div>

        <div aria-live="polite" className="empty:hidden">
          {box || message ? (
            <div
              data-alert-message=""
              tabIndex={-1}
              className="bg-surface-2 flex flex-col gap-1 rounded-lg border p-3 break-words outline-none"
            >
              {message ? <p className="font-medium">{message}</p> : null}
              {box ? <p>{box}</p> : null}
            </div>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-status-critical font-medium">
            {error}
          </p>
        ) : null}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <dt className="text-muted-foreground">About</dt>
          <dd className="min-w-0 break-words">
            {alert.record_open
              ? (alert.record_label ?? `The ${noun} that Go to opens`)
              : `The ${noun} it is about is not shared with you`}
          </dd>
          <dt className="text-muted-foreground">With</dt>
          <dd className="min-w-0 break-words">
            {alert.owner}
            {alert.mine ? " (you)" : ""}
            {alert.rule_owner ? `, handed over from ${alert.rule_owner}` : ""}
          </dd>
          <dt className="text-muted-foreground">Told</dt>
          <dd className="min-w-0">
            {alert.told.length === 0 ? (
              "Nobody yet"
            ) : (
              <ul className="flex flex-col gap-0.5">
                {alert.told.map((t) => (
                  <li key={`${t.name}|${t.covers ?? ""}`}>
                    {t.name}
                    {t.covers ? `, for ${t.covers}` : ""}
                    <span className="text-muted-foreground">
                      {t.escalated ? ", as it was escalated" : ""} ·{" "}
                      {formatDateTime(t.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </dd>
          {alert.live ? (
            <>
              <dt className="text-muted-foreground">Told next</dt>
              <dd className="min-w-0 break-words">
                {nextStep(alert) ?? "Nobody else"}
              </dd>
            </>
          ) : null}
          {alert.task ? (
            <>
              <dt className="text-muted-foreground">Task</dt>
              <dd>
                {alert.task.key ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      visit(
                        `/tasks/${encodeURIComponent(current.task?.key ?? "")}`,
                        [],
                      );
                    }}
                    className="text-link font-medium underline underline-offset-4"
                  >
                    {alert.task.key}
                  </button>
                ) : (
                  "Made from this alert, not shared with you"
                )}
              </dd>
            </>
          ) : null}
        </dl>

        {alert.others.length > 0 ? (
          <Section title={`Also open on this ${noun}`}>
            <ul className="flex flex-col gap-1.5">
              {alert.others.map((o) => (
                <li key={o.id} className="flex items-center gap-2">
                  <StatusChip enumName="severity" value={o.severity} />
                  <button
                    type="button"
                    onClick={() => onOpenOther(o.id)}
                    className="text-link min-w-0 text-left break-words underline underline-offset-4"
                  >
                    {ruleText(o.title)}
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        <Section title="What happened">
          <ol className="flex flex-col gap-2">
            {alert.events.map((e) => (
              <li key={e.id} data-alert-event={e.kind}>
                <p>
                  <span className="font-medium">{eventText(e)}</span>
                  <span className="text-muted-foreground text-xs">
                    {" "}
                    · {formatDateTime(e.at)}
                  </span>
                </p>
                {e.note ? (
                  <p className="text-muted-foreground break-words whitespace-pre-line">
                    {e.note}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </Section>
      </div>

      <div className="flex max-h-[65%] flex-col gap-2 overflow-y-auto border-t p-3">
        {form ? (
          <AlertForm
            key={form.kind}
            kind={form.kind}
            alert={alert}
            seen={form.seen}
            onSettled={settle}
            onCancel={() => {
              const kind = form.kind;
              setForm(null);
              focusOn(`[data-alert-action="${kind}"]`);
            }}
          />
        ) : (
          <>
            {why ? (
              <p className="text-muted-foreground text-xs">{why}</p>
            ) : null}
            {alert.may.act && alert.clears_itself ? (
              <p className="text-muted-foreground text-xs">
                It clears itself when the cause is fixed.
              </p>
            ) : null}
            {task ? (
              <p className="text-muted-foreground text-xs">{task}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {actionsOf(alert).map(({ kind, label }, i) => (
                <Button
                  key={kind}
                  variant={i === 0 ? "default" : "outline"}
                  data-alert-action={kind}
                  onClick={() => {
                    setMessage(null);
                    setError(null);
                    setForm({ kind, seen: alert.version });
                  }}
                >
                  {label}
                </Button>
              ))}
              {alert.may.wake ? (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void wake(alert.version)}
                >
                  {alert.state === "snoozed"
                    ? "End the snooze"
                    : "Open it again"}
                </Button>
              ) : null}
              {alert.may.comment ? (
                <CommentButton
                  alertId={alert.id}
                  onClick={() => setView("comments")}
                />
              ) : null}
              {!alert.live && alert.record_open ? (
                <Button variant="outline" onClick={goTo}>
                  Open the {noun}
                  <ArrowRight aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The actions that need a word or a choice first; the one to take first is at the front. */
function actionsOf(alert: AlertDetails): { kind: FormKind; label: string }[] {
  const { may } = alert;
  const all: { kind: FormKind; label: string; allowed: boolean }[] = [
    { kind: "acknowledge", label: "I'm on it", allowed: may.acknowledge },
    { kind: "resolve", label: "Resolve", allowed: may.resolve },
    {
      kind: "note",
      label: "Change the note",
      allowed: may.note && alert.state === "acknowledged",
    },
    {
      kind: "snooze",
      label: alert.state === "snoozed" ? "Change the snooze" : "Snooze",
      allowed: may.snooze,
    },
    { kind: "hand_over", label: "Hand over", allowed: may.hand_over },
    { kind: "make_task", label: "Create task", allowed: may.make_task },
  ];
  return all.filter((action) => action.allowed);
}

function alertKey(id: string): ConversationKey {
  return { recordType: "alert", recordId: id, pageKey: null, anchor: null };
}

/** The alert's own thread (docs/03 §5 "Every alert can be discussed"). */
function CommentButton({
  alertId,
  onClick,
}: {
  alertId: string;
  onClick: () => void;
}) {
  const key = useMemo(() => alertKey(alertId), [alertId]);
  const { counts } = useBadge(key);
  // The name starts with the words on the button (WCAG 2.5.3).
  const words = counts.open ? `Comment (${counts.open})` : "Comment";
  return (
    <Button
      variant="outline"
      onClick={onClick}
      aria-label={
        counts.open || counts.unread
          ? `${words}: ${badgeName(counts, "this alert")}`
          : words
      }
    >
      <MessageSquare aria-hidden="true" />
      {words}
    </Button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2 border-t pt-3">
      <h3 id={id} className="text-xs font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}
