"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync, spawn } = require("node:child_process");

const CLI = path.join(__dirname, "trusted-native-context.cjs");
const SOURCE = fs.readFileSync(CLI, "utf8");
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "native-context-test-"));
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
let sequence = 0;
const REPO = "crossroads-hq/crossroads-ci";
const WORKFLOW = ".github/workflows/trusted-pr-validation.yml";
const SHA = { head: "a".repeat(40), base: "b".repeat(40), event: "c".repeat(40), source: "d".repeat(40) };
function event() {
  return {
    number: 7,
    pull_request: {
      number: 7, head: { sha: SHA.head, repo: { id: 1343918015, full_name: REPO } },
      base: { sha: SHA.base, ref: "main", repo: { id: 1343918015, full_name: REPO } },
      merge_commit_sha: "e".repeat(40), body: "IGNORED_PRIVATE_INPUT",
    },
  };
}
function fixture(bytes = JSON.stringify(event())) {
  const dir = fs.mkdtempSync(path.join(ROOT, "case-"));
  const file = path.join(dir, "event.json");
  fs.writeFileSync(file, bytes);
  const env = {
    GITHUB_REPOSITORY_ID: "1343918015", GITHUB_REPOSITORY: REPO,
    GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: file,
    GITHUB_SHA: SHA.event, GITHUB_REF: "refs/pull/7/merge", GITHUB_BASE_REF: "main",
    GITHUB_RUN_ID: "900719925474099312345", GITHUB_RUN_ATTEMPT: "2",
    GITHUB_WORKFLOW_REF: `${REPO}/${WORKFLOW}@refs/heads/main`,
    GITHUB_WORKFLOW_SHA: SHA.source, GITHUB_JOB: "context",
  };
  return { dir, file, env };
}
function run(f, inline, { args = [], preload, ...options } = {}) {
  const result = spawnSync(process.execPath, [
    ...(preload ? ["--require", preload] : []), inline ? "-" : CLI, ...args,
  ], { env: f.env, input: inline ? SOURCE : undefined, encoding: "utf8", timeout: 5000, maxBuffer: 65536, ...options });
  assert.ifError(result.error); // A timeout/cancellation is a test failure.
  assert.equal(result.signal, null);
  assert.equal(result.stderr, "");
  return result;
}
function record(result) {
  assert.ok(Buffer.byteLength(result.stdout) <= 16 * 1024);
  assert.ok(result.stdout.endsWith("\n"));
  assert.equal(result.stdout.split("\n").length, 2);
  return JSON.parse(result.stdout);
}
function hold(f, reason, options) {
  for (const inline of [false, true]) {
    const result = run(f, inline, options);
    assert.equal(result.status, 2);
    assert.deepEqual(record(result), { schema_version: 1, state: "held", reason });
  }
}
function expected(f, number = "7") {
  return {
    schema_version: 1, state: "captured_unaccepted",
    context: {
      schema_version: 1, target_repository_id: "1343918015",
      source: { repository_id: "1343918015", path: WORKFLOW, sha: SHA.source },
      event: "pull_request", run: { id: f.env.GITHUB_RUN_ID, attempt: f.env.GITHUB_RUN_ATTEMPT },
      candidate: {
        kind: "pull_request", pull_request_number: number, head_sha: SHA.head, base_sha: SHA.base,
        base_ref: "refs/heads/main", event_sha: SHA.event, checkout_sha: SHA.event, ref: f.env.GITHUB_REF,
      },
    },
    provenance: {
      graph_version: "dyr01-s2-v1", workflow_ref: f.env.GITHUB_WORKFLOW_REF,
      source_repository_id_basis: "FIXED_SAME_REPOSITORY_PROFILE", external_source_selection: "UNVERIFIED",
      checkout_binding: "DECLARED_NOT_EXECUTED", native_execution_acceptance: "UNVERIFIED",
    },
  };
}
function positive(f, number) {
  const outputs = [false, true].map(inline => {
    const result = run(f, inline);
    assert.equal(result.status, 0);
    const parsed = record(result);
    assert.deepEqual(parsed, expected(f, number));
    assert.ok(!result.stdout.includes("IGNORED_PRIVATE_INPUT"));
    return result.stdout;
  });
  assert.equal(outputs[0], outputs[1]);
}
function set(value, parts, replacement) {
  let parent = value;
  for (const key of parts.slice(0, -1)) parent = parent[key];
  if (replacement === undefined) delete parent[parts.at(-1)];
  else parent[parts.at(-1)] = replacement;
  return value;
}
function rawIdentity(parts, token) {
  return JSON.stringify(set(event(), parts, "RAW_TOKEN")).replace('"RAW_TOKEN"', token);
}
function preload(f, code) {
  const file = path.join(f.dir, `preload-${sequence++}.cjs`);
  fs.writeFileSync(file, `const fs = require("node:fs");\nconst file = ${JSON.stringify(f.file)};\n${code}\n`);
  return file;
}

test("actual file and identical stdin bytes preserve distinct identities and closed unaccepted schema", () => {
  positive(fixture());
  const data = event();
  data.number = data.pull_request.number = 9007199254740991;
  const f = fixture(JSON.stringify(data));
  f.env.GITHUB_REF = "refs/pull/9007199254740991/merge";
  positive(f, "9007199254740991");
  delete data.number;
  const withoutTopNumber = fixture(JSON.stringify(data));
  withoutTopNumber.env.GITHUB_REF = f.env.GITHUB_REF;
  positive(withoutTopNumber, "9007199254740991");
});

test("optional top-level number, escaped identity keys and unrelated dotted keys retain exact paths", () => {
  const data = event();
  delete data.number;
  positive(fixture(JSON.stringify(data)));
  const raw = JSON.stringify(event()).replace('"pull_request"', '"\\u0070ull_request"').replaceAll('"id"', '"i\\u0064"');
  positive(fixture(raw));
  data["pull_request.number"] = 1.2;
  data.extra = { "pull_request": { number: 1.2 }, "head.repo.id": 1e100 };
  positive(fixture(JSON.stringify(data)));
  delete data.pull_request.number;
  hold(fixture(JSON.stringify(data)), "WRONG_PR_IDENTITY");
});

test("enforced field and event byte limits accept the boundary and hold the extra byte", () => {
  const f = fixture();
  f.env.GITHUB_RUN_ID = "1".repeat(1024);
  const prefix = `${REPO}/${WORKFLOW}@`;
  f.env.GITHUB_WORKFLOW_REF = prefix + "x".repeat(1024 - Buffer.byteLength(prefix));
  positive(f);
  f.env.GITHUB_RUN_ID += "1";
  hold(f, "INVALID_NATIVE_CONTEXT");
  const base = JSON.stringify(event());
  positive(fixture(base + " ".repeat(256 * 1024 - Buffer.byteLength(base))));
  hold(fixture(base + " ".repeat(256 * 1024 + 1 - Buffer.byteLength(base))), "INVALID_EVENT_FILE");
  const unicode = fixture();
  unicode.env.GITHUB_RUN_ID = "é".repeat(513);
  hold(unicode, "INVALID_NATIVE_CONTEXT");
  unicode.env.GITHUB_EVENT_PATH = "/" + "a".repeat(1024);
  hold(unicode, "INVALID_NATIVE_CONTEXT");
});

test("each native field is required and bounded; invocation and event dispatch have fixed precedence", () => {
  for (const name of Object.keys(fixture().env)) {
    for (const value of [undefined, "", "x".repeat(1025)]) {
      const f = fixture();
      if (value === undefined) delete f.env[name]; else f.env[name] = value;
      hold(f, "INVALID_NATIVE_CONTEXT");
    }
  }
  const f = fixture();
  delete f.env.GITHUB_REPOSITORY;
  hold(f, "INVALID_INVOCATION", { args: ["--help"] });
  f.env.GITHUB_EVENT_NAME = "push";
  hold(f, "INVALID_NATIVE_CONTEXT");
  for (const name of ["push", "pull_request_target", "workflow_dispatch", "repository_dispatch", "workflow_run"]) {
    const other = fixture();
    other.env.GITHUB_EVENT_NAME = name;
    delete other.env.GITHUB_BASE_REF;
    other.env.GITHUB_REPOSITORY = "wrong/repo";
    hold(other, "UNSUPPORTED_EVENT");
  }
  for (const base of [undefined, "", "x".repeat(1025)]) {
    const merge = fixture("NOT_JSON");
    merge.env.GITHUB_EVENT_NAME = "merge_group";
    merge.env.GITHUB_EVENT_PATH = "/does/not/exist";
    merge.env.GITHUB_REPOSITORY = "wrong/repo";
    merge.env.GITHUB_WORKFLOW_SHA = "bad";
    if (base === undefined) delete merge.env.GITHUB_BASE_REF; else merge.env.GITHUB_BASE_REF = base;
    hold(merge, "UNQUALIFIED_MERGE_GROUP");
  }
});

test("native canonical strings and fixed target/source reject mutations before event I/O", () => {
  for (const name of ["GITHUB_REPOSITORY_ID", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"]) {
    for (const value of ["0", "01", "-1", "1.0", "1e2", "1\n", " 1"]) {
      const f = fixture(); f.env[name] = value;
      hold(f, "INVALID_NATIVE_CONTEXT");
    }
  }
  for (const [name, value, reason] of [
    ["GITHUB_REPOSITORY_ID", "2", "WRONG_TARGET"], ["GITHUB_REPOSITORY", "other/repo", "WRONG_TARGET"],
    ["GITHUB_JOB", "candidate", "WRONG_SOURCE"], ["GITHUB_WORKFLOW_SHA", "A".repeat(40), "WRONG_SOURCE"],
    ["GITHUB_WORKFLOW_SHA", SHA.source + "\n", "WRONG_SOURCE"],
    ["GITHUB_WORKFLOW_REF", `${REPO}/${WORKFLOW}@`, "WRONG_SOURCE"],
    ["GITHUB_WORKFLOW_REF", `other/repo/${WORKFLOW}@main`, "WRONG_SOURCE"],
    ["GITHUB_WORKFLOW_REF", `${REPO}/other.yml@main`, "WRONG_SOURCE"],
  ]) {
    const f = fixture(); f.env[name] = value; f.env.GITHUB_EVENT_PATH = "/absent";
    hold(f, reason);
  }
});

test("raw identity tokens reject decimal/exponent/rounded/unsafe values at every identity path", () => {
  for (const parts of [["number"], ["pull_request", "number"], ["pull_request", "head", "repo", "id"], ["pull_request", "base", "repo", "id"]]) {
    for (const raw of ["1343918015.00000001", "1.0000000000000001", "7.0", "7e0", "7E+0", "-7", "0", "-0", "9007199254740992", "99999999999999999", '"7"', "null", "true", "{}", "[]"]) {
      hold(fixture(rawIdentity(parts, raw)), "WRONG_PR_IDENTITY");
    }
  }
  for (const raw of ["01", "+7", "7.", "7e", "NaN", "Infinity", "--7"]) {
    hold(fixture(rawIdentity(["pull_request", "number"], raw)), "INVALID_EVENT_FILE");
  }
});

test("missing/fork/deleted repository and conflicting PR identities hold without exposing event data", () => {
  for (const [parts, values] of [
    [["pull_request"], [undefined, null, [], "bad"]],
    [["pull_request", "number"], [undefined]], [["number"], [8]],
    ...["head", "base"].flatMap(side => [
      [["pull_request", side], [undefined, null]],
      [["pull_request", side, "repo"], [undefined, null, []]],
      [["pull_request", side, "repo", "id"], [undefined, 1]],
      [["pull_request", side, "repo", "full_name"], [undefined, null, "fork/repo"]],
    ]),
  ]) for (const value of values) hold(fixture(JSON.stringify(set(event(), parts, value))), "WRONG_PR_IDENTITY");
});

test("candidate SHA/ref/base mutations hold; event merge SHA never aliases head or payload merge_commit_sha", () => {
  for (const [parts, value] of [
    [["pull_request", "head", "sha"], undefined], [["pull_request", "base", "sha"], "bad"],
    [["pull_request", "head", "sha"], SHA.head + "\n"], [["pull_request", "base", "ref"], "refs/heads/main"],
    [["pull_request", "base", "ref"], "other"],
  ]) hold(fixture(JSON.stringify(set(event(), parts, value))), "WRONG_CANDIDATE");
  for (const [name, value] of [["GITHUB_SHA", "bad"], ["GITHUB_REF", "refs/pull/7/head"], ["GITHUB_REF", "refs/pull/8/merge"], ["GITHUB_BASE_REF", "other"]]) {
    const f = fixture(); f.env[name] = value; hold(f, "WRONG_CANDIDATE");
  }
});

test("fatal UTF8, duplicate decoded keys, malformed JSON and depth bounds run through the CLI", () => {
  const base = JSON.stringify(event());
  for (const raw of ["", "null", "[]", base + "{}", base + "x", base.slice(0, -1) + ",}",
    base.replace('"number":7', '"number":7,"number":7'),
    base.replace('"number":7', '"number":7,"\\u006eumber":7'),
    base.slice(0, -1) + ',"extra":{"a":1,"\\u0061":2}}',
    base.slice(0, -1) + ',"extra":[{"x":1,"x":2}]}',
    base.slice(0, -1) + ',"extra":"\\q"}',
  ]) hold(fixture(raw), "INVALID_EVENT_FILE");
  for (const bad of [[0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xe2, 0x82]]) {
    hold(fixture(Buffer.concat([Buffer.from(base.slice(0, -1) + ',"extra":"'), Buffer.from(bad), Buffer.from('"}')])), "INVALID_EVENT_FILE");
  }
  const deep = n => base.slice(0, -1) + ',"extra":' + "[".repeat(n) + "0" + "]".repeat(n) + "}";
  positive(fixture(deep(63)));
  hold(fixture(deep(64)), "INVALID_EVENT_FILE");
});

test("missing, nonregular, final symlink and real writerless POSIX FIFO files terminate promptly", { skip: process.platform === "win32" }, () => {
  const f = fixture();
  fs.unlinkSync(f.file); hold(f, "INVALID_EVENT_FILE");
  fs.mkdirSync(f.file); hold(f, "INVALID_EVENT_FILE"); fs.rmdirSync(f.file);
  const target = path.join(f.dir, "target.json"); fs.writeFileSync(target, JSON.stringify(event()));
  fs.symlinkSync(target, f.file); hold(f, "INVALID_EVENT_FILE"); fs.unlinkSync(f.file);
  // Explicit test-only POSIX fixture tool; no installer/cleaner/updater runs.
  const made = spawnSync("mkfifo", [f.file], { encoding: "utf8", timeout: 2000 });
  assert.ifError(made.error); assert.equal(made.status, 0, made.stderr);
  hold(f, "INVALID_EVENT_FILE");
});

test("safe descriptor flags, read failures, replacement, growth and raced FIFO are rejected", { skip: process.platform === "win32" }, () => {
  for (const fault of [
    'const open = fs.openSync; fs.openSync = (...args) => { if (args[0] === file) throw new Error("PRIVATE_ERROR"); return open(...args); };',
    'fs.readSync = () => { throw new Error("PRIVATE_ERROR"); };',
    'const read = fs.readSync; let once = false; fs.readSync = (...args) => { if (!once) { once = true; fs.appendFileSync(file, " "); } return read(...args); };',
    'const open = fs.openSync; fs.openSync = (...args) => { if (args[0] === file) { fs.renameSync(file, file + ".old"); fs.copyFileSync(file + ".old", file); } return open(...args); };',
  ]) {
    const f = fixture(); hold(f, "INVALID_EVENT_FILE", { preload: preload(f, fault) });
  }
  const f = fixture();
  const fifo = path.join(f.dir, "replacement-fifo");
  const made = spawnSync("mkfifo", [fifo], { encoding: "utf8", timeout: 2000 });
  assert.ifError(made.error); assert.equal(made.status, 0, made.stderr);
  const replacement = preload(f, `const open = fs.openSync; fs.openSync = (...args) => { if (args[0] === file) fs.renameSync(${JSON.stringify(fifo)}, file); return open(...args); };`);
  // Use a fresh regular file/FIFO for each execution; neither may wait for a writer.
  const direct = run(f, false, { preload: replacement });
  assert.equal(direct.status, 2); assert.equal(record(direct).reason, "INVALID_EVENT_FILE");
  fs.unlinkSync(f.file); fs.writeFileSync(f.file, JSON.stringify(event()));
  const remade = spawnSync("mkfifo", [fifo], { encoding: "utf8", timeout: 2000 });
  assert.ifError(remade.error); assert.equal(remade.status, 0, remade.stderr);
  const result = run(f, true, { preload: replacement });
  assert.equal(result.status, 2); assert.equal(record(result).reason, "INVALID_EVENT_FILE");
});

test("unsupported safe-open constants and unexpected capture exceptions fail closed", () => {
  for (const name of ["O_NOFOLLOW", "O_NONBLOCK"]) {
    const f = fixture();
    const hook = preload(f, `const Module = require("node:module");
const load = Module._load;
Module._load = function(name, ...args) {
  if (name === "node:fs") return { ...fs, constants: { ...fs.constants, ${name}: undefined } };
  return load.call(this, name, ...args);
};`);
    hold(f, "INVALID_EVENT_FILE", { preload: hook });
  }
  const f = fixture();
  const hook = preload(f, 'process.env = new Proxy(process.env, { get(target, key) { if (key === "GITHUB_JOB") throw new Error("PRIVATE_ERROR"); return target[key]; } });');
  hold(f, "CAPTURE_IO_FAILURE", { preload: hook });
});

test("poisoned unused environment cannot select policy, read files, leak text or write workflow outputs", () => {
  const f = fixture();
  Object.assign(f.env, {
    GITHUB_TOKEN: "POISON_TOKEN", GH_TOKEN: "POISON_TOKEN", GITHUB_ENV: path.join(f.dir, "unused-env"),
    GITHUB_OUTPUT: path.join(f.dir, "unused-output"), GITHUB_WORKSPACE: "/POISON_WORKSPACE",
    EXPECTED_WORKFLOW_SHA: "e".repeat(40), GRAPH_VERSION: "POISON_GRAPH", POLICY_PATH: "/POISON_POLICY",
  });
  positive(f);
  assert.ok(!fs.existsSync(f.env.GITHUB_ENV)); assert.ok(!fs.existsSync(f.env.GITHUB_OUTPUT));
  const reads = [];
  const operations = [];
  const allowed = new Set(["lstatSync", "openSync", "fstatSync", "readSync", "closeSync"]);
  const tracked = new Proxy(fs, { get(target, key) {
    if (key === "constants") return target.constants;
    assert.ok(allowed.has(key), `unexpected fs operation: ${String(key)}`);
    return (...args) => { operations.push([key, args]); return target[key](...args); };
  } });
  let delivered;
  const proc = {
    argv: [process.execPath, CLI], exitCode: undefined,
    env: new Proxy(f.env, { get(target, key) { reads.push(key); return target[key]; }, ownKeys() { assert.fail("environment enumeration"); } }),
    stdout: { on() {}, end(bytes, done) { delivered = bytes; done(); } },
  };
  vm.runInNewContext(SOURCE, { process: proc, Buffer, require(name) {
    if (name === "node:fs") return tracked;
    assert.ok(["node:path", "node:util"].includes(name), `unexpected import: ${name}`);
    return require(name);
  } }, { timeout: 2000 });
  assert.equal(proc.exitCode, 0);
  assert.deepEqual(JSON.parse(delivered), expected(f));
  assert.deepEqual(reads.sort(), Object.keys(fixture().env).sort());
  assert.equal(operations.filter(([name]) => name === "openSync").length, 1);
  const open = operations.find(([name]) => name === "openSync")[1];
  assert.equal(open[0], f.file);
  assert.equal(open[1], fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  assert.ok(operations.filter(([name]) => name === "lstatSync").every(([, args]) => args[0] === f.file));
});

test("write/flush/partial-write faults never append fallback records or exit successfully", () => {
  for (const fault of [
    'process.stdout.end = () => { throw new Error("PRIVATE_ERROR"); };',
    'process.stdout._write = (chunk, encoding, done) => done(new Error("PRIVATE_ERROR"));',
    'process.stdout._final = done => done(new Error("PRIVATE_ERROR"));',
    'process.stdout.end = bytes => { fs.writeSync(1, bytes.slice(0, 20)); throw new Error("PRIVATE_ERROR"); };',
  ]) {
    const f = fixture();
    const hook = preload(f, fault);
    for (const inline of [false, true]) {
      const result = run(f, inline, { preload: hook });
      assert.equal(result.status, 2);
      assert.ok(result.stdout.split("\n").length <= 2);
      assert.ok(!result.stdout.includes('"held"'));
    }
  }
});

test("real broken stdout pipe fails for direct and exact stdin execution", async () => {
  for (const inline of [false, true]) {
    const f = fixture();
    const child = spawn(process.execPath, [inline ? "-" : CLI], { env: f.env, stdio: ["pipe", "pipe", "pipe"] });
    child.stdout.destroy();
    child.stdin.on("error", () => {});
    child.stdin.end(inline ? SOURCE : undefined);
    let stderr = "";
    child.stderr.on("data", bytes => { stderr += bytes; });
    let timer;
    try {
      const status = await Promise.race([
        new Promise((resolve, reject) => { child.on("error", reject); child.on("close", (code, signal) => resolve({ code, signal })); }),
        new Promise((resolve, reject) => { timer = setTimeout(() => { child.kill(); reject(new Error("broken-stdout child timed out")); }, 5000); }),
      ]);
      assert.equal(status.code, 2); assert.equal(status.signal, null); assert.equal(stderr, "");
    } finally { clearTimeout(timer); }
  }
});
