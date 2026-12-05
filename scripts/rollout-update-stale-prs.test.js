const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function prepare(t, { firstInstall = false, legacy = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "updater-prepare-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  // All external commands are harmless fixtures. No real credentials or browser.
  fs.writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env node
const a = process.argv.slice(2);
const q = a[a.indexOf("--jq") + 1] || "";
if (a[0] === "auth") process.exit(0);
if (a[0] === "run") process.exit(0);
if (a[0] === "secret" && a[1] === "list") {
  if (a.includes("--env")) console.log("PR_UPDATER_APP_CLIENT_ID\\nPR_UPDATER_APP_PRIVATE_KEY");
  else if (process.env.UPDATER_TEST_LEGACY === "true") console.log("PR_UPDATER_APP_PRIVATE_KEY");
  process.exit(0);
}
if (a[0] !== "api") process.exit(90);
const e = a.find(x => ["repos/", "orgs/", "apps/"].some(prefix => x.startsWith(prefix))) || "";
if (a.includes("-X")) process.exit(0);
if (e === "repos/crossroads-hq/demo") console.log(42);
else if (e === "orgs/crossroads-hq/installations") console.log(q.includes(".permissions") ? "write\\twrite\\twrite" : "123");
else if (e.endsWith("/environments/pr-updater")) console.log("true\\tfalse");
else if (e.endsWith("/deployment-branch-policies")) {
  if (!q.includes("select")) console.log("main");
}
else if (e.includes("/actions/secrets/")) {
  if (process.env.UPDATER_TEST_LEGACY === "true") console.log("demo");
}
else if (e.endsWith("/commits/main")) console.log("a".repeat(40));
else process.exit(91);
`, { mode: 0o755 });
  for (const command of ["open", "xdg-open", "wslview", "explorer.exe"]) {
    fs.writeFileSync(path.join(bin, command), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  }
  const r = spawnSync("bash", [path.join(__dirname, "rollout-update-stale-prs.sh"), "demo", ...(firstInstall ? ["--new-install"] : [])], {
    encoding: "utf8",
    input: "\n\ny\ny\n",
    env: { PATH: bin + path.delimiter + process.env.PATH, ENV_FILE: path.join(dir, ".env"), UPDATER_TEST_LEGACY: String(legacy) },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}
test("prepared environments never declare the whole key migration complete", (t) => {
  const r = prepare(t);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /Setup complete/);
  assert.match(r.out, /Migration pending/);
  assert.match(r.out, /complete-pr-updater-migration\.js/);
});
test("pending preparation lists each detected legacy cleanup action", (t) => {
  const r = prepare(t, { legacy: true });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /delete the repository-level secret PR_UPDATER_APP_PRIVATE_KEY/);
  assert.match(r.out, /remove demo from the visibility of org secret PR_UPDATER_APP_PRIVATE_KEY/);
});
test("first installation has its own preparation guidance without a migration completion claim", (t) => {
  const r = prepare(t, { firstInstall: true });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /First-install preparation/);
  assert.doesNotMatch(r.out, /revoke every legacy key/);
  assert.doesNotMatch(r.out, /Migration complete|Setup complete/);
});
test("detected legacy copies keep a first-install request on the migration path", (t) => {
  const r = prepare(t, { firstInstall: true, legacy: true });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Migration pending/);
  assert.match(r.out, /complete-pr-updater-migration\.js/);
  assert.doesNotMatch(r.out, /First-install preparation complete/);
});
