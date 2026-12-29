/**
 * When an open page reads itself again (Q-49). Without React and without
 * Realtime, so that every rule here has a test (engine.test.ts):
 *
 * - a hint is followed by one read, a moment later (not everybody at the same
 *   moment), and never two reads within a few seconds;
 * - a hidden tab reads nothing; after a minute it also stops listening, and
 *   it catches up when somebody looks at it again;
 * - a lost connection is said, and caught up on when it is back. Meanwhile
 *   the page reads itself every 2 minutes;
 * - nothing is read while somebody has something in their hands (busy.ts).
 */

export type LiveState = "starting" | "live" | "lost";

export interface LiveView {
  state: LiveState;
  /** When what is on the page was read, in ms; null before the first look at the clock. */
  readAt: number | null;
  /** Something changed, and waits for the person to finish. */
  waiting: boolean;
}

export interface Hints {
  hint: () => void;
  joined: () => void;
  lost: () => void;
}

export interface LiveParts {
  /** Listens to the page's hints; returns the function that stops it. */
  listen: (on: Hints) => () => void;
  /** Reads the page again; `read()` is called when that is done. */
  refresh: () => void;
  /** Whether there is a connection and a session: without one a read would throw the page away. */
  canRead: () => Promise<boolean>;
  busy: () => boolean;
  hidden: () => boolean;
}

export const LIVE_TIMES = {
  /** The least time between two reads. */
  gap: 5_000,
  /** Everybody waits another part of this after a hint. */
  spread: 1_200,
  /** How often it looks whether the hands are free. */
  look: 2_000,
  /** A hidden tab stops listening after this. */
  hidden: 60_000,
  /** The page reads itself this often without a connection for hints. */
  alone: 120_000,
  /** Without a session or a connection it asks again after this. */
  again: 15_000,
  /** A read that never ends counts as ended. */
  patience: 20_000,
} as const;

export interface LiveEngine {
  view: () => LiveView;
  subscribe: (listener: () => void) => () => void;
  start: () => void;
  stop: () => void;
  /** Something that concerns this page changed (also from the person's own channel). */
  hint: () => void;
  /** What is shown is a copy from before: it is read again once it is sure that there is a connection and a session. */
  catchUp: () => void;
  /** The page was read: by this engine, or because the person went somewhere. `at` for a copy from before. */
  read: (at?: number) => void;
  /** The tab was shown or hidden. */
  seen: () => void;
}

export const NOT_YET: LiveView = {
  state: "starting",
  readAt: null,
  waiting: false,
};

export function createLiveEngine(parts: LiveParts): LiveEngine {
  let view = NOT_YET;
  const listeners = new Set<() => void>();
  let running = false;
  let stopListening: (() => void) | null = null;
  /** A read is owed; it needs the check first when hints may have been missed. */
  let owed: "no" | "yes" | "check" = "no";
  let reading = false;
  let lastStart = -Infinity;
  let next: ReturnType<typeof setTimeout> | null = null;
  let patience: ReturnType<typeof setTimeout> | null = null;
  let leave: ReturnType<typeof setTimeout> | null = null;
  let alone: ReturnType<typeof setInterval> | null = null;

  const set = (change: Partial<LiveView>) => {
    const now = { ...view, ...change };
    if (
      now.state === view.state &&
      now.readAt === view.readAt &&
      now.waiting === view.waiting
    )
      return;
    view = now;
    listeners.forEach((l) => l());
  };

  const clear = () => {
    for (const timer of [next, patience, leave]) if (timer) clearTimeout(timer);
    if (alone) clearInterval(alone);
    next = patience = leave = alone = null;
  };

  const plan = (wait: number) => {
    if (next || !running) return;
    next = setTimeout(() => {
      next = null;
      void go();
    }, wait);
  };

  const owe = (how: "yes" | "check") => {
    if (!running) return;
    if (owed !== "check") owed = how;
    if (parts.hidden() || reading) return;
    plan(
      Math.max(
        Math.random() * LIVE_TIMES.spread,
        lastStart + LIVE_TIMES.gap - Date.now(),
      ),
    );
  };

  async function go() {
    if (!running || owed === "no" || reading || parts.hidden()) return;
    if (parts.busy()) {
      set({ waiting: true });
      plan(LIVE_TIMES.look);
      return;
    }
    if (owed === "check") {
      reading = true;
      const can = await parts.canRead();
      reading = false;
      if (!running) return;
      if (!can) {
        plan(LIVE_TIMES.again);
        return;
      }
      // Somebody may have started to type meanwhile.
      if (parts.hidden() || parts.busy()) {
        plan(LIVE_TIMES.look);
        return;
      }
    }
    owed = "no";
    reading = true;
    lastStart = Date.now();
    patience = setTimeout(done, LIVE_TIMES.patience);
    set({ waiting: false });
    parts.refresh();
  }

  function done() {
    reading = false;
    if (patience) clearTimeout(patience);
    patience = null;
    if (owed !== "no") owe(owed);
  }

  const lost = () => {
    set({ state: "lost" });
    alone ??= setInterval(() => owe("check"), LIVE_TIMES.alone);
  };

  const listen = () => {
    if (stopListening) return;
    let before = false;
    stopListening = parts.listen({
      hint: () => owe("yes"),
      joined: () => {
        // The first time the page was read a moment ago; later, hints may have been missed.
        const missed = before || view.state === "lost";
        before = true;
        if (alone) clearInterval(alone);
        alone = null;
        set({ state: "live" });
        if (missed) owe("check");
      },
      lost,
    });
  };

  return {
    view: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: () => {
      if (running) return;
      running = true;
      view = NOT_YET;
      owed = "no";
      reading = false;
      lastStart = -Infinity;
      if (!parts.hidden()) listen();
    },
    stop: () => {
      running = false;
      clear();
      stopListening?.();
      stopListening = null;
    },
    hint: () => owe("yes"),
    catchUp: () => owe("check"),
    read: (at = Date.now()) => {
      if (!running) return;
      lastStart = Math.max(lastStart, Date.now() - LIVE_TIMES.gap / 2);
      if (!reading) {
        owed = "no";
        if (next) clearTimeout(next);
        next = null;
      }
      done();
      set({ readAt: at, waiting: false });
    },
    seen: () => {
      if (!running) return;
      if (parts.hidden()) {
        leave ??= setTimeout(() => {
          leave = null;
          stopListening?.();
          stopListening = null;
          if (alone) clearInterval(alone);
          alone = null;
        }, LIVE_TIMES.hidden);
        return;
      }
      if (leave) clearTimeout(leave);
      leave = null;
      if (!stopListening) {
        listen();
        owe("check");
      } else if (owed !== "no") owe(owed);
    },
  };
}
