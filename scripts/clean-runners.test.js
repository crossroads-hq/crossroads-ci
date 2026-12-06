// Tests for clean-runners.sh, against a stub `gh` that answers from a fixture
// map and records every DELETE. Run with:
//
//   node --test scripts/clean-runners.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "clean-runners.sh");
const STUB = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const fixture = JSON.parse(fs.readFileSync(process.env.FIXTURE, "utf8"));
const unexpected = () => {
  fs.appendFileSync(process.env.UNEXPECTED_LOG, JSON.stringify(args) + "\\n");
  process.exit(99);
};
if (args.length === 4 && args[0] === "api" && args[1] === "--paginate" && args[2] === "--slurp") {
  const endpoint = args[3];
  if (!Object.hasOwn(fixture.responses, endpoint)) unexpected();
  if (Object.hasOwn(fixture.failures, endpoint)) {
    process.stdout.write(fixture.failures[endpoint]);
    process.exit(1);
  }
  process.stdout.write(Object.hasOwn(fixture.raw, endpoint)
    ? fixture.raw[endpoint] : JSON.stringify(fixture.responses[endpoint]));
} else if (args.length === 5 && args[0] === "api" && args[1] === "-X" && args[2] === "DELETE" && args[4] === "--silent") {
  const endpoint = args[3];
  if (!JSON.parse(process.env.ALLOWED_DELETES).includes(endpoint)) unexpected();
  fs.appendFileSync(process.env.DELETE_LOG, endpoint + "\\n");
} else unexpected();
`;

const runner = (id, name, status, busy = false) => ({ id, name, status, busy, labels: [{ name: "self-hosted" }, { name: "fast" }] });
const page = (...runners) => [{ total_count: runners.length, runners }];

function scratch(responses, { raw = {}, failures = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clean-runners-"));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const gh = path.join(dir, "gh");
  fs.writeFileSync(gh, STUB, { mode: 0o755 });
  const fixtureFile = path.join(dir, "fixture.json");
  fs.writeFileSync(fixtureFile, JSON.stringify({ responses, raw, failures }));
  const roster = path.join(dir, "repositories.txt");
  fs.writeFileSync(roster, "# comment\nfixture-owner/demo  full  main\n");
  const deleteLog = path.join(dir, "deletes.log");
  const unexpectedLog = path.join(dir, "unexpected.log");
  const run = (env = {}, allowedDeletes = []) => {
    fs.writeFileSync(deleteLog, "");
    fs.writeFileSync(unexpectedLog, "");
    const r = spawnSync("bash", [SCRIPT, roster], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH, GH: gh, GH_TOKEN: "fixture-token", FIXTURE: fixtureFile,
        DELETE_LOG: deleteLog, UNEXPECTED_LOG: unexpectedLog,
        ALLOWED_DELETES: JSON.stringify(allowedDeletes), ...env,
      },
    });
    assert.ifError(r.error);
    assert.strictEqual(fs.readFileSync(unexpectedLog, "utf8"), "", "unexpected GH call");
    const deletes = fs.readFileSync(deleteLog, "utf8").split("\n").filter(Boolean);
    return { code: r.status, out: r.stdout + r.stderr, deletes };
  };
  return { run };
}

const ORG = "orgs/fixture-owner/actions/runners?per_page=100";
const REPO = "repos/fixture-owner/demo/actions/runners?per_page=100";

test("dry run lists an offline runner and removes nothing", () => {
  const s = scratch({ [ORG]: page(runner(1, "ok", "online"), runner(2, "gone", "offline")), [REPO]: page() });
  const r = s.run();
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /would remove offline runner gone/);
  assert.deepStrictEqual(r.deletes, []);
});

test("APPLY=1 removes offline runners at the scope that owns them, once", () => {
  const s = scratch({
    [ORG]: page(runner(1, "ok", "online"), runner(2, "org-gone", "offline")),
    // The repository listing also shows the organization's runners.
    [REPO]: page(runner(1, "ok", "online"), runner(2, "org-gone", "offline"), runner(3, "repo-gone", "offline")),
  });
  const r = s.run({ APPLY: "1" }, [
    "orgs/fixture-owner/actions/runners/2",
    "repos/fixture-owner/demo/actions/runners/3",
  ]);
  assert.strictEqual(r.code, 0, r.out);
  assert.deepStrictEqual(r.deletes, [
    "orgs/fixture-owner/actions/runners/2",
    "repos/fixture-owner/demo/actions/runners/3",
  ]);
});

test("never removes a busy runner", () => {
  const s = scratch({ [ORG]: page(runner(1, "ok", "online"), runner(2, "busy", "offline", true)), [REPO]: page() });
  assert.deepStrictEqual(s.run({ APPLY: "1" }).deletes, []);
});

test("removes nothing from a scope where every runner is offline", () => {
  const s = scratch({ [ORG]: page(runner(1, "a", "offline"), runner(2, "b", "offline")), [REPO]: page() });
  const r = s.run({ APPLY: "1" });
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /the fleet looks down/);
  assert.deepStrictEqual(r.deletes, []);
});

test("an unreadable listing is an error and removes nothing there", () => {
  const s = scratch({ [ORG]: { message: "Resource not accessible" }, [REPO]: page(runner(3, "x", "online")) });
  const r = s.run({ APPLY: "1" });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, /cannot read the runner list in full/);
  assert.deepStrictEqual(r.deletes, []);
});

// These cases catch validation being removed or applied after classification.
// A malformed scope must fail before even its first valid candidate is removed.
const online = runner(1, "online", "online");
const offline = runner(2, "offline", "offline");
const complete = [online, offline];
const malformed = runner(3, "invalid", "offline");
const missing = (field) => {
  const item = { ...malformed };
  delete item[field];
  return item;
};
const invalidLists = [
  ["empty page envelope", []],
  ["object root", {}],
  ["unwrapped page", { total_count: 0, runners: [] }],
  ["null root", null],
  ["string root", "unknown"],
  ["null page", [null]],
  ["array page", [[]]],
  ["missing runners", [{ total_count: 0 }]],
  ["null runners", [{ total_count: 0, runners: null }]],
  ["object runners", [{ total_count: 0, runners: {} }]],
  ["missing count", [{ runners: [] }]],
  ...[null, "0", "unknown", true, -1, 0.5, 9007199254740992].map((total_count) => [
    `invalid count ${JSON.stringify(total_count)}`, [{ total_count, runners: [] }],
  ]),
  ["nonzero total without runners", [{ total_count: 1, runners: [] }]],
  ["zero total with runners", [{ total_count: 0, runners: complete }]],
  ["truncated listing", [{ total_count: 3, runners: complete }]],
  ["too many runners", [{ total_count: 1, runners: complete }]],
  ["inconsistent page totals", [{ total_count: 2, runners: [online] }, { total_count: 1, runners: [offline] }]],
  ["duplicate runner in a page", [{ total_count: 3, runners: [...complete, offline] }]],
  ["duplicate runner across pages", [{ total_count: 3, runners: complete }, { total_count: 3, runners: [offline] }]],
  ["duplicate empty pages", [{ total_count: 0, runners: [] }, { total_count: 0, runners: [] }]],
  ["unexpected empty page", [{ total_count: 2, runners: complete }, { total_count: 2, runners: [] }]],
  ["invalid later page", [{ total_count: 2, runners: complete }, {}]],
  ...[
    ...[null, [], "runner", 5].map((item) => [`nonobject ${JSON.stringify(item)}`, item]),
    ...["id", "name", "status", "busy", "labels"].map((field) => [`missing ${field}`, missing(field)]),
    ...[null, "3", 0, -3, 3.5, 9007199254740992].map((id) => [`id ${JSON.stringify(id)}`, { ...malformed, id }]),
    ...[null, "", 3].map((name) => [`name ${JSON.stringify(name)}`, { ...malformed, name }]),
    ...[null, "unknown", 3].map((status) => [`status ${JSON.stringify(status)}`, { ...malformed, status }]),
    ...[null, "false", 0].map((busy) => [`busy ${JSON.stringify(busy)}`, { ...malformed, busy }]),
    ...[null, {}, [null], ["label"], [{}], [{ name: null }], [{ name: "" }], [{ name: 3 }]].map((labels) => [
      `labels ${JSON.stringify(labels)}`, { ...malformed, labels },
    ]),
  ].map(([name, item]) => [
    `malformed runner ${name}`, [{ total_count: 3, runners: [...complete, item] }],
  ]),
];

for (const [name, response] of invalidLists) {
  test(`rejects ${name} without acting on that scope`, () => {
    for (const scope of [ORG, REPO]) {
      const s = scratch({ [ORG]: page(), [REPO]: page(), [scope]: response });
      for (const APPLY of ["0", "1"]) {
        const r = s.run({ APPLY });
        assert.strictEqual(r.code, 1, r.out);
        assert.match(r.out, /ERROR: .*cannot read the runner list in full/);
        assert.doesNotMatch(r.out, /would remove|removed offline runner/);
        assert.deepStrictEqual(r.deletes, []);
      }
    }
  });
}

for (const [name, raw] of [
  ["empty stdout", ""], ["whitespace stdout", " \n"], ["invalid JSON", "["],
  ["multiple JSON roots", '[{"total_count":0,"runners":[]}]\n[{"total_count":0,"runners":[]}]'],
]) {
  test(`rejects ${name} instead of accepting an empty list`, () => {
    const s = scratch({ [ORG]: page(), [REPO]: page() }, { raw: { [ORG]: raw } });
    const r = s.run({ APPLY: "1" });
    assert.strictEqual(r.code, 1, r.out);
    assert.match(r.out, /cannot read the runner list in full/);
    assert.deepStrictEqual(r.deletes, []);
  });
}

test("accepts a valid empty scope", () => {
  const r = scratch({ [ORG]: page(), [REPO]: page() }).run({ APPLY: "1" });
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /Removed 0 of 0/);
  assert.deepStrictEqual(r.deletes, []);
});

test("accepts complete multiple pages and preserves classification and ownership", () => {
  const first = Array.from({ length: 100 }, (_, i) => runner(i + 1, `online-${i}`, "online"));
  const last = [runner(101, "gone", "offline"), runner(102, "busy", "offline", true)];
  const s = scratch({
    [ORG]: [{ total_count: 102, runners: first }, { total_count: 102, runners: last }],
    [REPO]: page(first[0], ...last, runner(103, "repo-gone", "offline")),
  });
  const dry = s.run();
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /Dry run: 2 offline runner/);
  assert.deepStrictEqual(dry.deletes, []);
  const expected = ["orgs/fixture-owner/actions/runners/101", "repos/fixture-owner/demo/actions/runners/103"];
  const applied = s.run({ APPLY: "1" }, expected);
  assert.strictEqual(applied.code, 0, applied.out);
  assert.deepStrictEqual(applied.deletes, expected);
});

test("accepts a runner with no labels", () => {
  const r = scratch({ [ORG]: page(online, { ...offline, labels: [] }), [REPO]: page() }).run();
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /would remove offline runner offline/);
});

test("an API failure discards even otherwise complete stdout", () => {
  const s = scratch({ [ORG]: page(), [REPO]: page() }, { failures: { [ORG]: JSON.stringify(page(...complete)) } });
  const r = s.run({ APPLY: "1" });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, /cannot read the runner list in full/);
  assert.deepStrictEqual(r.deletes, []);
});

test("a failed scope does not stop independent valid scopes", () => {
  const s = scratch({ [ORG]: [{ total_count: 4, runners: complete }], [REPO]: page(online, runner(3, "repo-gone", "offline")) });
  const r = s.run({ APPLY: "1" }, ["repos/fixture-owner/demo/actions/runners/3"]);
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, /ERROR: organization fixture-owner/);
  assert.deepStrictEqual(r.deletes, ["repos/fixture-owner/demo/actions/runners/3"]);
});
