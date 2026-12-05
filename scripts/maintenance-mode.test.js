// Fixture-only tests: no GitHub credentials, API calls, or cleanup execution.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const cases = [
  { name: "ordinary writer cannot request manual deletion", event: "workflow_dispatch", input: "true", scheduled: "true", want: null },
  { name: "manual report ignores scheduled deletion opt-in", event: "workflow_dispatch", input: "false", scheduled: "true", want: "0" },
  { name: "manual report works before scheduled setup", event: "workflow_dispatch", input: "false", scheduled: "", want: "0" },
  { name: "manual report ignores malformed scheduled configuration", event: "workflow_dispatch", input: "false", scheduled: "unknown", want: "0" },
  { name: "manual deletion is denied even with the schedule off", event: "workflow_dispatch", input: "true", scheduled: "false", want: null },
  { name: "missing manual input is unknown", event: "workflow_dispatch", input: "", scheduled: "true", want: null },
  { name: "null manual input is unknown", event: "workflow_dispatch", input: "null", scheduled: "true", want: null },
  { name: "string false is not a boolean authorization", event: "workflow_dispatch", input: '\"false\"', scheduled: "true", want: null },
  { name: "malformed manual input is denied", event: "workflow_dispatch", input: "anything", scheduled: "true", want: null },
  { name: "scheduled deletion retains explicit opt-in", event: "schedule", input: "null", scheduled: "true", want: "1" },
  { name: "schedule remains report-only when disabled", event: "schedule", input: "null", scheduled: "false", want: "0" },
  { name: "schedule remains report-only when unset", event: "schedule", input: "null", scheduled: "", want: "0" },
  { name: "unknown scheduled authorization is denied", event: "schedule", input: "null", scheduled: "TRUE", want: null },
  { name: "schedule cannot carry a manual apply request", event: "schedule", input: "true", scheduled: "true", want: null },
  { name: "unknown event cannot authorize deletion", event: "repository_dispatch", input: "false", scheduled: "true", want: null },
  { name: "missing event cannot authorize deletion", event: "", input: "false", scheduled: "true", want: null },
  { name: "non-main dispatch is denied", event: "workflow_dispatch", input: "false", scheduled: "true", ref: "refs/heads/topic", want: null },
  { name: "missing ref is denied", event: "schedule", input: "null", scheduled: "true", ref: "", want: null },
];

function loadWorkflow(file) {
  return JSON.parse(execFileSync("ruby", ["-ryaml", "-rjson", "-e",
    "puts JSON.generate(YAML.safe_load(File.read(ARGV[0])))", file], { encoding: "utf8" }));
}

// Evaluate the actual admission expressions with explicit job status. This is
// fixture-only; no workflows, tokens or cleanup operations are dispatched.
function admitted(job, { mode = "0", event = "workflow_dispatch", result = "success", ref = "refs/heads/main" } = {}) {
  const expression = job.if.replace(/^\$\{\{\s*|\s*\}\}$/g, "");
  const allowed = vm.runInNewContext(expression, {
    github: { ref, event_name: event },
    needs: { authorize: { result, outputs: { apply: mode } } },
    success: () => result === "success", always: () => true,
  });
  // An expression without a status function has the implicit success() check.
  return Boolean(allowed) && (/\b(success|always|failure|cancelled)\(/.test(expression) || result === "success");
}

function runCredentials(job, client, key, dir) {
  const output = path.join(dir, "output");
  const summary = path.join(dir, "summary");
  const step = job.steps.find((s) => s.id === "creds");
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", step.run], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, CLIENT_ID_SET: String(client), KEY_SET: String(key),
      GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary },
  });
  return { ...result, emitted: fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "" };
}

for (const [kind, variable, writePermissions] of [
  ["branch", "BRANCH_CLEANUP_APPLY", ["permission-contents"]],
  ["runner", "RUNNER_CLEANUP_APPLY", ["permission-administration", "permission-organization-self-hosted-runners"]],
]) {
  const file = path.join(ROOT, ".github", "workflows", `${kind}-cleanup.yml`);
  const workflow = loadWorkflow(file);
  const prefix = kind.toUpperCase();

  function authorizationStep(w = workflow) {
    const job = w.jobs.authorize;
    assert.ok(job, "cleanup must select an authorized mode before entering the credential job");
    const step = job.steps.find((s) => s.id === "mode");
    assert.ok(step?.run, "authorization must execute the mode policy");
    return step;
  }

  for (const c of cases) {
    test(`${kind}: ${c.name}`, (t) => {
      const step = authorizationStep();
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maintenance-mode-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      const output = path.join(dir, "output");
      const r = spawnSync("bash", ["-e", "-o", "pipefail", "-c", step.run], {
        cwd: ROOT,
        encoding: "utf8",
        env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_ACTOR: "ordinary-writer",
          GITHUB_EVENT_NAME: c.event, GITHUB_REF: c.ref ?? "refs/heads/main",
          DISPATCH_APPLY: c.input, SCHEDULE_APPLY: c.scheduled },
      });
      const emitted = fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "";
      assert.equal(r.status, c.want === null ? 1 : 0, r.stdout + r.stderr);
      assert.equal(emitted, c.want === null ? "" : `apply=${c.want}\n`);
      if (c.want !== null) {
        assert.equal(admitted(workflow.jobs.report, { mode: c.want, event: c.event }), c.want === "0");
        assert.equal(admitted(workflow.jobs.clean, { mode: c.want, event: c.event }), c.want === "1");
      }
    });
  }

  function assertBoundary(w) {
    const step = authorizationStep(w);
    const authorize = w.jobs.authorize;
    const triggers = w.true; // Ruby YAML 1.1 parses `on` as a boolean key.
    assert.deepEqual(Object.keys(w.jobs).sort(), ["authorize", "clean", "report"]);
    assert.equal(triggers.workflow_dispatch.inputs.apply.type, "boolean");
    assert.equal(triggers.workflow_dispatch.inputs.apply.default, false);
    assert.deepEqual(triggers.schedule, [{ cron: kind === "branch" ? "0 6 * * 0" : "30 6 * * 0" }]);
    assert.deepEqual(w.concurrency, { group: `${kind}-cleanup`, "cancel-in-progress": false });
    assert.equal(authorize.environment, undefined);
    assert.equal(authorize.if, "github.ref == 'refs/heads/main'");
    assert.equal(authorize.outputs.apply, "${{ steps.mode.outputs.apply }}");
    assert.equal(step.env.DISPATCH_APPLY, "${{ github.event_name == 'workflow_dispatch' && toJSON(inputs.apply) || 'null' }}");
    assert.equal(step.env.SCHEDULE_APPLY, `\u0024{{ vars.${variable} }}`);
    assert.equal(JSON.stringify(authorize).includes("secrets."), false);
    assert.equal(JSON.stringify(authorize).includes("create-github-app-token"), false);
    assert.deepEqual(w.permissions, { contents: "read" });

    for (const [id, mode, app, environment] of [
      ["report", "0", `${prefix}_REPORT`, `maintenance-${kind}-report`],
      ["clean", "1", `${prefix}_CLEANER`, "maintenance-apps"],
    ]) {
      const job = w.jobs[id];
      assert.equal(job.needs, "authorize", "credentials require successful authorization");
      assert.equal(job.environment, environment);
      assert.equal(job["continue-on-error"], undefined);
      assert.equal(job.permissions, undefined, "retain read-only GITHUB_TOKEN");
      assert.equal(job.env, undefined, "scope credentials to the token action");
      assert.equal(job["runs-on"], "ubuntu-latest");
      assert.equal(job["timeout-minutes"], kind === "branch" ? 20 : 15);
      for (const event of ["workflow_dispatch", "schedule", "repository_dispatch"]) {
        for (const output of ["0", "1", "", "unknown", "false", "true"]) {
          const expected = output === mode && (id === "report" || event === "schedule");
          assert.equal(admitted(job, { mode: output, event }), expected, `${id}: ${event}/${output}`);
          for (const result of ["failure", "cancelled", "skipped"]) {
            assert.equal(admitted(job, { mode: output, event, result }), false);
          }
          assert.equal(admitted(job, { mode: output, event, ref: "refs/heads/topic" }), false);
        }
      }
      const secretRefs = [...JSON.stringify(job).matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
      assert.deepEqual([...new Set(secretRefs)].sort(), [`${app}_APP_CLIENT_ID`, `${app}_APP_PRIVATE_KEY`]);
      const credsIndex = job.steps.findIndex((s) => s.id === "creds");
      const tokenIndex = job.steps.findIndex((s) => s.uses?.startsWith("actions/create-github-app-token@"));
      assert.ok(credsIndex >= 0 && tokenIndex > credsIndex);
      const creds = job.steps[credsIndex];
      assert.deepEqual(creds.env, {
        CLIENT_ID_SET: `\u0024{{ secrets.${app}_APP_CLIENT_ID != '' }}`,
        KEY_SET: `\u0024{{ secrets.${app}_APP_PRIVATE_KEY != '' }}`,
      });
      const token = job.steps[tokenIndex];
      assert.equal(token.if, "steps.creds.outputs.configured == 'true'");
      assert.equal(token.uses, "actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc");
      assert.deepEqual(token.with, {
        "client-id": `\u0024{{ secrets.${app}_APP_CLIENT_ID }}`,
        "private-key": `\u0024{{ secrets.${app}_APP_PRIVATE_KEY }}`,
        owner: "${{ github.repository_owner }}",
        ...Object.fromEntries(writePermissions.map((p) => [p, id === "report" ? "read" : "write"])),
        ...(kind === "branch" ? { "permission-pull-requests": "read" } : {}),
        "permission-metadata": "read",
      }); // No repository-only token scope, write fallback or skipped post-job revocation.
      const cleanup = job.steps.find((s) => s.env?.GH_TOKEN);
      assert.ok(job.steps.indexOf(cleanup) > tokenIndex);
      assert.equal(cleanup.if, "steps.creds.outputs.configured == 'true'");
      assert.equal(cleanup.env.GH_TOKEN, `\u0024{{ steps.${token.id}.outputs.token }}`);
      assert.equal(cleanup.env.APPLY, mode);
      assert.equal(cleanup.run, `bash scripts/clean-${kind === "branch" ? "branches" : "runners"}.sh`);
      const checkout = job.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
      assert.equal(checkout.uses, "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1");
      assert.deepEqual(checkout.with, { "persist-credentials": false });
    }
  }

  test(`${kind}: exact routing isolates report keys and preserves scheduled credentials`, () => assertBoundary(workflow));

  for (const id of ["report", "clean"]) {
    for (const [client, key] of [[true, true], [false, false], [true, false], [false, true]]) {
      test(`${kind}: ${id} credential presence ${client}/${key} fails closed unless complete`, (t) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maintenance-creds-"));
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
        const r = runCredentials(workflow.jobs[id], client, key, dir);
        assert.equal(r.status, client && key ? 0 : 1, r.stdout + r.stderr);
        assert.equal(r.emitted, client && key ? "configured=true\n" : "");
      });
    }
  }

  // Deliberate mutations in temporary workflow copies prove the fixtures reject
  // plausible regressions at the admission, credential and token boundaries.
  const mutations = [
    ["missing authorization dependency", (w) => { delete w.jobs.report.needs; }],
    ["unknown report mode admitted", (w) => { w.jobs.report.if = w.jobs.report.if.replace("== '0'", "!= '1'"); }],
    ["manual write path admitted", (w) => { w.jobs.clean.if = w.jobs.clean.if.replace("github.event_name == 'schedule'", "true"); }],
    ["failed authorization admitted", (w) => { w.jobs.report.if = "always() && needs.authorize.outputs.apply == '0' && github.ref == 'refs/heads/main'"; }],
    ["report receives shared environment", (w) => { w.jobs.report.environment = "maintenance-apps"; }],
    ["report references destructive key", (w) => { w.jobs.report.steps.find((s) => s.with?.["private-key"]).with["private-key"] = `\u0024{{ secrets.${prefix}_CLEANER_APP_PRIVATE_KEY }}`; }],
    ["write key hidden in job env", (w) => { w.jobs.report.env = { KEY: `\u0024{{ secrets.${prefix}_CLEANER_APP_PRIVATE_KEY }}` }; }],
    ["report token asks for write", (w) => { w.jobs.report.steps.find((s) => s.with?.["private-key"]).with[writePermissions[0]] = "write"; }],
    ["report uses write fallback", (w) => { w.jobs.report.steps.find((s) => s.with?.["client-id"]).with["client-id"] = `\u0024{{ secrets.${prefix}_REPORT_APP_CLIENT_ID || secrets.${prefix}_CLEANER_APP_CLIENT_ID }}`; }],
    ["report uses repository token fallback", (w) => { w.jobs.report.steps.find((s) => s.env?.GH_TOKEN).env.GH_TOKEN = "${{ steps.report-token.outputs.token || github.token }}"; }],
    ["report applies cleanup", (w) => { w.jobs.report.steps.find((s) => s.env?.APPLY).env.APPLY = "1"; }],
    ["schedule cron silently changes", (w) => { w.true.schedule[0].cron = "0 0 * * *"; }],
  ];
  for (const [name, mutate] of mutations) {
    test(`${kind}: rejects temporary-copy mutation: ${name}`, (t) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maintenance-mutation-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      const copy = JSON.parse(JSON.stringify(workflow));
      assertBoundary(copy); // Baseline must pass before the mutation is meaningful.
      mutate(copy);
      const temporary = path.join(dir, "cleanup.yml");
      fs.writeFileSync(temporary, JSON.stringify(copy)); // JSON is valid YAML.
      assert.throws(() => assertBoundary(loadWorkflow(temporary)), assert.AssertionError);
    });
  }
  test(`${kind}: rejects green credential skip in a temporary workflow copy`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maintenance-mutation-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const copy = JSON.parse(JSON.stringify(workflow));
    const creds = copy.jobs.report.steps.find((s) => s.id === "creds");
    assert.match(creds.run, /exit 1/);
    creds.run = creds.run.replace("exit 1", "exit 0");
    const temporary = path.join(dir, "cleanup.yml");
    fs.writeFileSync(temporary, JSON.stringify(copy));
    assert.throws(() => {
      assert.equal(runCredentials(loadWorkflow(temporary).jobs.report, false, false, dir).status, 1);
    }, assert.AssertionError);
  });
}
