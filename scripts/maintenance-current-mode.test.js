// Fixture-only runtime policy and real workflow-step tests. Never authenticate.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync, execFileSync } = require("node:child_process");
const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(__dirname, "maintenance-current-mode.sh");
const REPO = "repos/crossroads-hq/crossroads-ci/actions/variables?per_page=30";
const ORG = "repos/crossroads-hq/crossroads-ci/actions/organization-variables?per_page=30";
const page = (...variables) => [{ total_count: variables.length, variables }];
const variable = (value, name = "BRANCH_CLEANUP_APPLY") => ({ name, value });
const STUB = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const fixture = JSON.parse(fs.readFileSync(process.env.FIXTURE, "utf8"));
const endpoint = args[args.length - 1];
const expected = ["api", "--hostname", "github.com", "--method", "GET", "--paginate", "--slurp", "-H", "Cache-Control: no-cache", endpoint];
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + "\\n");
if (JSON.stringify(args) !== JSON.stringify(expected) || !Object.hasOwn(fixture, endpoint)) {
  fs.appendFileSync(process.env.UNEXPECTED, JSON.stringify(args)); process.exit(99);
}
const response = fixture[endpoint];
if (response.fail) process.exit(response.fail);
process.stdout.write(Object.hasOwn(response, "raw") ? response.raw : JSON.stringify(response.body));
`;
function scratch(t, repo = page(), org = page()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maintenance-current-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const gh = path.join(dir, "gh"); fs.writeFileSync(gh, STUB, { mode: 0o755 });
  const fixture = path.join(dir, "fixture.json");
  fs.writeFileSync(fixture, JSON.stringify({ [REPO]: { body: repo }, [ORG]: { body: org } }));
  const calls = path.join(dir, "calls"); const unexpected = path.join(dir, "unexpected");
  const env = { PATH: process.env.PATH, GH: gh, FIXTURE: fixture, CALLS: calls, UNEXPECTED: unexpected,
    GH_TOKEN: "fixture-policy", POLICY_APP_SLUG: "crossroads-ci-maintenance-policy-reader", GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: "crossroads-hq/crossroads-ci",
    GITHUB_REPOSITORY_ID: "1343918015", GITHUB_REPOSITORY_OWNER_ID: "324063205", GITHUB_EVENT_NAME: "schedule",
    DISPATCH_APPLY: "null", SELECTED_APPLY: "1", POLICY_IDENTITY_ID_SET: "true" };
  function reset() { fs.writeFileSync(calls, ""); fs.writeFileSync(unexpected, ""); }
  function result(r, output) {
    assert.ifError(r.error); assert.equal(fs.readFileSync(unexpected, "utf8"), "", "unexpected GH call");
    return { code: r.status, out: r.stdout + r.stderr, emitted: fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "",
      calls: fs.readFileSync(calls, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) };
  }
  const run = (overrides = {}, mode = "1", command = "check", kind = "branch") => {
    reset(); const output = path.join(dir, "output"); fs.rmSync(output, { force: true });
    return result(spawnSync("bash", [SCRIPT, command, kind, mode], { cwd: ROOT, encoding: "utf8", env: { ...env, GITHUB_OUTPUT: output, ...overrides } }), output);
  };
  return { dir, env, run, reset, result, setResponses(responses) { fs.writeFileSync(fixture, JSON.stringify(responses)); } };
}
const values = [
  ["true permits original apply", "true", "1", true],
  ["false denies original apply", "false", "1", false],
  ["present empty denies original apply", "", "1", false],
  ["unset denies original apply", undefined, "1", false],
  ["true cannot upgrade report", "true", "0", true],
  ["false preserves report", "false", "0", true],
  ["present empty preserves report", "", "0", true],
  ["unset preserves report", undefined, "0", true],
  ...["TRUE", "False", "unknown", "true\n", "1"].map((value) => [`malformed ${JSON.stringify(value)} denies report`, value, "0", false]),
];
for (const kind of ["branch", "runner"]) for (const [name, value, selected, ok] of values) {
  test(`${kind}: ${name}`, (t) => {
    const response = value === undefined ? page() : page(variable(value, `${kind.toUpperCase()}_CLEANUP_APPLY`));
    const s = scratch(t, response); const r = s.run({ SELECTED_APPLY: selected }, selected, "check", kind);
    assert.equal(r.code, ok ? 0 : 1, r.out); assert.equal(r.emitted, ok ? "authorized=true\n" : "");
    assert.equal(r.calls.length, 2); assert.doesNotMatch(r.out, /fixture-policy/);
  });
}
for (const value of ["false", "", "true"]) test(`repository ${JSON.stringify(value)} shadows organization true`, (t) => {
  const s = scratch(t, page(variable(value)), page(variable("true")));
  const r = s.run(); assert.equal(r.code, value === "true" ? 0 : 1, r.out);
});
test("known repository absence allows organization opt-in", (t) => {
  const r = scratch(t, page(), page(variable("true", "branch_cleanup_apply"))).run(); assert.equal(r.code, 0, r.out);
});
test("complete multiple pages are accepted and re-read on each attempt", (t) => {
  const first = Array.from({ length: 30 }, (_, i) => variable("anything", `OTHER_${i}`));
  const s = scratch(t, [{ total_count: 31, variables: first }, { total_count: 31, variables: [variable("true")] }]);
  assert.equal(s.run().code, 0);
  s.setResponses({ [REPO]: { body: page(variable("false")) }, [ORG]: { body: page() } });
  const retry = s.run(); assert.equal(retry.code, 1); assert.equal(retry.calls.length, 2); assert.equal(retry.emitted, "");
});
const invalid = [
  ["empty envelope", []], ["object root", {}], ["unwrapped page", { total_count: 0, variables: [] }], ["null root", null],
  ["null page", [null]], ["array page", [[]]], ["missing list", [{ total_count: 0 }]],
  ["null list", [{ total_count: 0, variables: null }]], ["missing total", [{ variables: [] }]],
  ...[null, "0", -1, 0.5, true, 9007199254740992].map((total_count) => [`bad total ${JSON.stringify(total_count)}`, [{ total_count, variables: [] }]]),
  ["missing pages", [{ total_count: 2, variables: [variable("true")] }]],
  ["excess items", [{ total_count: 0, variables: [variable("true")] }]],
  ["inconsistent totals", [{ total_count: 2, variables: [variable("true")] }, { total_count: 1, variables: [variable("x", "OTHER")] }]],
  ["empty later page", [{ total_count: 1, variables: [variable("true")] }, { total_count: 1, variables: [] }]],
  ["duplicate empty pages", [{ total_count: 0, variables: [] }, { total_count: 0, variables: [] }]],
  ["duplicate names", [{ total_count: 2, variables: [variable("true"), variable("true")] }]],
  ["case duplicate names", [{ total_count: 2, variables: [variable("true"), variable("false", "branch_cleanup_apply")] }]],
  ["later malformed item", [{ total_count: 2, variables: [variable("true"), null] }]],
  ...[{}, { name: "OTHER" }, { name: 2, value: "x" }, { name: "", value: "x" }, { name: "bad/name", value: "x" },
    { name: "OTHER", value: null }, { name: "OTHER", value: true }, []].map((item, i) => [`bad item ${i}`, [{ total_count: 2, variables: [variable("true"), item] }]]),
];
for (const [name, response] of invalid) test(`rejects ${name} in either scope`, (t) => {
  for (const endpoint of [REPO, ORG]) {
    const s = scratch(t); s.setResponses({ [REPO]: { body: page(variable("true")) }, [ORG]: { body: page() }, [endpoint]: { body: response } });
    const r = s.run(); assert.equal(r.code, 1, r.out); assert.equal(r.emitted, "");
  }
});
for (const [name, response] of [
  ["404 is unknown", { fail: 4 }], ["denied", { fail: 1 }], ["timeout", { fail: 124 }],
  ["empty stdout", { raw: "" }], ["invalid JSON", { raw: "[" }],
  ["multiple roots", { raw: '[{"total_count":0,"variables":[]}]\n[{"total_count":0,"variables":[]}]' }],
]) test(`${name} cannot fall back to org true`, (t) => {
  const s = scratch(t); s.setResponses({ [REPO]: response, [ORG]: { body: page(variable("true")) } });
  const r = s.run(); assert.equal(r.code, 1, r.out); assert.equal(r.emitted, "");
});
for (const [name, env, mode, command, ok] of [
  ["manual false report", { GITHUB_EVENT_NAME: "workflow_dispatch", DISPATCH_APPLY: "false", SELECTED_APPLY: "0", POLICY_IDENTITY_ID_SET: "false" }, "0", "admit", true],
  ["manual true", { GITHUB_EVENT_NAME: "workflow_dispatch", DISPATCH_APPLY: "true", SELECTED_APPLY: "0" }, "0", "admit", false],
  ["manual check has no reader access", { GITHUB_EVENT_NAME: "workflow_dispatch", DISPATCH_APPLY: "false", SELECTED_APPLY: "0" }, "0", "check", false],
  ["mode escalation", { SELECTED_APPLY: "0" }, "1", "admit", false],
  ["unknown selected mode", { SELECTED_APPLY: "unknown" }, "1", "admit", false],
  ["wrong event", { GITHUB_EVENT_NAME: "repository_dispatch" }, "1", "admit", false],
  ["wrong ref", { GITHUB_REF: "refs/heads/topic" }, "1", "admit", false],
  ["wrong repository", { GITHUB_REPOSITORY: "other/repo" }, "1", "admit", false],
  ["wrong repository ID", { GITHUB_REPOSITORY_ID: "3" }, "1", "admit", false],
  ["wrong owner ID", { GITHUB_REPOSITORY_OWNER_ID: "3" }, "1", "admit", false],
  ["missing identity", { POLICY_IDENTITY_ID_SET: "false" }, "1", "admit", false],
  ["missing token", { GH_TOKEN: "" }, "1", "check", false],
  ["wrong reader App", { POLICY_APP_SLUG: "other-app" }, "1", "check", false],
]) test(`pre-reader admission: ${name}`, (t) => {
  const r = scratch(t).run(env, mode, command); assert.equal(r.code, ok ? 0 : 1, r.out); assert.deepEqual(r.calls, []);
  if (!ok) assert.equal(r.emitted, "");
});

function loadWorkflow(kind) {
  return JSON.parse(execFileSync("ruby", ["-ryaml", "-rjson", "-e", "puts JSON.generate(YAML.safe_load(File.read(ARGV[0])))", path.join(ROOT, ".github/workflows", `${kind}-cleanup.yml`)], { encoding: "utf8" }));
}
for (const kind of ["branch", "runner"]) for (const id of ["report", "clean"]) {
  test(`${kind}/${id}: runtime reader precedes role credentials and is scheduled-only`, () => {
    const job = loadWorkflow(kind).jobs[id];
    const guard = job.steps.findIndex((s) => s.id === "policy_admission");
    const check = job.steps.findIndex((s) => s.id === "current_policy");
    const role = job.steps.findIndex((s) => s.id === "creds" || s.with?.["secret-name"]?.startsWith(`${kind.toUpperCase()}_REPORT_`));
    assert.ok(guard > 0 && check > guard && role > check, "current policy must be checked inside each role job before role credentials");
    assert.equal(job.steps[check].run, `bash scripts/maintenance-current-mode.sh check ${kind} ${id === "report" ? "0" : "1"}`);
    assert.equal(job.steps[check].if, "steps.policy_admission.outputs.scheduled == 'true'");
    assert.equal(job.steps[check]["timeout-minutes"], 2);
    assert.equal(job.steps[check].env.POLICY_APP_SLUG, "${{ steps.policy_token.outputs.app-slug }}");
    assert.equal(job.steps[check].env.GH_TOKEN, "${{ steps.policy_token.outputs.token }}");
    const fetches = job.steps.filter((s) => s.with?.["project-slug"] === "crossroads-ci-maintenance-policy-reader");
    assert.equal(fetches.length, 2);
    for (const fetch of fetches) {
      assert.equal(fetch.if, "steps.policy_admission.outputs.scheduled == 'true'");
      assert.equal(fetch.with.method, "oidc"); assert.equal(fetch.with["include-imports"], false); assert.equal(fetch.with.recursive, false);
    }
    const token = job.steps.find((s) => s.id === "policy_token");
    assert.equal(token.uses, "actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc");
    assert.equal(token.with.repositories, "crossroads-ci"); assert.equal(token.with.owner, "crossroads-hq");
    assert.equal(token.with["skip-token-revoke"], false);
    assert.equal(Object.keys(token.with).some((k) => k.startsWith("permission-")), false, "no unsupported or partial permission request");
    const clear = job.steps.find((s) => s.id === "clear_policy");
    assert.equal(clear.if, "always() && steps.policy_admission.outputs.scheduled == 'true'");
    assert.ok(job.steps.indexOf(clear) > job.steps.indexOf(token) && job.steps.indexOf(clear) < check);
    assert.deepEqual(job.permissions, { contents: "read", "id-token": "write" });
    assert.equal(job.steps.filter((s) => JSON.stringify(s.env || {}).includes("steps.policy_token.outputs.token")).length, 1);
  });
}

// Interpret only expressions used by these real workflows. External actions
// terminate at strict fixture handlers; actual inline Bash and policy helpers run.
const empty = (value = {}) => new Proxy(value, { get: (o, k) => o[k] ?? "" });
function expression(source, ctx) {
  return vm.runInNewContext(source.replace(/^\$\{\{\s*|\s*\}\}$/g, "").replace(/steps\.([A-Za-z_][A-Za-z0-9_-]*)/g, 'steps["$1"]').replace(/\.outputs\.([A-Za-z_][A-Za-z0-9_-]*)/g, '.outputs["$1"]'), ctx);
}
function executeJob(t, kind, id, value, options = {}, changedJob) {
  const name = `${kind.toUpperCase()}_CLEANUP_APPLY`;
  const s = scratch(t, value === undefined ? page() : page(variable(value, name)));
  if (options.apiFailure) s.setResponses({ [REPO]: { fail: 4 }, [ORG]: { body: page(variable("true", name)) } });
  const job = changedJob || loadWorkflow(kind).jobs[id];
  const event = options.manual ? "workflow_dispatch" : "schedule";
  let state = { ...s.env, GITHUB_EVENT_NAME: event, DISPATCH_APPLY: event === "schedule" ? "null" : String(options.input ?? false) };
  delete state.POLICY_APP_SLUG;
  const outputs = {}; const effects = []; let failed = false;
  const current = empty(); const vars = empty({ INFISICAL_IDENTITY_ID: "fixture-report-id", MAINTENANCE_POLICY_IDENTITY_ID: options.missingIdentity ? "" : "fixture-policy-id", BRANCH_POLICY_IDENTITY_ID: options.missingIdentity ? "" : "fixture-policy-id", RUNNER_POLICY_IDENTITY_ID: options.missingIdentity ? "" : "fixture-policy-id" });
  const context = () => ({ github: { ref: "refs/heads/main", event_name: event, repository_owner: "crossroads-hq" },
    needs: { authorize: { result: "success", outputs: { apply: options.selected ?? (id === "report" ? "0" : "1") } } },
    steps: new Proxy(outputs, { get: (o, k) => ({ outputs: empty(o[k]) }) }), vars,
    env: empty(state), secrets: empty({ [`${kind.toUpperCase()}_CLEANER_APP_CLIENT_ID`]: "fixture-role-client", [`${kind.toUpperCase()}_CLEANER_APP_PRIVATE_KEY`]: "fixture-role-key" }),
    inputs: { apply: options.input ?? false }, success: () => !failed, failure: () => failed, always: () => true, cancelled: () => false, toJSON: JSON.stringify });
  const resolve = (v) => typeof v === "string" && v.startsWith("${{") ? String(expression(v, context())) : v;
  s.reset();
  for (const [index, step] of job.steps.entries()) {
    const condition = step.if;
    if (condition && !expression(condition, context())) continue;
    if (failed && (!condition || !/\b(always|failure|cancelled|success)\(/.test(condition))) continue;
    const env = { ...state, ...Object.fromEntries(Object.entries(step.env || {}).map(([k, v]) => [k, resolve(v)])) };
    if (step.uses) {
      if (step.uses.startsWith("actions/checkout@")) continue;
      const args = Object.fromEntries(Object.entries(step.with).map(([k, v]) => [k, resolve(v)]));
      if (step.uses.startsWith("Infisical/secrets-action@")) {
        const policy = args["secret-name"].startsWith("MAINTENANCE_POLICY_");
        effects.push(policy ? "policy-fetch" : "role-fetch");
        assert.equal(args["project-slug"], policy ? "crossroads-ci-maintenance-policy-reader" : `crossroads-ci-${kind}-report`);
        if (policy && options.failFetch && args["secret-name"].endsWith(options.failFetch)) { failed = true; continue; }
        state[args["secret-name"]] = policy && (options.emptyFetch === "BOTH" || args["secret-name"].endsWith(options.emptyFetch || "NOT_A_SUFFIX"))
          ? "" : args["secret-name"].endsWith("CLIENT_ID") ? "fixture-client" : "fixture-private-key";
      } else if (step.uses.startsWith("actions/create-github-app-token@")) {
        const policy = step.id === "policy_token";
        if (!policy) {
          assert.equal(state.MAINTENANCE_POLICY_APP_CLIENT_ID || "", "");
          assert.equal(state.MAINTENANCE_POLICY_APP_PRIVATE_KEY || "", "");
        }
        effects.push(policy ? "policy-mint" : "role-mint");
        if (policy && options.failMint) { failed = true; continue; }
        outputs[step.id] = { token: policy ? "fixture-policy" : "fixture-role", "app-slug": options.wrongPolicyApp ? "other-app" : "crossroads-ci-maintenance-policy-reader" };
      } else assert.fail(`unexpected action: ${step.uses}`);
      continue;
    }
    if (step.env?.APPLY !== undefined) {
      effects.push(`operation:${resolve(step.env.APPLY)}`);
      assert.equal(env.GH_TOKEN, "fixture-role", "policy token must not reach operations");
      assert.equal(state.MAINTENANCE_POLICY_APP_PRIVATE_KEY || "", "");
      continue; // No real cleanup script or API is invoked.
    }
    const output = path.join(s.dir, `out-${index}`); const envFile = path.join(s.dir, `env-${index}`);
    const r = spawnSync("bash", ["-e", "-o", "pipefail", "-c", step.run], { cwd: ROOT, encoding: "utf8", env: { ...env, GITHUB_OUTPUT: output, GITHUB_ENV: envFile } });
    assert.ifError(r.error); if (r.status !== 0) failed = true;
    assert.doesNotMatch(r.stdout + r.stderr, /fixture-policy|fixture-private-key/);
    if (fs.existsSync(output)) outputs[step.id] = Object.fromEntries(fs.readFileSync(output, "utf8").trim().split("\n").filter(Boolean).map((line) => line.split("=")));
    if (fs.existsSync(envFile)) for (const line of fs.readFileSync(envFile, "utf8").trim().split("\n").filter(Boolean)) {
      const at = line.indexOf("="); state[line.slice(0, at)] = line.slice(at + 1);
    }
  }
  assert.equal(fs.readFileSync(s.env.UNEXPECTED, "utf8"), "", "unexpected GH call");
  const calls = fs.readFileSync(s.env.CALLS, "utf8").trim().split("\n").filter(Boolean);
  return { failed, effects, state, calls };
}
for (const kind of ["branch", "runner"]) for (const id of ["report", "clean"]) {
  test(`${kind}/${id}: executes guarded role path with no policy credential propagation`, (t) => {
    const r = executeJob(t, kind, id, "true");
    assert.equal(r.failed, false); assert.equal(r.calls.length, 2);
    assert.equal(r.effects.filter((x) => x === "role-mint").length, 1);
    assert.equal(r.effects.at(-1), `operation:${id === "report" ? "0" : "1"}`);
  });
  for (const value of ["unknown", ...(id === "clean" ? ["false", "", undefined] : [])]) test(`${kind}/${id}: current ${JSON.stringify(value)} blocks all role effects`, (t) => {
    const r = executeJob(t, kind, id, value); assert.equal(r.failed, true);
    assert.equal(r.effects.some((x) => x.startsWith("role-") || x.startsWith("operation:")), false);
  });
  for (const options of [{ missingIdentity: true }, { failFetch: "CLIENT_ID" }, { failFetch: "PRIVATE_KEY" }, { failMint: true }, { wrongPolicyApp: true }, { emptyFetch: "CLIENT_ID" }, { emptyFetch: "PRIVATE_KEY" }, { emptyFetch: "BOTH" }, { apiFailure: true }]) test(`${kind}/${id}: ${JSON.stringify(options)} fails closed and clears fetched keys`, (t) => {
    const r = executeJob(t, kind, id, "true", options); assert.equal(r.failed, true);
    assert.equal(r.effects.some((x) => x.startsWith("role-") || x.startsWith("operation:")), false);
    assert.equal(r.state.MAINTENANCE_POLICY_APP_CLIENT_ID || "", ""); assert.equal(r.state.MAINTENANCE_POLICY_APP_PRIVATE_KEY || "", "");
  });
}
for (const kind of ["branch", "runner"]) {
  test(`${kind}: manual report skips every reader effect even without identity`, (t) => {
    const r = executeJob(t, kind, "report", "unknown", { manual: true, missingIdentity: true });
    assert.equal(r.failed, false); assert.deepEqual(r.calls, []);
    assert.equal(r.effects.some((x) => x.startsWith("policy-")), false); assert.equal(r.effects.at(-1), "operation:0");
  });
  test(`${kind}: manual true is denied before any reader or role effect`, (t) => {
    const r = executeJob(t, kind, "report", "true", { manual: true, input: true });
    assert.equal(r.failed, true); assert.deepEqual(r.effects, []); assert.deepEqual(r.calls, []);
  });
  test(`${kind}: fixture catches failure-only clearing regression`, (t) => {
    const job = loadWorkflow(kind).jobs.report;
    job.steps.find((s) => s.id === "clear_policy").if = "success() && steps.policy_admission.outputs.scheduled == 'true'";
    const r = executeJob(t, kind, "report", "true", { failFetch: "PRIVATE_KEY" }, job);
    assert.equal(r.state.MAINTENANCE_POLICY_APP_CLIENT_ID, "fixture-client", "mutation must expose the uncleared prior fetch");
  });
  test(`${kind}: fixture catches role fetch moved before current policy`, (t) => {
    const job = loadWorkflow(kind).jobs.report;
    const fetch = job.steps.find((s) => s.with?.["secret-name"] === `${kind.toUpperCase()}_REPORT_APP_PRIVATE_KEY`);
    fetch.if = "always()";
    const r = executeJob(t, kind, "report", "unknown", {}, job);
    assert.equal(r.effects.includes("role-fetch"), true, "mutation must violate the key retrieval boundary");
  });
}
