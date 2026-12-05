// Fixture-only wizard execution: every GitHub/browser command is a local stub.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "rollout-app-key-environments.sh");
function runWizard(t, { app, interactive = false, saved = false, confirm = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maintenance-wizard-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const log = path.join(dir, "calls.jsonl");
  const envFile = path.join(dir, ".env");
  if (saved) fs.writeFileSync(envFile, `APP=${app}\n`);
  fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const a = process.argv.slice(2);
fs.appendFileSync(process.env.WIZARD_CALLS, JSON.stringify(a) + "\\n");
if (a[0] === "auth" && a[1] === "status") process.exit(0);
if (a[0] === "secret" && a[1] === "list") {
  if (a.includes("--env")) console.log("FLEET_AUDIT_APP_CLIENT_ID\\nFLEET_AUDIT_APP_PRIVATE_KEY\\nBRANCH_CLEANER_APP_CLIENT_ID\\nBRANCH_CLEANER_APP_PRIVATE_KEY\\nRUNNER_CLEANER_APP_CLIENT_ID\\nRUNNER_CLEANER_APP_PRIVATE_KEY");
  process.exit(0);
}
if (a[0] === "api") {
  const endpoint = a.find((arg) => arg.startsWith("repos/")) || "";
  if (a.includes("-X")) {
    if (a[a.indexOf("-X") + 1] === "PUT" && endpoint.endsWith("/environments/maintenance-apps")) process.exit(0);
    process.exit(92); // Unexpected writes are always a fixture failure.
  }
  if (endpoint.includes("/contents/.github/workflows/")) console.log(Buffer.from("jobs:\\n  clean:\\n    environment: maintenance-apps\\n").toString("base64"));
  else if (endpoint.endsWith("/environments/maintenance-apps")) console.log("true\\tfalse");
  else if (endpoint.endsWith("/deployment-branch-policies")) {
    if (!a[a.indexOf("--jq") + 1].includes("select")) console.log("main");
  } else process.exit(93);
  process.exit(0);
}
if (a[0] === "run" && a[1] === "list") {
  console.log(fs.existsSync(process.env.WIZARD_STATE) ? fs.readFileSync(process.env.WIZARD_STATE, "utf8") : "1");
  process.exit(0);
}
if (a[0] === "workflow" && a[1] === "run") {
  const before = fs.existsSync(process.env.WIZARD_STATE) ? Number(fs.readFileSync(process.env.WIZARD_STATE, "utf8")) : 1;
  fs.writeFileSync(process.env.WIZARD_STATE, String(before + 1));
  process.exit(0);
}
if (a[0] === "run" && a[1] === "watch") process.exit(0);
process.exit(94);
`, { mode: 0o755 });
  for (const command of ["open", "xdg-open", "wslview", "explorer.exe", "sleep"]) {
    fs.writeFileSync(path.join(bin, command), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  }
  const input = "\n" + (interactive ? `${saved ? "" : app}\n` : "") + "\n" + (confirm ? "y\n" : "n\n").repeat(12);
  const r = spawnSync("bash", [SCRIPT, ...(interactive ? [] : [app])], {
    cwd: dir, encoding: "utf8", input, timeout: 10000,
    env: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, ENV_FILE: envFile,
      WIZARD_CALLS: log, WIZARD_STATE: path.join(dir, "run-id") },
  });
  assert.ifError(r.error);
  const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse) : [];
  return { code: r.status, out: r.stdout + r.stderr, calls };
}

for (const app of ["branch-cleaner", "runner-cleaner"]) {
  for (const selection of ["argument", "interactive", "saved"]) {
    test(`${app} ${selection}: refuses migration before any GitHub access or credential stage`, (t) => {
      const r = runWizard(t, { app, interactive: selection !== "argument", saved: selection === "saved" });
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /manual cleanup reports do not verify scheduled cleaner keys/i);
      assert.match(r.out, /separate acceptance plan/i);
      assert.deepEqual(r.calls, [], "refusal must precede credential checks, writes and workflow dispatch");
      assert.doesNotMatch(r.out, /Stage [2-5]\/|Setup complete|the run succeeded/);
    });
  }
}

test("fleet-audit retains its supported migration and verifies only the audit workflow", (t) => {
  const r = runWizard(t, { app: "fleet-audit" });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Setup complete/);
  assert.deepEqual(r.calls.filter((a) => a[0] === "workflow"), [
    ["workflow", "run", "fleet-drift-audit.yml", "--repo", "crossroads-hq/crossroads-ci", "--ref", "main"],
    ["workflow", "run", "fleet-drift-audit.yml", "--repo", "crossroads-hq/crossroads-ci", "--ref", "main"],
  ]);
  assert.equal(r.calls.some((a) => a.includes("branch-cleanup.yml") || a.includes("runner-cleanup.yml")), false);
});

test("fleet-audit can still stop before configuration without making a write or dispatch", (t) => {
  const r = runWizard(t, { app: "fleet-audit", confirm: false });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Nothing changed/);
  assert.equal(r.calls.some((a) => a.includes("-X") || a[0] === "workflow" || a[1] === "set" || a[1] === "delete"), false);
});
