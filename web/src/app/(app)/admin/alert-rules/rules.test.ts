// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  type AlertRule,
  changeText,
  draftLadder,
  overviewSchema,
  paramLabel,
  PARAMS,
  previewSentence,
  readDraft,
  resolveLadder,
  RULES,
  ruleValues,
  ruleWords,
  savedText,
  type Step,
  stepTime,
  TARGETS,
  toRuleDraft,
  toStepDrafts,
  valuesText,
} from "./_lib/rules";
import { saveRule } from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));
type Answer = { data: unknown[] | null; error: { code: string } | null };
let answers: Answer[];
const calls: unknown[][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const chain: Record<string, unknown> = {
        then: (done: (answer: Answer) => unknown) =>
          Promise.resolve(answers.shift() as Answer).then(done),
      };
      for (const name of ["update", "select", "eq", "filter"])
        chain[name] = (...args: unknown[]) => (
          calls.push([name, ...args]),
          chain
        );
      return chain;
    },
  }),
}));

const ROOT = resolve(__dirname, "../../../../../..");
/** Read once, before the tests: all of them take a while on a busy machine. */
const sql = readdirSync(join(ROOT, "supabase/migrations"))
  .sort()
  .map((file) => readFileSync(join(ROOT, "supabase/migrations", file), "utf8"));
const RULE: AlertRule = {
  code: "task_overdue",
  name: "Task overdue",
  enabled: true,
  severity: "medium",
  params: { tl_after_days: 3, top_after_days: 7 },
  param_defaults: { tl_after_days: 3, top_after_days: 7 },
  escalation: null,
  escalation_in_force: [
    { level: 1, to: ["team_lead"], after_hours: 72 },
    { level: 3, to: ["business_head", "founder"], after_hours: 168 },
  ],
  standard_ladder: [
    {
      level: 1,
      to: ["team_lead"],
      after_hours: { param: "tl_after_days", times: 24 },
    },
    {
      level: 3,
      to: ["business_head", "founder"],
      after_hours: { param: "top_after_days", times: 24 },
    },
  ],
  manual_resolve: false,
  schedule: "Every 15 min",
  runs: true,
  run_bucket: "15m",
  can_edit: true,
  editable_columns: [
    "enabled",
    "severity",
    "params",
    "escalation",
    "manual_resolve",
  ],
  first_also: [],
  limits: {
    tl_after_days: { min: 1, max: 365, unit: "days" },
    top_after_days: { min: 1, max: 365, unit: "days" },
  },
  open_count: 2,
  changed_at: null,
  changed_by: null,
};

describe("the words", () => {
  const spec = JSON.parse(
    readFileSync(join(ROOT, "spec/alert_rules.json"), "utf8"),
  ) as { code: string; params: Record<string, unknown> }[];

  // Not every rule of the spec: one that does not run yet shows by its name.
  it("a rule with words has them for all its thresholds", () => {
    const known = spec.filter((rule) => rule.code in RULES);
    expect(known.length).toBeGreaterThanOrEqual(45);
    expect(
      known
        .flatMap((rule) =>
          Object.keys(rule.params).map((key) => `${rule.code}.${key}`),
        )
        .filter((name) => !(name in PARAMS)),
    ).toEqual([]);
  });

  it("a rule without words shows by its name", () => {
    const later = { code: "later_rule", name: "Later rule", first_also: [] };
    expect(ruleWords(later)).toMatchObject({
      area: "Other",
      watches: "Later rule",
    });
    expect(previewSentence(later, [])).toBe(
      "The owner of the record is told at once, and nobody else later.",
    );
    expect(paramLabel("later_rule", "working_days")).toBe("Working days");
  });

  it("the people a step may name are the ones the database knows", () => {
    const lists = sql.flatMap((text) => [
      ...text.matchAll(
        /function alerts\.targets_known\(\)[\s\S]*?select '\{([a-z_,]+)\}'/g,
      ),
    ]);
    expect(Object.keys(TARGETS).sort()).toEqual(
      lists.at(-1)![1].split(",").sort(),
    );
  });
});

/**
 * What the engine does, from the migrations: the last text of each registry
 * and rule function, and the triggers on alerts that tell someone.
 */
describe("the running rules (review M-3)", () => {
  const functions = new Map<string, string>();
  for (const text of sql)
    for (const [, name, body] of text.matchAll(
      /create (?:or replace )?function alerts\.(\w+)\([\s\S]*?\$\$([\s\S]*?)\$\$/g,
    ))
      functions.set(name, body);
  const running = [...functions]
    .filter(([name]) => name.startsWith("registry_"))
    .flatMap(([, body]) =>
      [...body.matchAll(/\('([a-z_]+)', '(?:15m|hourly|daily)'/g)].map(
        ([, code]) => code,
      ),
    );
  /** Rules that name more than one person for the same thing, or have a trigger that does. */
  const tellsMore = running.filter(
    (code) =>
      /union all/i.test(functions.get(`rule_${code}`) ?? "") ||
      sql.some((text) =>
        [
          ...text.matchAll(
            /on public\.alerts\s+for each row when \(new\.rule_code in \(([^)]*)\)/g,
          ),
        ].some(([, codes]) => codes.includes(`'${code}'`)),
      ),
  );
  /** They tell more people at once, and `owner` names all of them. */
  const ALL_AT_ONCE = ["ad_account_disconnected"];
  /** Two causes, one person: a sheet that cannot be read, and a tab that stopped (P5 sheets). */
  const TWO_CAUSES = ["work_sheet_sync_failed"];

  it("reads them", () => {
    expect(running.length).toBeGreaterThanOrEqual(42);
    expect(new Set(running).size).toBe(running.length);
    expect(running.filter((code) => !functions.has(`rule_${code}`))).toEqual(
      [],
    );
  });

  it.each(running)("%s has words of its own", (code) => {
    expect(RULES).toHaveProperty(code);
  });

  it("each one that tells more people than its owner and its steps says so", () => {
    expect(tellsMore.length).toBeGreaterThanOrEqual(6);
    expect(
      tellsMore.filter(
        (code) =>
          !RULES[code].also &&
          !ALL_AT_ONCE.includes(code) &&
          !TWO_CAUSES.includes(code),
      ),
    ).toEqual([]);
    expect(
      Object.keys(RULES).filter(
        (code) => RULES[code].also && !tellsMore.includes(code),
      ),
    ).toEqual([]);
  });

  const say = (code: string, ladder: Step[] = []) =>
    previewSentence({ code, name: code, first_also: [] }, ladder);
  const HEAD: Step = {
    level: 1,
    to: ["sales_head"],
    after_working_days: 1,
    owner_role: "account_manager",
  };

  it("names the people the rule itself tells", () => {
    expect(say("ad_spend_cap")).toBe(
      "The person who runs the ads is told at once, the Digital Marketing Head as soon as the high alert starts.",
    );
    expect(say("roas_below_floor")).toContain(
      "the Digital Marketing Head on the second bad day in a row.",
    );
    expect(say("integration_stale")).toBe(
      "The Portal Admin is told at once, the Digital Marketing Head after 1 working day, for ads data.",
    );
    expect(say("meeting_conflict")).toBe(
      "The person and both organisers are told at once, the Head of Sales after 1 working day, for a client call.",
    );
    expect(say("onboarding_incomplete", [HEAD])).toBe(
      "The Account Manager is told at once, the Head of Sales after 1 working day (only when the owner is the Account Manager), the Team Leads who deliver it after 1 working day.",
    );
    // Without a step there is no time for the Team Leads either.
    expect(say("onboarding_incomplete")).toContain("and nobody else later");
  });

  it("the same step for two kinds of owner is said once", () => {
    const step = (level: number, owner_role: string): Step => ({
      level,
      to: ["digital_marketing_head"],
      after_working_days: 1,
      owner_role,
    });
    expect(
      say("ad_account_disconnected", [
        step(1, "employee"),
        step(2, "team_lead"),
      ]),
    ).toBe(
      "The person who runs the ads, and the Portal Admin are told at once, the Digital Marketing Head after 1 working day (only when the owner is an employee or the Team Lead).",
    );
  });
});

describe("the sentence", () => {
  it("says who is told, and when", () => {
    expect(previewSentence(RULE, RULE.escalation_in_force)).toBe(
      "The person the task is assigned to is told at once, the Team Lead after 3 days, the Business Head and the Founder after 7 days.",
    );
    expect(
      previewSentence({ ...RULE, first_also: ["team_lead"] }, [
        { level: 1, to: ["operations_head"], after_working_days: 1 },
      ]),
    ).toBe(
      "The person the task is assigned to and the Team Lead are told at once, the Operations Head after 1 working day.",
    );
    expect(previewSentence(RULE, [])).toContain("and nobody else later");
  });

  it("follows a threshold that is being typed", () => {
    const ladder = resolveLadder(RULE.standard_ladder, {
      tl_after_days: "5",
      top_after_days: "",
    });
    expect(stepTime(ladder[0])).toBe("after 5 days");
    expect(stepTime(ladder[1])).toBe("at a time that is not set");
  });

  it("writes every kind of time", () => {
    const at = (part: object) => stepTime({ level: 1, to: ["hr"], ...part });
    expect(at({ after_hours: 4 })).toBe("after 4 hours");
    expect(at({ after_working_days: 0.5 })).toBe("after half a working day");
    expect(at({ next_working_day_at: "09:30" })).toBe(
      "on the next working day at 9:30 am",
    );
  });
});

describe("readDraft", () => {
  const draft = toRuleDraft(ruleValues(RULE));
  const problem = (change: object) =>
    readDraft(RULE, { ...draft, ...change }) as { problem: string };

  it("gives back what is stored", () => {
    expect(readDraft(RULE, draft)).toEqual({ values: ruleValues(RULE) });
    const own = { ...ruleValues(RULE), escalation: RULE.escalation_in_force };
    expect(readDraft(RULE, toRuleDraft(own))).toEqual({ values: own });
  });

  it.each(["", "0", "2.5", "366", "x"])("refuses %j days", (value) => {
    expect(
      problem({ params: { ...draft.params, top_after_days: value } }).problem,
    ).toContain("enter a whole number, 1 to 365 days");
  });

  it("keeps the first time below the second", () => {
    expect(
      problem({ params: { tl_after_days: "7", top_after_days: "7" } }).problem,
    ).toContain("must be a smaller number");
  });

  it("checks the steps", () => {
    const steps = toStepDrafts(RULE.escalation_in_force);
    const with0 = (part: object) =>
      problem({ steps: [{ ...steps[0], ...part }, ...steps.slice(1)] }).problem;
    expect(with0({ to: [] })).toContain("Step 1: choose who is told");
    expect(with0({ when: "-1" })).toContain("a number above 0");
    expect(with0({ when: "9000" })).toContain("up to 8,760 hours");
    expect(with0({ timing: "next_working_day_at", when: "" })).toContain(
      "enter a time",
    );
    expect(with0({ when: "168" })).toBe("Step 3 must come later than step 1.");
    // An unfinished step is left out of the sentence.
    expect(
      draftLadder([{ ...steps[0], to: [] }, ...steps.slice(1)]),
    ).toHaveLength(1);
  });

  it("keeps the condition of a step", () => {
    const steps = toStepDrafts([
      {
        level: 1,
        to: ["founder"],
        after_hours: 1,
        owner_role: "business_head",
      },
    ]);
    expect(draftLadder(steps)[0].owner_role).toBe("business_head");
  });
});

it("a change in words", () => {
  expect(
    changeText(
      "task_blocked",
      {
        enabled: true,
        severity: "high",
        params: { days: 3 },
        escalation: null,
      },
      {
        enabled: false,
        severity: "medium",
        params: { days: 2 },
        escalation: [{ level: 1, to: ["manager"], after_hours: 24 }],
      },
    ),
  ).toEqual([
    "Switched off",
    "Severity: High → Medium",
    "Days blocked before the alert: 3 → 2",
    "Escalation: the standard escalation → the owner's manager after 1 day",
  ]);
});

describe("saveRule", () => {
  const seen = ruleValues(RULE);
  const save = (change: object, more: object = {}) =>
    saveRule({
      code: RULE.code,
      values: { ...seen, ...change },
      seen,
      confirmed: false,
      ...more,
    });
  beforeEach(() => {
    calls.length = 0;
    requireMe.mockReset().mockResolvedValue(meFor("business_head"));
    answers = [{ data: [seen], error: null }];
  });

  it("writes only what changed, while it still is what was seen", async () => {
    await expect(
      save({ params: { top_after_days: 8, tl_after_days: 3 } }),
    ).resolves.toMatchObject({ saved: true });
    expect(calls.slice(0, 3)).toEqual([
      ["update", { params: { top_after_days: 8, tl_after_days: 3 } }],
      ["eq", "code", "task_overdue"],
      ["filter", "params", "eq", '{"tl_after_days":3,"top_after_days":7}'],
    ]);
  });

  // Review M-4: the same steps in Postgres's order are the same steps.
  it("hands back what the page will show, whatever the order of the parts", async () => {
    const steps = [{ to: ["hr"], level: 1, after_hours: 4 }];
    answers = [
      {
        data: [
          {
            params: seen.params,
            severity: "low",
            enabled: true,
            manual_resolve: false,
            escalation: steps,
          },
        ],
        error: null,
      },
    ];
    const state = await save({ severity: "low" });
    const page = overviewSchema.parse({
      ...RULE,
      severity: "low",
      escalation: steps,
    });
    expect(state.stored?.value).toBe(
      valuesText(ruleValues({ ...RULE, ...page })),
    );
    expect(savedText({ enabled: "yes" })).toBeNull();
  });

  it("an empty escalation is compared as empty", async () => {
    await save({ escalation: RULE.escalation_in_force });
    expect(calls[2]).toEqual(["filter", "escalation", "is", "null"]);
  });

  it("the order of the parts is no change", async () => {
    const state = await save({
      params: { top_after_days: 7, tl_after_days: 3 },
    });
    expect(state.error).toContain("Nothing was changed");
    expect(calls).toEqual([]);
  });

  it("asks once more before a high rule goes off, not for a medium one", async () => {
    const high = { ...seen, severity: "high" as const };
    const off = { values: { ...high, enabled: false }, seen: high };
    await expect(save({}, off)).resolves.toEqual({ confirm: true });
    expect(calls).toEqual([]);
    await expect(save({}, { ...off, confirmed: true })).resolves.toMatchObject({
      saved: true,
    });
    answers = [{ data: [seen], error: null }];
    await expect(save({ enabled: false })).resolves.toMatchObject({
      saved: true,
    });
    // Nor by calling it medium in the same save.
    await expect(
      save({}, { ...off, values: { ...off.values, severity: "medium" } }),
    ).resolves.toEqual({ confirm: true });
  });

  it("tells a newer rule from one that is not theirs", async () => {
    answers = [
      { data: [], error: null },
      { data: [], error: null },
    ];
    await expect(save({ enabled: false })).resolves.toMatchObject({
      stale: true,
    });
    answers = [
      { data: [], error: null },
      { data: [{ code: RULE.code }], error: null },
    ];
    expect((await save({ enabled: false })).error).toContain("may not");
    answers = [{ data: null, error: { code: "42501" } }];
    expect((await save({ severity: "low" })).error).toContain("may not");
  });

  it("a Team Lead is refused without a write", async () => {
    requireMe.mockResolvedValue(meFor("team_lead"));
    expect((await save({ enabled: false })).error).toContain("may not");
    expect(calls).toEqual([]);
  });
});

it("reads what the database sends", () => {
  expect(overviewSchema.safeParse(RULE).success).toBe(true);
});
