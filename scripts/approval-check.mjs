#!/usr/bin/env node
// Does a production deploy really wait for a person? (P5-T06, Q-06, .github/workflows/deploy-prod.yml)
//
//   GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_API_URL come from GitHub Actions.
//   node scripts/approval-check.mjs production
//
// The workflow's `environment: production` line asks for an approval only when that environment has required
// reviewers. GitHub creates a missing environment without any, and on GitHub Team required reviewers work in
// public repositories only: if the repository becomes private the rule stops working without a word. So this
// runs first, holds no secret, and stops the deploy unless the environment has at least one reviewer and may be
// used from `main` alone. It prints numbers of reviewers, never who they are. No dependencies.

import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const GUIDE = "docs/12-production-setup.md part 6, GitHub";

export function checkEnvironment(environment, branches) {
  const lines = [];
  let ok = true;
  const rule = (good, okLine, badLine) => {
    ok &&= good;
    lines.push(good ? `ok   ${okLine}` : `FAIL ${badLine} (${GUIDE})`);
  };
  const reviewers = (environment?.protection_rules ?? [])
    .filter((r) => r?.type === "required_reviewers")
    .flatMap((r) => r.reviewers ?? []);
  rule(
    reviewers.length > 0,
    `a person must approve: ${reviewers.length} named`,
    "nobody has to approve a production deploy: the environment has no required reviewers. On a private repository GitHub offers them only on its Enterprise plan",
  );
  const names = (branches?.branch_policies ?? []).map((b) => b?.name);
  const custom =
    environment?.deployment_branch_policy?.custom_branch_policies === true;
  rule(
    custom && names.length === 1 && names[0] === "main",
    "only the main branch may deploy",
    "the environment must allow the main branch and no other",
  );
  return { ok, lines };
}

export async function runApprovalCheck({
  api,
  repository,
  token,
  name,
  fetchImpl = fetch,
}) {
  const get = async (path) => {
    try {
      const res = await fetchImpl(
        `${api}/repos/${repository}/environments/${encodeURIComponent(name)}${path}`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "X-GitHub-Api-Version": "2022-11-28",
          },
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        },
      );
      return res.ok
        ? { ok: true, data: await res.json() }
        : { ok: false, status: res.status };
    } catch {
      return { ok: false, status: 0 };
    }
  };
  const environment = await get("");
  if (!environment.ok)
    return {
      ok: false,
      lines: [
        `FAIL the GitHub environment "${name}" could not be read (${environment.status}): it does not exist, or the token may not see it (${GUIDE})`,
      ],
    };
  const branches = await get("/deployment-branch-policies");
  return checkEnvironment(environment.data, branches.ok ? branches.data : null);
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const name = process.argv[2];
  const {
    GITHUB_TOKEN: token,
    GITHUB_REPOSITORY: repository,
    GITHUB_API_URL: api = "https://api.github.com",
  } = process.env;
  if (!name || !token || !repository) {
    console.error(
      "approval-check: needs the environment's name, GITHUB_TOKEN and GITHUB_REPOSITORY",
    );
    process.exit(2);
  }
  const { ok, lines } = await runApprovalCheck({
    api,
    repository,
    token,
    name,
  });
  for (const line of lines) console.log(line);
  console.log(`approval-check: ${ok ? "PASS" : "FAIL"}`);
  process.exit(ok ? 0 : 1);
}
