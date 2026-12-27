"use client";

import { MonitorSmartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ErrorState } from "@/components/data/ErrorState";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import {
  type DeviceRow,
  loadDevices,
  loadPreferences,
  loadQuietHours,
  savePreference,
  saveQuietHours,
} from "./data";
import { NOTIFICATION_KINDS } from "./kinds";
import {
  channelsFor,
  DEFAULT_QUIET,
  deviceName,
  minutesOf,
  type PreferenceRow,
} from "./model";
import {
  currentSubscription,
  isPushFailure,
  PUSH_FAILURE_TEXT,
  pushState,
  type PushState,
  turnOffPush,
  turnOnPush,
} from "./push";

type Channel = "push" | "email" | "whatsapp";
const CHANNELS: { id: Channel; label: string }[] = [
  { id: "push", label: "Push" },
  { id: "email", label: "Email" },
  { id: "whatsapp", label: "WhatsApp" },
];

function hhmm(value: string | null | undefined, fallback: string): string {
  return value && minutesOf(value) !== null ? value.slice(0, 5) : fallback;
}

const PUSH_TEXT: Record<PushState, string> = {
  unsupported: "This browser cannot show notifications from Kiganto OS.",
  not_set_up:
    "Push is not set up for Kiganto OS yet. You still get everything in the app and by email.",
  denied: "Notifications are blocked for this site in your browser settings.",
  off: "This device does not get push notifications.",
  on: "This device gets push notifications.",
};

const TURN_ON_TEXT: Partial<Record<PushState, string>> = {
  denied: PUSH_TEXT.denied,
  unsupported: PUSH_TEXT.unsupported,
  not_set_up: PUSH_TEXT.not_set_up,
};

/**
 * Settings (docs/03 §6, docs/08 Web Push): which notifications reach the
 * person by push, email and WhatsApp; quiet hours and the digest time; and the
 * devices that get push. Every row is the person's own (owner-only RLS). In
 * the app is always on: the bell and the Inbox show everything.
 */
export function SettingsForm({ personId }: { personId: string }) {
  const [prefs, setPrefs] = useState<Map<string, PreferenceRow> | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [quietStart, setQuietStart] = useState<string>(DEFAULT_QUIET.start);
  const [quietEnd, setQuietEnd] = useState<string>(DEFAULT_QUIET.end);
  const [digest, setDigest] = useState("09:00");
  const [quietStatus, setQuietStatus] = useState<string | null>(null);
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [devicesFailed, setDevicesFailed] = useState(false);
  const [thisEndpoint, setThisEndpoint] = useState<string | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, q] = await Promise.all([
        loadPreferences(personId),
        loadQuietHours(personId),
      ]);
      setPrefs(p);
      // TODO(Q-40): quiet hours default to 21:00-08:00 IST until the answer lands.
      setQuietStart(hhmm(q.quietStart, DEFAULT_QUIET.start));
      setQuietEnd(hhmm(q.quietEnd, DEFAULT_QUIET.end));
      setDigest(hhmm(q.digestTime, "09:00"));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [personId]);

  const loadDeviceList = useCallback(async () => {
    try {
      const [list, sub] = await Promise.all([
        loadDevices(),
        currentSubscription(),
      ]);
      // "On" only when the server holds an active row for this browser (QA D1).
      const state = await pushState(list);
      setDevices(list);
      setThisEndpoint(sub?.endpoint ?? null);
      setPush(state);
      setDevicesFailed(false);
    } catch {
      setDevicesFailed(true);
    }
  }, []);

  useEffect(() => {
    // Loading from the database is the external system here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadDeviceList();
  }, [load, loadDeviceList]);

  async function toggle(kind: string, channel: Channel, on: boolean) {
    if (!prefs) return;
    const current = channelsFor(kind, prefs.get(kind) ?? null);
    const row: PreferenceRow = {
      kind,
      push: current.push.locked
        ? (prefs.get(kind)?.push ?? null)
        : current.push.on,
      email: current.email.locked
        ? (prefs.get(kind)?.email ?? null)
        : current.email.on,
      whatsapp: current.whatsapp.locked
        ? (prefs.get(kind)?.whatsapp ?? null)
        : current.whatsapp.on,
      [channel]: on,
    };
    const next = new Map(prefs);
    next.set(kind, row);
    setPrefs(next);
    setStatus(null);
    try {
      await savePreference(personId, row);
      setStatus("Saved.");
    } catch {
      setPrefs(prefs);
      setStatus("That setting was not saved. Try again.");
    }
  }

  if (failed && !prefs) {
    return (
      <ErrorState
        title="Your settings could not be loaded"
        description="Nothing was changed. Try again in a moment."
        retry={() => void load()}
      />
    );
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="settings-notifications" className="space-y-3">
        <div>
          <h2 id="settings-notifications" className="text-base font-semibold">
            Notifications
          </h2>
          <p className="text-muted-foreground text-sm">
            Everything always shows in the app, in the bell and the Inbox.
            Choose what else reaches you. Critical items (escalations) always
            come through.
          </p>
        </div>
        <p
          role="status"
          aria-live="polite"
          className="text-muted-foreground min-h-5 text-sm"
        >
          {status}
        </p>
        {!prefs ? (
          <p className="text-muted-foreground text-sm" role="status">
            Loading your settings…
          </p>
        ) : (
          <ScrollRegion
            label="How each kind of notification reaches you"
            className="rounded-xl border"
          >
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">
                How each kind of notification reaches you
              </caption>
              <thead className="bg-muted/50 text-left text-xs">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Notification
                  </th>
                  <th scope="col" className="px-3 py-2 text-center font-medium">
                    In the app
                  </th>
                  {CHANNELS.map((c) => (
                    <th
                      key={c.id}
                      scope="col"
                      className="px-3 py-2 text-center font-medium"
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {NOTIFICATION_KINDS.map((k) => {
                  const state = channelsFor(k.kind, prefs.get(k.kind) ?? null);
                  return (
                    <tr key={k.kind} data-kind={k.kind} className="border-t">
                      <th
                        scope="row"
                        className="px-3 py-2 text-left font-normal"
                      >
                        <span className="block font-medium">{k.label}</span>
                        <span className="text-muted-foreground block text-xs">
                          {k.text}
                        </span>
                      </th>
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked
                          disabled
                          aria-label={`${k.label}: in the app, always on`}
                          className="size-4"
                        />
                      </td>
                      {CHANNELS.map((c) => {
                        const ch = state[c.id];
                        return (
                          <td key={c.id} className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={ch.on}
                              disabled={ch.locked}
                              onChange={(e) =>
                                void toggle(k.kind, c.id, e.target.checked)
                              }
                              aria-label={`${k.label}: ${c.label}${ch.why ? ` (${ch.why})` : ""}`}
                              title={ch.why ?? undefined}
                              className="size-4"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>

      <section aria-labelledby="settings-quiet" className="space-y-3">
        <div>
          <h2 id="settings-quiet" className="text-base font-semibold">
            Quiet hours
          </h2>
          <p className="text-muted-foreground text-sm">
            No push, WhatsApp or pop-ups in these hours (IST). Email waits for
            the morning digest. Critical items still come through. The same
            start and end means no quiet hours.
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setQuietStatus(null);
            if (
              [quietStart, quietEnd, digest].some((t) => minutesOf(t) === null)
            ) {
              setQuietStatus("Enter each time as hours and minutes.");
              return;
            }
            try {
              await saveQuietHours(personId, {
                quietStart,
                quietEnd,
                digestTime: digest,
              });
              setQuietStatus("Quiet hours saved.");
            } catch {
              setQuietStatus("Your quiet hours were not saved. Try again.");
            }
          }}
        >
          <label className="space-y-1 text-sm">
            <span className="block font-medium">From</span>
            <input
              type="time"
              name="quiet_start"
              value={quietStart}
              onChange={(e) => setQuietStart(e.target.value)}
              className="border-input bg-background h-9 rounded-lg border px-2"
              required
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium">To</span>
            <input
              type="time"
              name="quiet_end"
              value={quietEnd}
              onChange={(e) => setQuietEnd(e.target.value)}
              className="border-input bg-background h-9 rounded-lg border px-2"
              required
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium">Morning digest at</span>
            <input
              type="time"
              name="digest_time"
              value={digest}
              onChange={(e) => setDigest(e.target.value)}
              className="border-input bg-background h-9 rounded-lg border px-2"
              required
            />
          </label>
          <Button type="submit">Save quiet hours</Button>
          <p
            role="status"
            aria-live="polite"
            className="text-muted-foreground min-h-5 w-full text-sm"
          >
            {quietStatus}
          </p>
        </form>
      </section>

      <section aria-labelledby="settings-devices" className="space-y-3">
        <div>
          <h2 id="settings-devices" className="text-base font-semibold">
            Devices
          </h2>
          <p
            className="text-muted-foreground text-sm"
            data-push-state={push ?? ""}
          >
            {push ? PUSH_TEXT[push] : "Checking this device…"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {push === "off" ? (
            <Button
              disabled={pushBusy}
              onClick={async () => {
                setPushBusy(true);
                setPushMessage(null);
                const result = await turnOnPush(personId);
                setPushBusy(false);
                // A failed store leaves nothing behind: the state stays "off" and this button stays.
                if (isPushFailure(result))
                  setPushMessage(PUSH_FAILURE_TEXT[result]);
                else if (result !== "on" && TURN_ON_TEXT[result])
                  setPushMessage(TURN_ON_TEXT[result] ?? null);
                await loadDeviceList();
              }}
            >
              Turn on push on this device
            </Button>
          ) : null}
          {push === "on" ? (
            <Button
              variant="outline"
              disabled={pushBusy}
              onClick={async () => {
                setPushBusy(true);
                setPushMessage(null);
                const ok = await turnOffPush();
                setPushBusy(false);
                if (!ok)
                  setPushMessage(
                    "Push is off on this device, but the device list could not be updated. It updates by itself later.",
                  );
                await loadDeviceList();
              }}
            >
              Turn off push on this device
            </Button>
          ) : null}
          <p role="status" aria-live="polite" className="text-sm">
            {pushMessage}
          </p>
        </div>
        {devicesFailed ? (
          <ErrorState
            title="Your devices could not be loaded"
            description="Try again in a moment."
            retry={() => void loadDeviceList()}
          />
        ) : !devices ? null : devices.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No device gets push notifications yet.
          </p>
        ) : (
          <ul
            aria-label="Devices with push"
            className="divide-y rounded-xl border"
          >
            {devices.map((d) => (
              <li
                key={d.id}
                data-device=""
                className="flex items-center gap-3 px-3 py-2 text-sm"
              >
                <MonitorSmartphone
                  aria-hidden="true"
                  className="text-muted-foreground size-4"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {deviceName(d.user_agent)}
                    {thisEndpoint === d.endpoint ? " (this device)" : ""}
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    Added {formatDate(d.created_at)}
                    {d.expired_at
                      ? ` · stopped ${formatDate(d.expired_at)}`
                      : ""}
                  </span>
                </span>
                <span
                  data-device-state={d.expired_at ? "expired" : "active"}
                  className={
                    d.expired_at
                      ? "text-muted-foreground rounded-full border px-2 text-xs"
                      : "rounded-full border border-current px-2 text-xs text-emerald-700 dark:text-emerald-400"
                  }
                >
                  {d.expired_at ? "Expired" : "Active"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
