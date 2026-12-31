import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveEngine, type Hints, LIVE_TIMES } from "./engine";

let on: Hints;
let hidden = false;
let busy = false;
let can = true;
const listening = vi.fn();
const stopped = vi.fn();
const refresh = vi.fn();

function start() {
  const engine = createLiveEngine({
    listen: (hints) => {
      on = hints;
      listening();
      return stopped;
    },
    refresh,
    canRead: async () => can,
    busy: () => busy,
    hidden: () => hidden,
  });
  engine.start();
  engine.read();
  on?.joined();
  // Past the rest after the first read.
  vi.advanceTimersByTime(LIVE_TIMES.gap);
  return engine;
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
  hidden = busy = false;
  can = true;
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe("an open page", () => {
  it("reads itself once, a moment after a hint", async () => {
    const engine = start();
    expect(engine.view().state).toBe("live");
    on.hint();
    on.hint();
    expect(refresh).not.toHaveBeenCalled();
    await wait(LIVE_TIMES.spread);
    expect(refresh).toHaveBeenCalledTimes(1);
    engine.read();
    expect(engine.view().readAt).toBe(Date.now());
    await wait(60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("reads a copy from before only with a connection and a session", async () => {
    const engine = start();
    can = false;
    engine.read(Date.now() - 60_000);
    engine.catchUp();
    await wait(LIVE_TIMES.again * 2);
    expect(refresh).not.toHaveBeenCalled();
    expect(engine.view().readAt).toBeLessThan(Date.now() - 60_000);
    can = true;
    await wait(LIVE_TIMES.again + LIVE_TIMES.spread);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not read twice within a few seconds, and forgets no hint", async () => {
    const engine = start();
    on.hint();
    await wait(LIVE_TIMES.spread);
    // One that comes while the page is being read.
    on.hint();
    engine.read();
    await wait(LIVE_TIMES.gap - LIVE_TIMES.spread - 1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await wait(LIVE_TIMES.gap);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("waits while somebody is typing, says so, and reads when they are done", async () => {
    const engine = start();
    busy = true;
    on.hint();
    await wait(60_000);
    expect(refresh).not.toHaveBeenCalled();
    expect(engine.view().waiting).toBe(true);
    busy = false;
    await wait(LIVE_TIMES.look);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(engine.view().waiting).toBe(false);
  });

  it("goes on when a read never ends", async () => {
    start();
    on.hint();
    await wait(LIVE_TIMES.spread);
    on.hint();
    await wait(LIVE_TIMES.patience + LIVE_TIMES.gap);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does nothing once it is stopped", async () => {
    const engine = start();
    on.hint();
    engine.stop();
    await wait(60_000);
    expect(refresh).not.toHaveBeenCalled();
    expect(stopped).toHaveBeenCalledTimes(1);
  });
});

describe("a hidden tab", () => {
  it("reads nothing, and catches up when somebody looks", async () => {
    const engine = start();
    hidden = true;
    engine.seen();
    on.hint();
    await wait(30_000);
    expect(refresh).not.toHaveBeenCalled();
    hidden = false;
    engine.seen();
    await wait(LIVE_TIMES.spread);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(stopped).not.toHaveBeenCalled();
  });

  it("stops listening after a minute, and listens and reads again on return", async () => {
    const engine = start();
    hidden = true;
    engine.seen();
    await wait(LIVE_TIMES.hidden);
    expect(stopped).toHaveBeenCalledTimes(1);
    hidden = false;
    engine.seen();
    expect(listening).toHaveBeenCalledTimes(2);
    await wait(LIVE_TIMES.spread);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("a lost connection", () => {
  it("is said, read around, and caught up on", async () => {
    const engine = start();
    on.lost();
    expect(engine.view().state).toBe("lost");
    await wait(LIVE_TIMES.alone + LIVE_TIMES.spread);
    expect(refresh).toHaveBeenCalledTimes(1);
    engine.read();
    on.joined();
    expect(engine.view().state).toBe("live");
    await wait(LIVE_TIMES.gap);
    expect(refresh).toHaveBeenCalledTimes(2);
    engine.read();
    await wait(LIVE_TIMES.alone * 2);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("never reads without a session: that would take the page away", async () => {
    start();
    on.lost();
    can = false;
    on.joined();
    await wait(60_000);
    expect(refresh).not.toHaveBeenCalled();
    can = true;
    await wait(LIVE_TIMES.again);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
