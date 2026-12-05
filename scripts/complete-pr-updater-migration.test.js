const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "complete-pr-updater-migration.js");
const OLD = "SHA256:" + Buffer.alloc(32, 1).toString("base64");
const KEPT = "SHA256:" + Buffer.alloc(32, 2).toString("base64");

function fixture() {
  const repos = ["crossroads-hq/demo", "crossroads-hq/demo-two"];
  const receipt = {
    schema_version: 1,
    app: "crossroads-ci-pr-updater",
    owner: {
      login: "operator",
      all_legacy_keys_revoked: true,
      consumer_inventory_complete: true,
      retained_key_never_branch_readable: true,
    },
    retained_key_fingerprint: KEPT,
    revoked_key_fingerprints: [OLD],
    revoked_at: "2026-01-01T00:00:00Z",
    consumer_repositories: repos,
    verification_runs: repos.map((repository, i) => ({ repository, run_id: 101 + i })),
  };
  const api = {};
  for (const [i, repo] of repos.entries()) {
    const sha = (i ? "b" : "a").repeat(40), id = 101 + i;
    api["repos/" + repo + "/commits/main"] = { sha };
    api["repos/" + repo + "/actions/runs/" + id] = {
      id, run_attempt: 1, event: "workflow_dispatch",
      status: "completed", conclusion: "success",
      path: ".github/workflows/update-stale-prs.yml",
      repository: { full_name: repo }, head_repository: { full_name: repo },
      head_branch: "main", head_sha: sha,
      created_at: "2026-01-01T00:01:00Z",
    };
    api["repos/" + repo + "/actions/runs/" + id + "/attempts/1/jobs?per_page=100"] = [{
      total_count: 1,
      jobs: [{
        id: id + 1000, run_id: id, head_sha: sha, status: "completed", conclusion: "success",
        started_at: "2026-01-01T00:01:05Z", completed_at: "2026-01-01T00:01:30Z",
        steps: ["Mint a token for the update", "Update PRs that are behind"].map(name => ({
          name, status: "completed", conclusion: "success",
          started_at: "2026-01-01T00:01:10Z", completed_at: "2026-01-01T00:01:15Z",
        })),
      }],
    }];
  }
  return { receipt, api };
}

function run(t, change = () => {}, receiptPath) {
  const data = fixture();
  change(data);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "migration-receipt-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const file = path.join(dir, "receipt.json"), fixtures = path.join(dir, "api.json");
  fs.writeFileSync(file, JSON.stringify(data.receipt), { mode: 0o600 });
  fs.writeFileSync(fixtures, JSON.stringify(data.api));
  // GitHub is the only mocked boundary. A mutation or unplanned endpoint fails.
  fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const a = process.argv.slice(2), route = a[1];
if (a[0] !== "api" || a.some(x => ["-X", "--method", "-f", "-F", "--input"].includes(x))) process.exit(97);
if (route.includes("/jobs?") && (!a.includes("--paginate") || !a.includes("--slurp"))) process.exit(96);
const all = JSON.parse(fs.readFileSync(process.env.MIGRATION_FIXTURE, "utf8"));
let v = all[route];
if (v === undefined || v.error) process.exit(98);
if (v.change) {
  all[v.change.route] = v.change.value;
  fs.writeFileSync(process.env.MIGRATION_FIXTURE, JSON.stringify(all));
  v = v.response;
}
if (v.responses) {
  const file = process.env.MIGRATION_CALLS;
  const counts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const n = counts[route] || 0;
  counts[route] = n + 1;
  fs.writeFileSync(file, JSON.stringify(counts));
  v = v.responses[Math.min(n, v.responses.length - 1)];
}
process.stdout.write(v.raw === undefined ? JSON.stringify(v) : v.raw);
`, { mode: 0o755 });
  const r = spawnSync(process.execPath, [SCRIPT, receiptPath || file], {
    encoding: "utf8", timeout: 15000,
    env: {
      PATH: bin + path.delimiter + process.env.PATH,
      MIGRATION_FIXTURE: fixtures, MIGRATION_CALLS: path.join(dir, "calls.json"),
    },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}
const RUN = "repos/crossroads-hq/demo/actions/runs/101";
const JOBS = RUN + "/attempts/1/jobs?per_page=100";

test("a complete receipt verifies every consumer after revocation", (t) => {
  const r = run(t);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Migration complete/);
  assert.match(r.out, /owner-attested/i);
  assert.match(r.out, /crossroads-hq\/demo-two/);
});
for (const flag of ["all_legacy_keys_revoked", "consumer_inventory_complete", "retained_key_never_branch_readable"]) {
  test("completion requires the owner confirmation " + flag, (t) => {
    const r = run(t, d => { d.receipt.owner[flag] = false; });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /owner confirmation/i);
  });
}
const refusals = [
  ["missing revoked-key inventory", d => { d.receipt.revoked_key_fingerprints = []; }, /revoked.*fingerprint/i],
  ["retaining a revoked key", d => { d.receipt.retained_key_fingerprint = OLD; }, /fingerprint/i],
  ["duplicate revoked keys", d => { d.receipt.revoked_key_fingerprints.push(OLD); }, /duplicate/i],
  ["unrecognized App", d => { d.receipt.app = "another-app"; }, /App/i],
  ["invalid fingerprint", d => { d.receipt.retained_key_fingerprint = "not-a-fingerprint"; }, /fingerprint/i],
  ["future revocation time", d => { d.receipt.revoked_at = "2999-01-01T00:00:00Z"; }, /revocation time/i],
  ["ambiguous revocation time", d => { d.receipt.revoked_at = "01/01/2026"; }, /revocation time/i],
  ["omitted consumer verification", d => { d.receipt.verification_runs.pop(); }, /every consumer/i],
  ["duplicate consumer", d => { d.receipt.consumer_repositories.push("crossroads-hq/demo"); }, /duplicate/i],
  ["unexpected verification repository", d => { d.receipt.verification_runs[0].repository = "crossroads-hq/other"; }, /every consumer/i],
  ["unsafe repository identifier", d => { d.receipt.consumer_repositories[0] = "crossroads-hq/demo?ref=other"; }, /repository/i],
  ["invalid run identifier", d => { d.receipt.verification_runs[0].run_id = "101"; }, /run ID/i],
  ["failed run", d => { d.api[RUN].conclusion = "failure"; }, /successful/i],
  ["wrong workflow", d => { d.api[RUN].path = ".github/workflows/lookalike.yml"; }, /updater context/i],
  ["PR-context run", d => { d.api[RUN].event = "pull_request"; }, /updater context/i],
  ["wrong repository", d => { d.api[RUN].repository.full_name = "crossroads-hq/other"; }, /updater context/i],
  ["non-main branch", d => { d.api[RUN].head_branch = "feature"; }, /updater context/i],
  ["stale main", d => { d.api[RUN].head_sha = "c".repeat(40); }, /current main/i],
  ["pre-revocation run", d => { d.api[RUN].created_at = "2025-12-31T23:59:00Z"; }, /after revocation/i],
  ["skipped token mint", d => { d.api[JOBS][0].jobs[0].steps[0].conclusion = "skipped"; }, /authentication/i],
  ["missing updater operation", d => { d.api[JOBS][0].jobs[0].steps.pop(); }, /authentication/i],
  ["incomplete jobs pagination", d => { d.api[JOBS][0].total_count = 2; }, /jobs/i],
  ["malformed jobs response", d => { d.api[JOBS] = { jobs: [] }; }, /jobs/i],
  ["job from another run", d => { d.api[JOBS][0].jobs[0].run_id = 999; }, /jobs/i],
  ["pre-revocation job", d => { d.api[JOBS][0].jobs[0].started_at = "2025-12-31T23:59:00Z"; }, /jobs/i],
  ["unreadable GitHub state", d => { d.api[RUN] = { error: true }; }, /GitHub read failed/i],
  ["malformed GitHub JSON", d => { d.api[RUN] = { raw: "{" }; }, /GitHub read failed/i],
];
for (const [name, change, message] of refusals) {
  test("refuses " + name, (t) => {
    const r = run(t, change);
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /Migration incomplete/);
    assert.match(r.out, message);
  });
}
test("a rerun beginning during verification invalidates the receipt", (t) => {
  const r = run(t, d => {
    const first = structuredClone(d.api[RUN]);
    d.api[RUN] = { responses: [first, { ...first, run_attempt: 2 }] };
  });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /changed during verification/i);
});
test("main moving during verification invalidates the receipt", (t) => {
  const r = run(t, d => {
    d.api["repos/crossroads-hq/demo/commits/main"] = { responses: [{ sha: "a".repeat(40) }, { sha: "c".repeat(40) }] };
  });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /changed during verification/i);
});
test("receipts cannot be stored inside the publishing checkout", (t) => {
  const r = run(t, () => {}, path.join(__dirname, "..", "README.md"));
  assert.notEqual(r.code, 0);
  assert.match(r.out, /outside.*checkout/i);
});

test("a malformed final run reread cannot establish completion", (t) => {
  const r = run(t, d => {
    const first = structuredClone(d.api[RUN]);
    const after = structuredClone(first);
    delete after.repository;
    d.api[RUN] = { responses: [first, after] };
  });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /changed during verification/i);
});
test("all jobs pages participate in successful verification", (t) => {
  const r = run(t, d => {
    const first = d.api[JOBS][0].jobs[0];
    const other = { ...structuredClone(first), id: 9999, steps: [] };
    d.api[JOBS] = [
      { total_count: 2, jobs: [first] },
      { total_count: 2, jobs: [other] },
    ];
  });
  assert.equal(r.code, 0, r.out);
});
test("duplicate jobs across pages do not count as complete pagination", (t) => {
  const r = run(t, d => {
    const job = d.api[JOBS][0].jobs[0];
    d.api[JOBS] = [
      { total_count: 2, jobs: [job] },
      { total_count: 2, jobs: [structuredClone(job)] },
    ];
  });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /jobs/i);
});
test("a failed final consumer prevents every completion claim", (t) => {
  const r = run(t, d => {
    d.api["repos/crossroads-hq/demo-two/actions/runs/102"].conclusion = "failure";
  });
  assert.notEqual(r.code, 0);
  assert.doesNotMatch(r.out, /Migration complete/);
});

for (const change of ["main", "attempt"]) {
  test("a prior consumer's " + change + " changing while another is checked prevents completion", (t) => {
    const r = run(t, d => {
      const route = change === "main" ? "repos/crossroads-hq/demo/commits/main" : RUN;
      const value = change === "main" ? { sha: "c".repeat(40) } : { ...structuredClone(d.api[RUN]), run_attempt: 2 };
      const next = "repos/crossroads-hq/demo-two/actions/runs/102/attempts/1/jobs?per_page=100";
      d.api[next] = { response: d.api[next], change: { route, value } };
    });
    assert.notEqual(r.code, 0);
    assert.match(r.out, /changed during verification/i);
  });
}
