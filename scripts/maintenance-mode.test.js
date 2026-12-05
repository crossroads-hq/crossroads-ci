// Fixture-only tests: no GitHub credentials, API calls, or cleanup execution.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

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

for (const [kind, variable, writePermissions] of [
  ["branch", "BRANCH_CLEANUP_APPLY", ["permission-contents"]],
  ["runner", "RUNNER_CLEANUP_APPLY", ["permission-administration", "permission-organization-self-hosted-runners"]],
]) {
  const file = path.join(ROOT, ".github", "workflows", `${kind}-cleanup.yml`);
  const workflow = JSON.parse(execFileSync("ruby", ["-ryaml", "-rjson", "-e",
    "puts JSON.generate(YAML.safe_load(File.read(ARGV[0])))", file], { encoding: "utf8" }));

  function authorizationStep() {
    const job = workflow.jobs.authorize;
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
    });
  }

  test(`${kind}: authorization completes before access to credentials or token creation`, () => {
    const step = authorizationStep();
    const authorize = workflow.jobs.authorize;
    const clean = workflow.jobs.clean;
    const triggers = workflow.true; // Ruby YAML 1.1 parses `on` as a boolean key.
    assert.equal(triggers.workflow_dispatch.inputs.apply.type, "boolean");
    assert.equal(triggers.workflow_dispatch.inputs.apply.default, false);
    assert.deepEqual(triggers.schedule, [{ cron: kind === "branch" ? "0 6 * * 0" : "30 6 * * 0" }]);
    assert.equal(authorize.environment, undefined);
    assert.equal(authorize.if, "github.ref == 'refs/heads/main'");
    assert.equal(authorize.outputs.apply, "${{ steps.mode.outputs.apply }}");
    assert.equal(step.env.DISPATCH_APPLY, "${{ github.event_name == 'workflow_dispatch' && toJSON(inputs.apply) || 'null' }}");
    assert.equal(step.env.SCHEDULE_APPLY, `\u0024{{ vars.${variable} }}`);
    assert.equal(JSON.stringify(authorize).includes("secrets."), false);
    assert.equal(JSON.stringify(authorize).includes("create-github-app-token"), false);
    assert.equal(clean.needs, "authorize");
    assert.equal(clean.if, "github.ref == 'refs/heads/main'"); // implicit success() blocks failed authorization
    assert.equal(clean.environment, "maintenance-apps");
    assert.equal(clean["continue-on-error"], undefined);
    const credsIndex = clean.steps.findIndex((s) => s.id === "creds");
    const tokenIndex = clean.steps.findIndex((s) => s.id === "cleaner-token");
    assert.ok(credsIndex >= 0 && tokenIndex > credsIndex);
    const token = clean.steps[tokenIndex];
    assert.equal(token.if, "steps.creds.outputs.configured == 'true'");
    for (const permission of writePermissions) {
      assert.equal(token.with[permission], "${{ needs.authorize.outputs.apply == '1' && 'write' || 'read' }}");
    }
    assert.equal(clean.steps[credsIndex].env.APPLY_ENABLED, "${{ needs.authorize.outputs.apply == '1' }}");
    const cleanup = clean.steps.find((s) => s.env?.GH_TOKEN);
    assert.ok(clean.steps.indexOf(cleanup) > tokenIndex);
    assert.equal(cleanup.if, "steps.creds.outputs.configured == 'true'");
    assert.equal(cleanup.env.APPLY, "${{ needs.authorize.outputs.apply }}");
  });
}
