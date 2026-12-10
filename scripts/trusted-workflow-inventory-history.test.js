"use strict";

// History binding for the DYR01-S3 inventory's S2 entries. Unlike the static
// inventory test, this one runs git: against this checkout (which therefore
// needs full history; CI's scripts job checks out with fetch-depth: 0) and
// against throwaway repositories that model a squash merge, a missing commit,
// a wrong blob and a shallow clone. Only git itself is executed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { verifyS2History } = require("./lib/s2-binding-history.cjs");

const root = path.resolve(__dirname, "..");
const inventory = JSON.parse(fs.readFileSync(path.join(root, "templates/trusted-pr-validation.inventory.json")));

test("every inventory s2 binding is reachable from HEAD and holds its declared blob", () => {
  assert.equal(verifyS2History({ cwd: root, entries: inventory.s2 }), inventory.s2.length);
});

// Isolated from the developer's git configuration: no hooks, signing or
// templates from ~/.gitconfig can change what the fixtures contain.
const env = {
  PATH: process.env.PATH,
  HOME: os.tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid",
};
function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
const FILE = "templates/bound.json";

// main: base -> (squash of feature). feature: base -> bound, the commit the
// PR's inventory names. After the squash, main has the same bytes under a new
// commit, and `bound` survives only on the feature branch.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s2-history-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "--quiet", "--initial-branch=main");
  fs.mkdirSync(path.join(dir, "templates"));
  fs.writeFileSync(path.join(dir, FILE), "{\"v\":0}\n");
  git(dir, "add", "."); git(dir, "commit", "--quiet", "-m", "base");
  git(dir, "switch", "--quiet", "-c", "feature");
  fs.writeFileSync(path.join(dir, FILE), "{\"v\":1}\n");
  git(dir, "commit", "--quiet", "-am", "bind");
  const bound = git(dir, "rev-parse", "HEAD");
  const blob = git(dir, "rev-parse", `HEAD:${FILE}`);
  git(dir, "switch", "--quiet", "main");
  git(dir, "merge", "--quiet", "--squash", "feature");
  git(dir, "commit", "--quiet", "-m", "squashed");
  return { dir, bound, blob, entry: { commit: bound, path: FILE, blob } };
}

test("passes when the bound commit is an ancestor of HEAD", t => {
  const f = fixture(t);
  assert.equal(verifyS2History({ cwd: f.dir, entries: [f.entry], head: "feature", env }), 1);
});

test("fails when a squash merge left the bound commit outside HEAD's history", t => {
  const f = fixture(t);
  // Same bytes on main, so the static blob comparison alone would pass.
  assert.equal(git(f.dir, "rev-parse", `HEAD:${FILE}`), f.blob);
  assert.throws(() => verifyS2History({ cwd: f.dir, entries: [f.entry], env }), /is not an ancestor of HEAD/u);
});

test("fails when the bound commit does not exist", t => {
  const f = fixture(t);
  const entry = { ...f.entry, commit: "0123456789abcdef0123456789abcdef01234567" };
  assert.throws(() => verifyS2History({ cwd: f.dir, entries: [entry], head: "feature", env }), /does not exist in this clone/u);
});

test("fails when the blob at commit:path differs from the declared blob", t => {
  const f = fixture(t);
  const entry = { ...f.entry, blob: "a".repeat(40) };
  assert.throws(() => verifyS2History({ cwd: f.dir, entries: [entry], head: "feature", env }), /inventory declares a{40}/u);
});

test("fails when the path is absent at the bound commit", t => {
  const f = fixture(t);
  const entry = { ...f.entry, path: "templates/absent.json" };
  assert.throws(() => verifyS2History({ cwd: f.dir, entries: [entry], head: "feature", env }), /does not exist at/u);
});

test("fails closed on a shallow clone, where ancestry is unknown", t => {
  const f = fixture(t);
  const shallow = fs.mkdtempSync(path.join(os.tmpdir(), "s2-shallow-"));
  t.after(() => fs.rmSync(shallow, { recursive: true, force: true }));
  git(os.tmpdir(), "clone", "--quiet", "--depth=1", "--branch=feature", `file://${f.dir}`, shallow);
  assert.throws(() => verifyS2History({ cwd: shallow, entries: [f.entry], env }), /shallow clone, so ancestry is unknown/u);
});

test("fails outside a git repository", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s2-nogit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => verifyS2History({ cwd: dir, entries: [{ commit: "a".repeat(40), path: FILE, blob: "b".repeat(40) }], env }),
    /cannot inspect repository history/u);
});

for (const [name, change, message] of [
  ["empty bindings", null, /non-empty array/u],
  ["abbreviated commit", e => ({ ...e, commit: e.commit.slice(0, 7) }), /full lowercase 40-hex/u],
  ["branch name as commit", e => ({ ...e, commit: "main" }), /full lowercase 40-hex/u],
  ["option-shaped commit", e => ({ ...e, commit: "--output=/tmp/x" }), /full lowercase 40-hex/u],
  ["option-shaped path", e => ({ ...e, path: "--help" }), /clean repository-relative path/u],
  ["traversal path", e => ({ ...e, path: "../outside.json" }), /clean repository-relative path/u],
  ["absolute path", e => ({ ...e, path: "/etc/passwd" }), /clean repository-relative path/u],
  ["malformed blob", e => ({ ...e, blob: "HEAD" }), /blob must be a full/u],
]) test(`rejects ${name} before running git on it`, t => {
  const f = fixture(t);
  const entries = change ? [change(f.entry)] : [];
  assert.throws(() => verifyS2History({ cwd: f.dir, entries, head: "feature", env }), message);
});
