// node --test scripts/ : approval-check.mjs against made-up answers (no network, G-12).
import assert from "node:assert/strict";
import test from "node:test";
import { checkEnvironment, runApprovalCheck } from "./approval-check.mjs";

const environment = {
  protection_rules: [
    { type: "branch_policy" },
    {
      type: "required_reviewers",
      prevent_self_review: false,
      reviewers: [{ type: "User", reviewer: { login: "example-approver" } }],
    },
  ],
  deployment_branch_policy: {
    protected_branches: false,
    custom_branch_policies: true,
  },
};
const branches = { branch_policies: [{ name: "main" }] };

test("a reviewer and main alone pass; the reviewer is counted, not named", () => {
  const r = checkEnvironment(environment, branches);
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.ok(!r.lines.join("\n").includes("example-approver"));
});

test("no reviewer, an empty rule, or a rule GitHub dropped stops the deploy", () => {
  for (const rules of [
    undefined,
    [],
    [{ type: "branch_policy" }],
    [{ type: "required_reviewers", reviewers: [] }],
    [{ type: "wait_timer", wait_timer: 5 }],
  ]) {
    const r = checkEnvironment(
      { ...environment, protection_rules: rules },
      branches,
    );
    assert.equal(r.ok, false);
    assert.match(r.lines[0], /^FAIL nobody has to approve/);
  }
});

test("any branch but main alone stops the deploy", () => {
  const cases = [
    [{ ...environment, deployment_branch_policy: null }, branches],
    [
      {
        ...environment,
        deployment_branch_policy: {
          protected_branches: true,
          custom_branch_policies: false,
        },
      },
      branches,
    ],
    [environment, { branch_policies: [{ name: "main" }, { name: "staging" }] }],
    [environment, { branch_policies: [{ name: "*" }] }],
    [environment, null],
  ];
  for (const [e, b] of cases) assert.equal(checkEnvironment(e, b).ok, false);
});

test("a missing environment or no answer fails closed, and the token is never in the output", async () => {
  const token = "fixture-token-not-a-credential-0001";
  const args = {
    api: "https://api.example.test",
    repository: "example/repo",
    token,
    name: "production",
  };
  for (const fetchImpl of [
    async () =>
      new Response(JSON.stringify({ message: `no ${token}` }), { status: 404 }),
    async () => {
      throw new Error(token);
    },
  ]) {
    const r = await runApprovalCheck({ ...args, fetchImpl });
    assert.equal(r.ok, false);
    assert.ok(!r.lines.join("\n").includes(token));
  }
  const seen = [];
  const good = await runApprovalCheck({
    ...args,
    fetchImpl: async (url) => {
      seen.push(url);
      return new Response(
        JSON.stringify(url.endsWith("policies") ? branches : environment),
        { status: 200 },
      );
    },
  });
  assert.equal(good.ok, true);
  assert.deepEqual(seen, [
    "https://api.example.test/repos/example/repo/environments/production",
    "https://api.example.test/repos/example/repo/environments/production/deployment-branch-policies",
  ]);
});
