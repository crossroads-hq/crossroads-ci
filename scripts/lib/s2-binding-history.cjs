"use strict";

// History check for the DYR01-S3 inventory's S2 bindings. The static inventory
// test proves the current file bytes match s2[].blob; it cannot see whether the
// bound commit is still in this branch's history. A PR that rebinds s2[].commit
// to one of its own commits and is then squash- or rebase-merged leaves that
// commit outside main, and the string comparison would keep passing.
//
// Each binding must therefore name a commit that exists, is an ancestor of the
// checked-out HEAD, and holds s2[].blob at s2[].path. Unknown state fails: a
// shallow clone, a missing commit, a git error or malformed input is never
// treated as "nothing to check" (AGENTS.md, "Unknown state is not absence").
// git is invoked with an argument vector (no shell), and every caller value is
// validated before it reaches git so it cannot be read as an option.

const { spawnSync } = require("node:child_process");

const FULL_SHA = /^[a-f0-9]{40}$/u;

function git(cwd, args, env) {
  const r = spawnSync("git", args, { cwd, env: env || process.env, encoding: "utf8" });
  if (r.error) throw new Error(`git ${args[0]} could not run: ${r.error.message}`);
  return { status: r.status, stdout: (r.stdout || "").trim(), stderr: (r.stderr || "").trim() };
}

function validPath(p) {
  return typeof p === "string" && p.length > 0 && !p.startsWith("/") && !p.startsWith("-")
    && !p.includes("\\") && !p.includes("\0") && !p.split("/").some(s => s === "" || s === "." || s === "..");
}

// Throws on the first binding that cannot be shown to hold. Returns the number
// of bindings verified so a caller can assert none were silently skipped.
function verifyS2History({ cwd, entries, head = "HEAD", env }) {
  if (!Array.isArray(entries) || entries.length === 0) throw new Error("s2 bindings: expected a non-empty array");

  const shallow = git(cwd, ["rev-parse", "--is-shallow-repository"], env);
  if (shallow.status !== 0) throw new Error(`s2 bindings: cannot inspect repository history: ${shallow.stderr}`);
  if (shallow.stdout === "true") {
    throw new Error("s2 bindings: repository is a shallow clone, so ancestry is unknown; "
      + "check out full history (actions/checkout fetch-depth: 0, or `git fetch --unshallow`)");
  }
  if (shallow.stdout !== "false") throw new Error(`s2 bindings: unexpected shallow state '${shallow.stdout}'`);

  const headSha = git(cwd, ["rev-parse", "--verify", "--quiet", `${head}^{commit}`], env);
  if (headSha.status !== 0 || !FULL_SHA.test(headSha.stdout)) throw new Error(`s2 bindings: cannot resolve ${head}`);

  let verified = 0;
  for (const [index, s] of entries.entries()) {
    const where = `s2[${index}]`;
    if (!s || !FULL_SHA.test(s.commit)) throw new Error(`${where}: commit must be a full lowercase 40-hex SHA`);
    if (!FULL_SHA.test(s.blob)) throw new Error(`${where}: blob must be a full lowercase 40-hex SHA`);
    if (!validPath(s.path)) throw new Error(`${where}: path must be a clean repository-relative path`);

    const exists = git(cwd, ["cat-file", "-e", `${s.commit}^{commit}`], env);
    if (exists.status !== 0) throw new Error(`${where}: bound commit ${s.commit} does not exist in this clone`);

    const anc = git(cwd, ["merge-base", "--is-ancestor", s.commit, headSha.stdout], env);
    if (anc.status === 1) {
      throw new Error(`${where}: bound commit ${s.commit} is not an ancestor of ${head} (${headSha.stdout}); `
        + "a squash or rebase merge drops it from history -- rebind to a commit on this branch's history");
    }
    if (anc.status !== 0) throw new Error(`${where}: ancestry of ${s.commit} is unknown: ${anc.stderr}`);

    const blob = git(cwd, ["rev-parse", "--verify", "--quiet", `${s.commit}:${s.path}`], env);
    if (blob.status !== 0) throw new Error(`${where}: ${s.path} does not exist at ${s.commit}`);
    if (blob.stdout !== s.blob) {
      throw new Error(`${where}: blob at ${s.commit}:${s.path} is ${blob.stdout}, inventory declares ${s.blob}`);
    }
    verified += 1;
  }
  return verified;
}

module.exports = { verifyS2History };
