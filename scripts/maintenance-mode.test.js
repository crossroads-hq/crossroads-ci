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
    assert.equal(authorize.permissions, undefined, "initial authorization remains OIDC-free");
    assert.equal(JSON.stringify(authorize).includes("Infisical/"), false);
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
      assert.deepEqual(job.permissions, { contents: "read", "id-token": "write" }, "role jobs use the isolated policy reader; initial authorization stays OIDC-free");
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
      assert.deepEqual([...new Set(secretRefs)].sort(), id === "report" ? [] : [`${app}_APP_CLIENT_ID`, `${app}_APP_PRIVATE_KEY`]);
      const credentialContext = id === "report" ? "env" : "secrets";
      const credsIndex = job.steps.findIndex((s) => s.id === "creds");
      const tokenIndex = job.steps.findIndex((s) => s.id === (id === "report" ? "report-token" : "cleaner-token"));
      assert.ok(credsIndex >= 0 && tokenIndex > credsIndex);
      const fetches = job.steps.filter((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`));
      const roleGate = id === "report" ? "steps.policy_admission.outputs.manual == 'true' || steps.current_policy.outputs.authorized == 'true'" : "steps.current_policy.outputs.authorized == 'true'";
      const tokenGate = "steps.creds.outputs.configured == 'true' && (" + roleGate + ")";
      if (id === "report") {
        assert.equal(fetches.length, 2, "fetch only the matching App pair");
        for (const [index, suffix] of ["CLIENT_ID", "PRIVATE_KEY"].entries()) {
          const fetch = fetches[index];
          assert.equal(fetch.uses, "Infisical/secrets-action@d2e351f16c6ca20d17c85e6c992e04bdeb64e87d");
          assert.equal(fetch.if, roleGate, "retrieval requires current policy or the manual report boundary");
          assert.equal(fetch["continue-on-error"], undefined, "retrieval failure must block minting");
          assert.ok(job.steps.indexOf(fetch) < credsIndex);
          assert.deepEqual(fetch.with, {
            method: "oidc", "identity-id": "${{ vars.INFISICAL_IDENTITY_ID }}",
            "oidc-audience": "https://app.infisical.com", domain: "https://app.infisical.com",
            "project-slug": `crossroads-ci-${kind}-report`, "env-slug": "prod", "secret-path": "/",
            "secret-name": `${app}_APP_${suffix}`, "include-imports": false, recursive: false, "export-type": "env",
          }); // No static auth, imports, broad fetch, or project fallback.
        }
      } else {
        assert.equal(fetches.length, 0, "do not change scheduled credential delivery");
      }
      const creds = job.steps[credsIndex];
      assert.deepEqual(creds.env, {
        CLIENT_ID_SET: `\u0024{{ ${credentialContext}.${app}_APP_CLIENT_ID != '' }}`,
        KEY_SET: `\u0024{{ ${credentialContext}.${app}_APP_PRIVATE_KEY != '' }}`,
      });
      const token = job.steps[tokenIndex];
      assert.equal(token.if, tokenGate);
      assert.equal(token.uses, "actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc");
      assert.deepEqual(token.with, {
        "client-id": `\u0024{{ ${credentialContext}.${app}_APP_CLIENT_ID }}`,
        "private-key": `\u0024{{ ${credentialContext}.${app}_APP_PRIVATE_KEY }}`,
        owner: "${{ github.repository_owner }}",
        ...Object.fromEntries(writePermissions.map((p) => [p, id === "report" ? "read" : "write"])),
        ...(kind === "branch" ? { "permission-pull-requests": "read" } : {}),
        "permission-metadata": "read",
      }); // No repository-only token scope, write fallback or skipped post-job revocation.
      const cleanup = job.steps.find((s) => s.env?.APPLY);
      assert.ok(job.steps.indexOf(cleanup) > tokenIndex);
      if (id === "report") {
        const clear = job.steps[job.steps.indexOf(cleanup) - 1];
        assert.equal(clear.if, "always()", "clear inherited keys after failed retrieval or minting too");
        assert.ok(job.steps.indexOf(clear) > tokenIndex);
        assert.match(clear.name, /^Clear fetched report App credentials/);
      }
      assert.equal(cleanup.if, tokenGate);
      assert.equal(cleanup.env.GH_TOKEN, `\u0024{{ steps.${token.id}.outputs.token }}`);
      assert.equal(cleanup.env.APPLY, mode);
      assert.equal(cleanup.run, `bash scripts/clean-${kind === "branch" ? "branches" : "runners"}.sh`);
      const checkout = job.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
      assert.equal(checkout.uses, "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1");
      assert.deepEqual(checkout.with, { "persist-credentials": false });
    }
  }

  test(`${kind}: exact routing isolates report keys and preserves scheduled credentials`, () => assertBoundary(workflow));

  test(`${kind}: clears inherited App credentials before repository reporting code`, (t) => {
    const job = workflow.jobs.report;
    const reportIndex = job.steps.findIndex((s) => s.env?.APPLY);
    const clear = job.steps[reportIndex - 1];
    assert.equal(clear.if, "always()");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maintenance-clear-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const output = path.join(dir, "env");
    const r = spawnSync("bash", ["-e", "-o", "pipefail", "-c", clear.run], {
      encoding: "utf8", env: { PATH: process.env.PATH, GITHUB_ENV: output,
        [`${prefix}_REPORT_APP_CLIENT_ID`]: "fixture-client", [`${prefix}_REPORT_APP_PRIVATE_KEY`]: "fixture-key" },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout + r.stderr, "", "do not log credential values");
    assert.equal(fs.readFileSync(output, "utf8"), `${prefix}_REPORT_APP_CLIENT_ID=\n${prefix}_REPORT_APP_PRIVATE_KEY=\n`);
  });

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
    ["report references destructive key", (w) => { w.jobs.report.steps.find((s) => s.id === "report-token").with["private-key"] = `\u0024{{ secrets.${prefix}_CLEANER_APP_PRIVATE_KEY }}`; }],
    ["write key hidden in job env", (w) => { w.jobs.report.env = { KEY: `\u0024{{ secrets.${prefix}_CLEANER_APP_PRIVATE_KEY }}` }; }],
    ["report token asks for write", (w) => { w.jobs.report.steps.find((s) => s.id === "report-token").with[writePermissions[0]] = "write"; }],
    ["report uses write fallback", (w) => { w.jobs.report.steps.find((s) => s.id === "report-token").with["client-id"] = `\u0024{{ secrets.${prefix}_REPORT_APP_CLIENT_ID || secrets.${prefix}_CLEANER_APP_CLIENT_ID }}`; }],
    ["report uses repository token fallback", (w) => { w.jobs.report.steps.find((s) => s.env?.APPLY).env.GH_TOKEN = "${{ steps.report-token.outputs.token || github.token }}"; }],
    ["report applies cleanup", (w) => { w.jobs.report.steps.find((s) => s.env?.APPLY).env.APPLY = "1"; }],
    ["OIDC exposed to authorization", (w) => { w.jobs.authorize.permissions = { "id-token": "write" }; }],
    ["scheduled repository token widened", (w) => { w.jobs.clean.permissions.contents = "write"; }],
    ["report OIDC disabled", (w) => { delete w.jobs.report.permissions["id-token"]; }],
    ["fetch crosses project boundary", (w) => { w.jobs.report.steps.find((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`)).with["project-slug"] = "shared-scheduled-credentials"; }],
    ["fetch uses static bootstrap auth", (w) => { w.jobs.report.steps.find((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`)).with.method = "universal"; }],
    ["fetch includes imports", (w) => { w.jobs.report.steps.find((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`)).with["include-imports"] = true; }],
    ["fetch recurses", (w) => { w.jobs.report.steps.find((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`)).with.recursive = true; }],
    ["fetch broadens to all secret names", (w) => { delete w.jobs.report.steps.find((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`)).with["secret-name"]; }],
    ["fetch failure ignored", (w) => { w.jobs.report.steps.find((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`))["continue-on-error"] = true; }],
    ["fetch skips after prior success", (w) => { w.jobs.report.steps.find((s) => s.with?.["secret-name"]?.startsWith(`${prefix}_REPORT_APP_`)).if = "failure()"; }],
    ["credential clearing skipped after failure", (w) => { w.jobs.report.steps.find((s) => s.name?.startsWith("Clear fetched report")).if = "success()"; }],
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
