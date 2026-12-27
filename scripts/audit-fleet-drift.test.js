// Tests for audit-fleet-drift.sh: what fails the weekly run, and what is only
// reported. The real script runs against a stub `gh`. Run with:
//
//   node --test scripts/audit-fleet-drift.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const ORG = "crossroads-hq";
const MERGE_FIELDS = ["mergeCommitAllowed", "squashMergeAllowed", "rebaseMergeAllowed"];

// Answers from the fixture map. An endpoint with no fixture fails, as a 404 or
// 403 does. Paginated fixtures are written as a list of pages, as --slurp gives.
const STUB = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const fixture = JSON.parse(fs.readFileSync(process.env.FIXTURE, "utf8"));
const endpoint = args.includes("graphql") ? "graphql" : args.find((a) => /^(orgs|repos)\\//.test(a));
if (!(endpoint in fixture)) { console.error("stub: no fixture for " + endpoint); process.exit(1); }
process.stdout.write(JSON.stringify(fixture[endpoint]));
`;

// repos: { name: { profile, listed, archived, workflows: { file: runsOnYaml } } }
function audit(repos, { omit = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-fleet-"));
  fs.writeFileSync(path.join(dir, "gh"), STUB, { mode: 0o755 });
  const names = Object.keys(repos);
  const settings = { autoMergeAllowed: true, allowUpdateBranch: true, deleteBranchOnMerge: true };
  for (const f of MERGE_FIELDS) settings[f] = true;
  const fixture = {
    [`orgs/${ORG}/repos?per_page=100`]: [names.map((name) => ({ name, archived: repos[name].archived === true }))],
    [`orgs/${ORG}/properties/values?per_page=100`]: [names.map((name) => ({
      repository_name: name,
      properties: [{ property_name: "fleet-profile", value: repos[name].profile ?? "minimal" }],
    }))],
    [`orgs/${ORG}/actions/secrets`]: [{ secrets: [{ name: "ORG_ONLY" }] }],
    [`repos/${ORG}/crossroads-ci/commits/main`]: { sha: "a".repeat(40) },
    graphql: { data: { repository: settings } },
  };
  // The merge queue section reads the repositories this checkout declares.
  const queue = JSON.parse(fs.readFileSync(path.join(ROOT, "governance/ruleset-merge-queue.json"), "utf8"));
  const queued = fs.readFileSync(path.join(ROOT, "governance/merge-queue-repositories.txt"), "utf8")
    .split("\n").filter((l) => l && !l.startsWith("#"));
  for (const repo of queued) {
    fixture[`repos/${repo}/rulesets`] = [[{ id: 1, name: queue.name, source_type: "Repository" }]];
    fixture[`repos/${repo}/rulesets/1`] = queue;
  }
  for (const name of names) {
    const workflows = repos[name].workflows ?? {};
    const base = `repos/${ORG}/${name}`;
    fixture[base] = { default_branch: "main" };
    fixture[`${base}/rulesets`] ??= [];
    fixture[`${base}/actions/secrets`] = [{ secrets: [] }];
    fixture[`${base}/contents/.github/workflows?ref=main`] = Object.keys(workflows).map((f) => ({ name: f }));
    for (const [f, runsOn] of Object.entries(workflows)) {
      const body = `jobs:\n  a:\n    runs-on: ${runsOn}\n    steps: []\n`;
      fixture[`${base}/contents/.github/workflows/${f}?ref=main`] = { content: Buffer.from(body).toString("base64") };
    }
  }
  for (const endpoint of omit) delete fixture[endpoint];
  fs.writeFileSync(path.join(dir, "fixture.json"), JSON.stringify(fixture));
  const roster = path.join(dir, "repositories.txt");
  fs.writeFileSync(roster, names.filter((n) => repos[n].listed !== false).map((n) => `${ORG}/${n} minimal main\n`).join(""));
  const r = spawnSync("bash", [path.join(__dirname, "audit-fleet-drift.sh"), roster], {
    encoding: "utf8",
    cwd: ROOT,
    env: { PATH: `${dir}:${process.env.PATH}`, FIXTURE: path.join(dir, "fixture.json") },
  });
  const lines = r.stdout.split("\n");
  return {
    code: r.status,
    out: r.stdout + r.stderr,
    must: lines.filter((l) => l.startsWith("- **MUST FIX**")),
    info: lines.filter((l) => l.startsWith("- info")),
  };
}

test("OS and architecture labels beside a capability label pass, with one info line per repository", () => {
  const r = audit({
    demo: {
      workflows: {
        "a.yml": "[self-hosted, Linux, X64, light]",
        "b.yml": "[self-hosted, macOS, mac-light]",
        "c.yml": '["self-hosted", "Linux", "X64", "fast"]',
        "d.yml": "\n      - self-hosted\n      - Linux\n      - prod-deploy",
      },
    },
  });
  assert.strictEqual(r.code, 0, r.out);
  assert.deepStrictEqual(r.must, []);
  const platform = r.info.filter((l) => l.includes("OS or architecture"));
  assert.strictEqual(platform.length, 1, r.out);
  assert.match(platform[0], /`demo`.*a\.yml b\.yml c\.yml d\.yml/);
});

test("a selector with a capability label only is not reported", () => {
  const r = audit({ demo: { workflows: { "a.yml": "[self-hosted, light]" } } });
  assert.strictEqual(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /OS or architecture/);
});

for (const selector of [
  "[self-hosted, Linux, X64]",
  "[self-hosted, Linux, x64]",
  "[self-hosted, Linux, ARM]",
  "[Self-Hosted, Linux]",
  "[self-hosted]",
  "\n      - self-hosted # ours\n      - Linux",
]) {
  test(`a selector with no capability fails: ${JSON.stringify(selector)}`, () => {
    const r = audit({ demo: { workflows: { "a.yml": selector } } });
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(r.must.length, 1, r.out);
    assert.match(r.must[0], /`demo\/a\.yml`.*no capability/);
  });
}

for (const label of ["wsl-fleet-1", "lihgt"]) {
  test(`a label that is not a known capability fails: ${label}`, () => {
    const r = audit({ demo: { workflows: { "a.yml": `[self-hosted, Linux, ${label}]` } } });
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(r.must.length, 1, r.out);
    assert.match(r.must[0], new RegExp(`names \`${label}\`, which is not a known capability`));
  });
}

for (const selector of [
  "[self-hosted,\n      light]",
  "[\n      self-hosted, # ours\n      # any light lane\n      light,\n    ]",
  "[\n      ubuntu-latest]",
  "\n      - self-hosted\n      # any light lane\n\n      - light",
]) {
  test(`a valid selector over several lines passes: ${JSON.stringify(selector)}`, () => {
    const r = audit({ demo: { workflows: { "a.yml": selector } } });
    assert.strictEqual(r.code, 0, r.out);
  });
}

test("a bad label in a list over several lines still fails", () => {
  const r = audit({ demo: { workflows: { "a.yml": "[self-hosted, # ours\n      wsl-fleet-1]" } } });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.must.join("\n"), /names `wsl-fleet-1`/);
});

test("a GitHub-hosted image name beside self-hosted fails", () => {
  const r = audit({ demo: { workflows: { "a.yml": "[self-hosted, macOS, macos-mini]" } } });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.must.join("\n"), /GitHub-hosted image `macos-mini` beside `self-hosted`/);
});

test("GitHub-hosted labels in list form pass", () => {
  const r = audit({ demo: { workflows: { "a.yml": "[ubuntu-latest]" } } });
  assert.strictEqual(r.code, 0, r.out);
});

for (const selector of [
  '[self-hosted, "${{ matrix.lane }}"]',
  `[self-hosted, "\${{ format('{0}', matrix.lane) }}"]`,
  "[self-hosted, \"${{ fromJSON(vars.LANES)[0] }}\"]",
]) {
  test(`a computed label is reported as unchecked, not guessed at: ${selector}`, () => {
    const r = audit({ demo: { workflows: { "a.yml": selector } } });
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.info.join("\n"), /`demo\/a\.yml`.*NOT checked/);
  });
}

for (const [selector, expected] of [
  ["[self-hosted, wsl-fleet-1, \"${{ matrix.lane }}\"]", /names `wsl-fleet-1`/],
  ["\n      - self-hosted\n      - wsl-fleet-1\n      - ${{ matrix.lane }}", /names `wsl-fleet-1`/],
  ["[self-hosted, \"${{ matrix.lane }}\", demo]", /names the repository `demo`/],
  ["[self-hosted,\n      \"${{ fromJSON(vars.LANES)[0] }}\",\n      wsl-fleet-1]", /names `wsl-fleet-1`/],
  ["[self-hosted, wsl-fleet-1] # was ${{ matrix.lane }}", /names `wsl-fleet-1`/],
  ["[self-hosted, Linux] # was ${{ matrix.lane }}", /no capability/],
]) {
  test(`an expression does not hide a bad label: ${JSON.stringify(selector)}`, () => {
    const r = audit({ demo: { workflows: { "a.yml": selector } } });
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(r.must.length, 1, r.out);
    assert.match(r.must[0], expected);
  });
}

test("a bracket in a comment does not end a list over several lines", () => {
  const r = audit({ demo: { workflows: { "a.yml": "[self-hosted, # see [1]\n      light]" } } });
  assert.strictEqual(r.code, 0, r.out);
});

test("a block list after a comment on the runs-on line is checked", () => {
  const r = audit({ demo: { workflows: { "a.yml": "# ours\n      - self-hosted\n      - wsl-fleet-1" } } });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.must.join("\n"), /names `wsl-fleet-1`/);
});

test("a comment after the selector does not hide a missing capability", () => {
  const r = audit({ demo: { workflows: { "a.yml": "[self-hosted, Linux] # any Linux host" } } });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.must.join("\n"), /`demo\/a\.yml`.*no capability/);
});

test("a selector that names a repository fails, even one that is unlisted and archived", () => {
  const r = audit({
    demo: { workflows: { "a.yml": "[self-hosted, Linux, light, demo]", "b.yml": "[self-hosted, other]" } },
    other: { listed: false, archived: true },
  });
  assert.strictEqual(r.code, 1, r.out);
  assert.ok(r.must.some((l) => /demo\/a\.yml.*names the repository `demo`/.test(l)), r.out);
  assert.ok(r.must.some((l) => /demo\/b\.yml.*names the repository `other`/.test(l)), r.out);
});

test("a new repository with no profile is the only failure among ordinary platform labels", () => {
  const r = audit({
    demo: { workflows: { "a.yml": "[self-hosted, Linux, X64, light]" } },
    "brand-new": { profile: "none", listed: false },
  });
  assert.strictEqual(r.code, 1, r.out);
  assert.strictEqual(r.must.length, 1, r.out);
  assert.match(r.must[0], /`brand-new` has `fleet-profile=none`/);
});

test("unreadable fleet-profile values fail the run instead of passing unchecked", () => {
  const r = audit({ demo: {} }, { omit: [`orgs/${ORG}/properties/values?per_page=100`] });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.must.join("\n"), /custom property values unreadable/);
});
