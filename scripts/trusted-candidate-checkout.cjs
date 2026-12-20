"use strict";

// Unused, pure metadata diagnostics. Nothing here acquires a checkout or authority.
const { TextDecoder } = require("node:util");
const HOLDS = [
  "POLICY_ORIGIN", "SOURCE_AUTHORITY", "STARTUP", "CREDENTIALS", "CANDIDATE_BYTES",
  "INTERVAL", "CLEANUP", "PROMOTION", "CURRENTNESS", "ATTEMPT_PROVENANCE", "GRAPH_CLOSURE",
];
const REPOSITORY = "crossroads-hq/crossroads-ci", REPOSITORY_ID = "1343918015";
const CHECKOUT = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const PR_KEYS = "kind pull_request_number head_sha base_sha base_ref event_sha checkout_sha ref";
const GROUP_KEYS = "kind action group_sha base_sha base_ref checkout_sha ref";

function held(reason) {
  return { schema_version: 1, status: "HELD",
    class: reason.startsWith("INPUT_") || reason.endsWith("_SCHEMA") ? "input_error" : "metadata_hold",
    reason, holds: [...HOLDS] };
}
function record(value, keys) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const wanted = keys.split(" "), actual = Object.keys(value);
  return actual.length === wanted.length && actual.every(key => wanted.includes(key));
}
function whole(value, pattern) { return typeof value === "string" && pattern.exec(value)?.[0] === value; }
function decimal(value) {
  return whole(value, /^[1-9][0-9]{0,15}$/) && (value.length < 16 || value <= "9007199254740991");
}
function sha(value) { return whole(value, /^[0-9a-f]{40}$/); }
function snapshot(value) { return value === null || whole(value, /^[0-9a-f]{64}$/); }
function text(value) { return typeof value === "string" && value.length > 0 && value.length <= 256; }
function nullable(value, predicate) { return value === null || predicate(value); }

// This bounded lexical preflight preserves raw keys before JSON.parse collapses
// duplicates. JSON.parse alone owns grammar. Depth is checked before recursion.
function parse(bytes) {
  if (!(bytes instanceof Uint8Array)) return { error: "INPUT_TYPE" };
  if (bytes.byteLength === 0 || bytes.byteLength > 16384) return { error: "INPUT_SIZE" };
  let input;
  try { input = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { return { error: "INPUT_UTF8" }; }
  if (input[0] === "\ufeff") return { error: "INPUT_BOM" };
  const stack = [];
  let duplicate = false, syntax = false;
  for (let at = 0; at < input.length; at++) {
    const char = input[at];
    if (char === '"') {
      const start = at++;
      while (at < input.length && input[at] !== '"') {
        if (input[at] === "\\") at++;
        at++;
      }
      let after = at + 1;
      while (/[ \t\r\n]/.test(input[after] || "x")) after++;
      if (input[after] === ":" && stack.at(-1) instanceof Set) {
        try {
          const key = JSON.parse(input.slice(start, at + 1)), keys = stack.at(-1);
          if (keys.has(key)) duplicate = true;
          keys.add(key);
        } catch { syntax = true; }
      }
    } else if (char === "{" || char === "[") {
      stack.push(char === "{" ? new Set() : null);
      if (stack.length > 8) return { error: "INPUT_DEPTH" };
    } else if (char === "}" || char === "]") stack.pop();
  }
  let value;
  try { value = JSON.parse(input); } catch { return { error: "INPUT_JSON" }; }
  if (syntax) return { error: "INPUT_JSON" };
  if (duplicate) return { error: "INPUT_DUPLICATE" };
  function finite(item) {
    if (typeof item === "number") return Number.isFinite(item);
    return item === null || typeof item !== "object" || Object.values(item).every(finite);
  }
  if (!finite(value)) return { error: "INPUT_NONFINITE" };
  return { value };
}
function candidateShape(c) {
  if (c === null) return true;
  const keys = c?.kind === "pull_request" ? PR_KEYS : c?.kind === "merge_group" ? GROUP_KEYS : "";
  return keys !== "" && record(c, keys) && Object.keys(c).every(key =>
    key.endsWith("_sha") ? sha(c[key]) : key === "pull_request_number" ? decimal(c[key]) : text(c[key]));
}
function bindingShape(b) {
  return record(b, "repository repository_id source graph_version action run rule_id job candidate") &&
    text(b.repository) && decimal(b.repository_id) && text(b.graph_version) && text(b.job) &&
    record(b.source, "repository_id path sha job_key") && decimal(b.source.repository_id) &&
    text(b.source.path) && nullable(b.source.sha, sha) && text(b.source.job_key) &&
    record(b.action, "repository sha") && text(b.action.repository) && sha(b.action.sha) &&
    record(b.run, "id attempt job_id") && Object.values(b.run).every(v => nullable(v, decimal)) &&
    nullable(b.rule_id, decimal) && candidateShape(b.candidate);
}
function phaseShape(p) {
  return p === null || record(p, "run_id attempt job_id candidate_sha result") &&
    [p.run_id, p.attempt, p.job_id].every(decimal) && sha(p.candidate_sha) &&
    ["success", "failed", "cancelled"].includes(p.result);
}
function observedShape(o) {
  return o === null || record(o, "binding main post cleanup mode history producer interval pre_snapshot post_snapshot") &&
    bindingShape(o.binding) && phaseShape(o.main) && phaseShape(o.post) &&
    ["missing", "failed", "claimed_complete"].includes(o.cleanup) &&
    ["git", "rest", "unknown"].includes(o.mode) && ["complete", "shallow", "unknown"].includes(o.history) &&
    ["candidate", "claimed_trusted", "unknown"].includes(o.producer) &&
    ["missing", "claimed_complete"].includes(o.interval) && snapshot(o.pre_snapshot) && snapshot(o.post_snapshot);
}
function groupRef(ref) {
  const prefix = "refs/heads/gh-readonly-queue/main/";
  if (!ref.startsWith(prefix) || ref.length === prefix.length || /[^\x21-\x7e]|[~^:?*\[\\]/.test(ref) ||
      ref.includes("..") || ref.includes("@{")) return false;
  return ref.split("/").every(p => p && !p.startsWith(".") && !p.endsWith(".") && !p.endsWith(".lock"));
}
function candidateProfile(c) {
  if (c === null) return true;
  if (c.base_ref !== "refs/heads/main") return false;
  return c.kind === "pull_request"
    ? c.checkout_sha === c.event_sha && c.ref === `refs/pull/${c.pull_request_number}/merge`
    : c.action === "checks_requested" && c.checkout_sha === c.group_sha && groupRef(c.ref);
}
function profile(b) {
  if (b.repository !== REPOSITORY || b.repository_id !== REPOSITORY_ID) return "REPOSITORY";
  if (b.source.repository_id !== REPOSITORY_ID || b.source.path !== ".github/workflows/trusted-pr-validation.yml" ||
      b.source.job_key !== "context") return "SOURCE";
  if (b.graph_version !== "dyr01-s2-v1" || !["workflow-lint", "scripts", "dependency-review", "secret-scan"].includes(b.job)) return "PROFILE";
  if (b.action.repository !== "actions/checkout" || b.action.sha !== CHECKOUT) return "ACTION";
  if (!candidateProfile(b.candidate)) return "CANDIDATE";
  return null;
}
function incomplete(b) {
  return b.source.sha === null || b.rule_id === null || b.candidate === null || Object.values(b.run).includes(null);
}
function sameRecord(a, b) {
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => a[key] === b[key]);
}
function phaseReason(p, b) {
  if (p === null) return "MISSING";
  if (p.run_id !== b.run.id || p.attempt !== b.run.attempt || p.job_id !== b.run.job_id ||
      p.candidate_sha !== b.candidate.checkout_sha) return "BINDING";
  return p.result === "success" ? null : "FAILED";
}

/** Bytes in, fixed HELD diagnostics out. Expected policy origin is external. */
function diagnoseCandidateCheckout(bytes) {
  const parsed = parse(bytes);
  if (parsed.error) return held(parsed.error);
  const input = parsed.value;
  if (!record(input, "schema_version expected observed") || input.schema_version !== 1) return held("INPUT_ROOT");
  const e = input.expected, o = input.observed;
  if (!bindingShape(e)) return held("EXPECTED_SCHEMA");
  if (!observedShape(o)) return held("OBSERVED_SCHEMA");
  const ep = profile(e), op = o === null ? null : profile(o.binding);
  if (ep) return held(`EXPECTED_${ep}`);
  if (op) return held(`OBSERVED_${op}`);
  if (incomplete(e)) return held("EXPECTED_INCOMPLETE");
  if (o === null) return held("OBSERVED_MISSING");
  const b = o.binding;
  if (incomplete(b)) return held("OBSERVED_INCOMPLETE");
  if (e.run.attempt !== "1" || b.run.attempt !== "1") return held("ATTEMPT");
  if (e.source.sha !== b.source.sha) return held("BINDING_SOURCE");
  if (e.job !== b.job) return held("BINDING_JOB");
  if (e.rule_id !== b.rule_id) return held("BINDING_RULE");
  if (!sameRecord(e.run, b.run)) return held("BINDING_RUN");
  if (!sameRecord(e.candidate, b.candidate)) return held("BINDING_CANDIDATE");
  const main = phaseReason(o.main, b), post = phaseReason(o.post, b);
  if (main) return held(`MAIN_${main}`);
  if (post) return held(`POST_${post}`);
  if (o.cleanup === "missing") return held("CLEANUP_MISSING");
  if (o.cleanup === "failed") return held("CLEANUP_FAILED");
  if (o.mode !== "git") return held("MODE");
  if (o.history === "unknown" || e.job === "secret-scan" && o.history !== "complete") return held("HISTORY");
  if (o.producer === "candidate") return held("PRODUCER_CANDIDATE");
  if (o.producer === "unknown") return held("PRODUCER_UNKNOWN");
  if (o.pre_snapshot === null || o.post_snapshot === null) return held("SNAPSHOTS_MISSING");
  if (o.interval === "missing") return held("INTERVAL_MISSING");
  return held("METADATA_ONLY");
}

module.exports = { diagnoseCandidateCheckout };
