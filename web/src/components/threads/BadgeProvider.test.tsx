import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BadgeProvider, useBadge } from "./BadgeProvider";
import { type ConversationKey, keyId } from "./model";

const fetchBadges = vi.fn();
vi.mock("./data", () => ({
  fetchBadges: (keys: ConversationKey[]) => fetchBadges(keys),
}));

function Row({ id }: { id: string }) {
  const { counts, loaded } = useBadge({
    recordType: "brand",
    recordId: id,
    pageKey: null,
    anchor: null,
  });
  return <p data-testid={id}>{loaded ? counts.open : "…"}</p>;
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchBadges.mockReset();
  fetchBadges.mockImplementation(async (keys: ConversationKey[]) => {
    return new Map(
      keys.map((k, i) => [
        keyId(k),
        { open: i + 1, unread: 0, overdue: false, escalation: false },
      ]),
    );
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("BadgeProvider (N14)", () => {
  it("asks once for every badge on the page", async () => {
    const ids = Array.from({ length: 50 }, (_, i) => `b${i}`);
    render(
      <BadgeProvider>
        {ids.map((id) => (
          <Row key={id} id={id} />
        ))}
      </BadgeProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(fetchBadges).toHaveBeenCalledTimes(1);
    expect(fetchBadges.mock.calls[0][0]).toHaveLength(50);
    expect(screen.getByTestId("b0")).toHaveTextContent("1");
    expect(screen.getByTestId("b49")).toHaveTextContent("50");
  });

  it("asks the same key once however many badges show it, and keeps counts when a refresh fails", async () => {
    render(
      <BadgeProvider>
        <Row id="same" />
        <Row id="same" />
      </BadgeProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(fetchBadges.mock.calls[0][0]).toHaveLength(1);
    fetchBadges.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_100);
    });
    expect(fetchBadges).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("1")).toHaveLength(2);
  });
});
