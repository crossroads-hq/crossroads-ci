"use strict";

// Unused acquisition CLI. Even a valid capture authenticates neither its host
// nor the selected/executed workflow bytes. Keep this file self-contained so
// these exact bytes can also run via `node -` in a separately governed root.
const fs = require("node:fs");
const path = require("node:path");
const { TextDecoder } = require("node:util");

const REPOSITORY_ID = "1343918015";
const REPOSITORY = "crossroads-hq/crossroads-ci";
const WORKFLOW = ".github/workflows/trusted-pr-validation.yml";
const MAX_FIELD = 1024;
const MAX_EVENT = 256 * 1024;
const MAX_OUTPUT = 16 * 1024;
const NATIVE_FIELDS = [
  "GITHUB_REPOSITORY_ID", "GITHUB_REPOSITORY", "GITHUB_EVENT_NAME",
  "GITHUB_EVENT_PATH", "GITHUB_SHA", "GITHUB_REF", "GITHUB_BASE_REF",
  "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_WORKFLOW_REF",
  "GITHUB_WORKFLOW_SHA", "GITHUB_JOB",
];

function held(reason) { return { schema_version: 1, state: "held", reason }; }
function whole(value, pattern) { return typeof value === "string" && pattern.exec(value)?.[0] === value; }
function decimal(value) { return whole(value, /^[1-9][0-9]*$/); }
function sha(value) { return whole(value, /^[0-9a-f]{40}$/); }
function text(value) { return typeof value === "string" && value.length > 0 && Buffer.byteLength(value, "utf8") <= MAX_FIELD; }
function object(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function field(value, key) { return object(value) && Object.hasOwn(value, key) ? value[key] : undefined; }

function sameFile(a, b) {
  return b.isFile() && ["dev", "ino", "mode", "size", "mtimeNs", "ctimeNs"].every(key => a[key] === b[key]);
}

function readEvent(file) {
  let fd;
  try {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    if (!path.isAbsolute(file) || file.includes("\0") ||
        !Number.isInteger(O_NOFOLLOW) || O_NOFOLLOW === 0 ||
        !Number.isInteger(O_NONBLOCK) || O_NONBLOCK === 0) throw new Error();
    const before = fs.lstatSync(file, { bigint: true });
    if (!before.isFile() || before.size > BigInt(MAX_EVENT)) throw new Error();
    fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    if (!sameFile(before, fs.fstatSync(fd, { bigint: true })) ||
        !sameFile(before, fs.lstatSync(file, { bigint: true }))) throw new Error();
    // The extra byte detects growth beyond the limit without an unbounded read.
    const bytes = Buffer.alloc(MAX_EVENT + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = fs.readSync(fd, bytes, length, bytes.length - length, length);
      if (count === 0) break;
      length += count;
    }
    if (length > MAX_EVENT || BigInt(length) !== before.size ||
        !sameFile(before, fs.fstatSync(fd, { bigint: true })) ||
        !sameFile(before, fs.lstatSync(file, { bigint: true }))) throw new Error();
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Scan full JSON grammar before parsing its data. Decoded keys detect duplicate
// spellings; array paths avoid collisions with dotted/escaped property names.
// Raw identity tokens are checked before JSON.parse can round numeric values.
function parseEvent(input, mergeGroup) {
  let at = 0;
  const identities = new Map();
  const identityPaths = (mergeGroup ? [["repository", "id"]] : [
    ["number"], ["pull_request", "number"],
    ["pull_request", "head", "repo", "id"],
    ["pull_request", "base", "repo", "id"],
  ]).map(parts => JSON.stringify(parts));
  function invalid() { throw new SyntaxError(); }
  function space() { while (at < input.length && /[ \t\r\n]/.test(input[at])) at++; }
  function string() {
    const start = at++;
    while (at < input.length) {
      const char = input[at++];
      if (char === "\\") { at++; continue; }
      if (char === '"') return JSON.parse(input.slice(start, at));
    }
    invalid();
  }
  function value(parts, depth) {
    space();
    const start = at;
    const char = input[at];
    if (char === "{" || char === "[") {
      if (depth >= 64) invalid();
      at++;
      space();
      const end = char === "{" ? "}" : "]";
      const keys = new Set();
      let index = 0;
      if (input[at] !== end) {
        for (;;) {
          let key = index++;
          if (char === "{") {
            if (input[at] !== '"') invalid();
            key = string();
            if (keys.has(key)) invalid();
            keys.add(key);
            space();
            if (input[at++] !== ":") invalid();
          }
          value([...parts, key], depth + 1);
          space();
          if (input[at] !== ",") break;
          at++;
          space();
        }
      }
      if (input[at++] !== end) invalid();
    } else if (char === '"') {
      string();
    } else {
      const token = /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(input.slice(at));
      if (!token) invalid();
      at += token[0].length;
    }
    const key = JSON.stringify(parts);
    if (identityPaths.includes(key)) identities.set(key, input.slice(start, at));
  }
  space();
  if (input[at] !== "{") invalid();
  value([], 0);
  space();
  if (at !== input.length) invalid();
  function safeIdentity(token) {
    return decimal(token) && token.length <= 16 &&
      (token.length < 16 || token <= "9007199254740991");
  }
  const validIdentities = identityPaths.every((key, index) =>
    !mergeGroup && index === 0 && !identities.has(key) || safeIdentity(identities.get(key)));
  if (!validIdentities) return null;
  return JSON.parse(input);
}

// Deliberately matches the comparator's conservative local queue-ref policy.
// It is not a guarantee about every provider-generated ref.
function mergeGroupRef(ref) {
  const prefix = "refs/heads/gh-readonly-queue/main/";
  if (!ref.startsWith(prefix) || ref.length === prefix.length || /[^\x21-\x7e]|[~^:?*\[\\]/.test(ref) ||
      ref.includes("..") || ref.includes("@{")) return false;
  return ref.split("/").every(part => part.length > 0 && !part.startsWith(".") && !part.endsWith(".") && !part.endsWith(".lock"));
}

function groupCandidate(event, env) {
  const group = field(event, "merge_group");
  const repository = field(event, "repository");
  const commit = field(group, "head_commit");
  if (field(event, "action") !== "checks_requested" || !object(group) || !object(repository) || !object(commit) ||
      field(repository, "id") !== 1343918015 || field(repository, "full_name") !== REPOSITORY) {
    return held("UNQUALIFIED_MERGE_GROUP");
  }
  if (!["head_sha", "base_sha", "head_ref", "base_ref"].every(key => text(field(group, key))) ||
      !text(field(commit, "id")) || !sha(group.head_sha) || !sha(group.base_sha) || !sha(commit.id) ||
      commit.id !== group.head_sha || group.head_sha !== env.GITHUB_SHA || group.head_ref !== env.GITHUB_REF ||
      group.base_ref !== "refs/heads/main" || !mergeGroupRef(group.head_ref)) return held("WRONG_CANDIDATE");
  return {
    kind: "merge_group", group_sha: group.head_sha, base_sha: group.base_sha,
    base_ref: group.base_ref, checkout_sha: group.head_sha, ref: group.head_ref,
  };
}

function capture() {
  if (process.argv.length !== 2) return held("INVALID_INVOCATION");
  const env = Object.fromEntries(NATIVE_FIELDS.map(name => [name, process.env[name]]));
  if (NATIVE_FIELDS.some(name => name !== "GITHUB_BASE_REF" && !text(env[name])) ||
      !decimal(env.GITHUB_REPOSITORY_ID) || !decimal(env.GITHUB_RUN_ID) || !decimal(env.GITHUB_RUN_ATTEMPT)) {
    return held("INVALID_NATIVE_CONTEXT");
  }
  if (!["pull_request", "merge_group"].includes(env.GITHUB_EVENT_NAME)) return held("UNSUPPORTED_EVENT");
  const mergeGroup = env.GITHUB_EVENT_NAME === "merge_group";
  if (mergeGroup ? env.GITHUB_BASE_REF !== undefined && env.GITHUB_BASE_REF !== "" : !text(env.GITHUB_BASE_REF)) {
    return held("INVALID_NATIVE_CONTEXT");
  }
  if (env.GITHUB_REPOSITORY_ID !== REPOSITORY_ID || env.GITHUB_REPOSITORY !== REPOSITORY) return held("WRONG_TARGET");
  const prefix = `${REPOSITORY}/${WORKFLOW}@`;
  if (env.GITHUB_JOB !== "context" || !sha(env.GITHUB_WORKFLOW_SHA) ||
      !env.GITHUB_WORKFLOW_REF.startsWith(prefix) || env.GITHUB_WORKFLOW_REF.length === prefix.length) return held("WRONG_SOURCE");
  let event;
  try { event = parseEvent(readEvent(env.GITHUB_EVENT_PATH), mergeGroup); }
  catch { return held("INVALID_EVENT_FILE"); }
  let candidate;
  if (mergeGroup) {
    candidate = groupCandidate(event, env);
    if (candidate.state === "held") return candidate;
  } else {
    if (event === null) return held("WRONG_PR_IDENTITY");
    const pr = field(event, "pull_request");
    const number = field(pr, "number");
    const head = field(pr, "head");
    const base = field(pr, "base");
    if (field(event, "number") !== undefined && event.number !== number ||
        [head, base].some(side => field(field(side, "repo"), "id") !== 1343918015 ||
          field(field(side, "repo"), "full_name") !== REPOSITORY)) return held("WRONG_PR_IDENTITY");
    if (!sha(field(head, "sha")) || !sha(field(base, "sha")) || !sha(env.GITHUB_SHA) ||
        field(base, "ref") !== "main" || env.GITHUB_BASE_REF !== "main" ||
        env.GITHUB_REF !== `refs/pull/${number}/merge`) return held("WRONG_CANDIDATE");
    candidate = {
      kind: "pull_request", pull_request_number: String(number),
      head_sha: head.sha, base_sha: base.sha, base_ref: "refs/heads/main",
      event_sha: env.GITHUB_SHA, checkout_sha: env.GITHUB_SHA, ref: env.GITHUB_REF,
    };
  }
  return {
    schema_version: 1,
    state: "captured_unaccepted",
    context: {
      schema_version: 1,
      target_repository_id: env.GITHUB_REPOSITORY_ID,
      source: { repository_id: env.GITHUB_REPOSITORY_ID, path: WORKFLOW, sha: env.GITHUB_WORKFLOW_SHA },
      event: env.GITHUB_EVENT_NAME,
      run: { id: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT },
      candidate,
    },
    provenance: {
      graph_version: "dyr01-s2-v1", workflow_ref: env.GITHUB_WORKFLOW_REF,
      source_repository_id_basis: "FIXED_SAME_REPOSITORY_PROFILE",
      external_source_selection: "UNVERIFIED", checkout_binding: "DECLARED_NOT_EXECUTED",
      native_execution_acceptance: "UNVERIFIED",
    },
  };
}

let result;
try { result = capture(); }
catch { result = held("CAPTURE_IO_FAILURE"); }
let output = JSON.stringify(result) + "\n";
if (Buffer.byteLength(output, "utf8") > MAX_OUTPUT) {
  result = held("CAPTURE_IO_FAILURE");
  output = JSON.stringify(result) + "\n";
}
// Default to failure until the stream has completed. Do not retry or append a
// fallback after a partial write. No raw input or exception goes to stderr.
process.exitCode = 2;
try {
  process.stdout.on("error", () => { process.exitCode = 2; });
  process.stdout.end(output, () => {
    if (!process.stdout.errored) process.exitCode = result.state === "captured_unaccepted" ? 0 : 2;
  });
} catch { process.exitCode = 2; }
