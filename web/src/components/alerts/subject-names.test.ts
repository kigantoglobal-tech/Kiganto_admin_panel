import { beforeEach, expect, it, vi } from "vitest";
import { loadActive } from "@/components/notifications/data";
import { loadAlert, loadMyAlertRows } from "./data";
import { wholeTitle } from "./subject-names";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown>,
  asked: [] as string[],
  rpc: null as unknown,
}));
vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    rpc: async () => ({ data: db.rpc, error: null }),
    from: (table: string) => {
      db.asked.push(table);
      const query: object = new Proxy(
        {},
        {
          get: (_, name) =>
            name === "then"
              ? (done: (answer: unknown) => void) =>
                  done({ data: db.tables[table] ?? null, error: null })
              : () => query,
        },
      );
      return query;
    },
  }),
}));

beforeEach(() => {
  db.asked = [];
  db.tables = {
    alerts: [
      {
        id: "a1",
        record_type: "task",
        record_id: "t1",
        brand: { name: "Demo Foods" },
      },
    ],
    tasks: [{ id: "t1", title: "Write the brief" }],
    notifications: [
      {
        id: "n1",
        alert_id: "a1",
        title: "Task overdue: KG-927",
        body: "Assigned to Kabir N., due 27 Dec 18:30.",
      },
      { id: "n2", alert_id: null, title: "Meera R. replied", body: "At 18:30" },
    ],
  };
});
const NAMED = "Demo Foods: Task overdue: KG-927 · Write the brief";

it("names nothing twice", () => {
  expect(
    wholeTitle("Brand turned red: Demo Foods", { about: "Demo Foods" }),
  ).toBe("Brand turned red: Demo Foods");
  expect(wholeTitle("Alert", null)).toBe("Alert");
});

it("the bell names brand and task, and asks for each alert once", async () => {
  const known = new Map();
  const [alert, reply] = await loadActive(100, known);
  expect(alert.title).toBe(NAMED);
  expect(alert.body).toBe("Assigned to Kabir N., due 27 Dec 6:30 pm.");
  // What a person wrote stays as it is.
  expect(reply).toMatchObject({ title: "Meera R. replied", body: "At 18:30" });
  db.asked = [];
  expect((await loadActive(100, known))[0].title).toBe(NAMED);
  expect(db.asked).toEqual(["notifications"]);
});

it("so do the alert window and my alerts", async () => {
  db.rpc = { id: "a1", title: "Task overdue: KG-927" };
  expect((await loadAlert("a1"))?.title).toBe(NAMED);
  db.rpc = [{ id: "a1", title: "Task overdue: KG-927" }];
  expect((await loadMyAlertRows())[0].title).toBe(NAMED);
  db.rpc = null;
  expect(await loadAlert("a1")).toBeNull();
});

it("an alert whose names cannot be read keeps its own title", async () => {
  db.tables.alerts = null;
  expect((await loadActive())[0].title).toBe("Task overdue: KG-927");
});
