"use strict";

// Normalized-data consistency only. No provider data or policy is authenticated.
const REPOSITORY_ID = "1343918015";
const WORKFLOW_PATH = ".github/workflows/trusted-pr-validation.yml";
const GROUP_IDS = ["changes", "workflow-lint", "scripts", "supply-chain"];
const MODEL_KEYS = ["schema_version", "target_repository_id", "source", "event", "run", "candidate"];
const PR_KEYS = ["kind", "pull_request_number", "head_sha", "base_sha", "base_ref", "event_sha", "checkout_sha", "ref"];
const GROUP_KEYS = ["kind", "group_sha", "base_sha", "base_ref", "checkout_sha", "ref"];

function dataField(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor !== undefined && descriptor.enumerable && Object.hasOwn(descriptor, "value");
}

function record(value, keys) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every(key => keys.includes(key) && dataField(value, key));
}

function whole(value, pattern) {
  // Comparing the entire match also rejects a final newline admitted by `$`.
  return typeof value === "string" && pattern.exec(value)?.[0] === value;
}

function decimal(value) { return whole(value, /^[1-9][0-9]*$/); }
function sha(value) { return whole(value, /^[a-f0-9]{40}$/); }

function candidateShape(candidate) {
  if (candidate === null || typeof candidate !== "object") return false;
  const keys = candidate.kind === "pull_request" ? PR_KEYS : candidate.kind === "merge_group" ? GROUP_KEYS : null;
  if (keys === null || !record(candidate, keys)) return false;
  return keys.every(key => key.endsWith("_sha") ? sha(candidate[key]) : key === "pull_request_number" ? decimal(candidate[key]) : typeof candidate[key] === "string");
}

function model(value, observed) {
  if (!record(value, observed ? [...MODEL_KEYS, "jobs"] : MODEL_KEYS)) return false;
  return value.schema_version === 1 && decimal(value.target_repository_id) &&
    record(value.source, ["repository_id", "path", "sha"]) && decimal(value.source.repository_id) &&
    typeof value.source.path === "string" && sha(value.source.sha) && typeof value.event === "string" &&
    record(value.run, ["id", "attempt"]) && decimal(value.run.id) && decimal(value.run.attempt) && candidateShape(value.candidate);
}

function jobsShape(jobs) {
  if (!Array.isArray(jobs) || Object.getPrototypeOf(jobs) !== Array.prototype) return false;
  if (Reflect.ownKeys(jobs).length !== jobs.length + 1) return false;
  for (let i = 0; i < jobs.length; i++) {
    if (!dataField(jobs, String(i)) || !record(jobs[i], ["id", "result"]) ||
        typeof jobs[i].id !== "string" || typeof jobs[i].result !== "string") return false;
  }
  return true;
}

function mergeGroupRef(ref) {
  const prefix = "refs/heads/gh-readonly-queue/main/";
  if (!ref.startsWith(prefix) || ref.length === prefix.length || /[^\x21-\x7e]|[~^:?*\[\\]/.test(ref) ||
      ref.includes("..") || ref.includes("@{")) return false;
  return ref.split("/").every(part => part.length > 0 && !part.startsWith(".") && !part.endsWith(".") && !part.endsWith(".lock"));
}

function candidateContext(candidate, event) {
  if (candidate.kind !== event || candidate.base_ref !== "refs/heads/main") return false;
  if (event === "pull_request") {
    return candidate.event_sha === candidate.checkout_sha && candidate.ref === `refs/pull/${candidate.pull_request_number}/merge`;
  }
  return event === "merge_group" && candidate.group_sha === candidate.checkout_sha && mergeGroupRef(candidate.ref);
}

function eventAllowed(event) { return event === "pull_request" || event === "merge_group"; }
function rejected(reason) { return { state: "rejected", reason }; }

/** Compare explicit normalized plain data; a matching result grants no authority. */
function evaluateTrustedGate(expected, observed) {
  if (!model(expected, false) || !model(observed, true) || !jobsShape(observed.jobs)) return rejected("INVALID_MODEL");
  if (expected.target_repository_id !== REPOSITORY_ID || expected.source.repository_id !== REPOSITORY_ID ||
      expected.source.path !== WORKFLOW_PATH || !eventAllowed(expected.event) ||
      !candidateContext(expected.candidate, expected.event)) return rejected("INVALID_POLICY");
  if (observed.target_repository_id !== REPOSITORY_ID) return rejected("WRONG_REPOSITORY");
  if (observed.source.repository_id !== expected.source.repository_id || observed.source.path !== expected.source.path ||
      observed.source.sha !== expected.source.sha) return rejected("WRONG_SOURCE");
  if (observed.event !== expected.event) return rejected("WRONG_EVENT");
  if (observed.run.id !== expected.run.id || observed.run.attempt !== expected.run.attempt) return rejected("WRONG_RUN");
  if (!candidateContext(observed.candidate, observed.event) ||
      Object.keys(expected.candidate).some(key => observed.candidate[key] !== expected.candidate[key])) return rejected("WRONG_CANDIDATE");
  if (observed.jobs.length !== GROUP_IDS.length) return rejected("INCOMPLETE_JOB_SET");
  const seen = new Set();
  for (const job of observed.jobs) {
    if (seen.has(job.id)) return rejected("DUPLICATE_JOB");
    if (!GROUP_IDS.includes(job.id)) return rejected("UNEXPECTED_JOB");
    seen.add(job.id);
  }
  if (observed.jobs.some(job => job.result !== "success")) return rejected("NON_SUCCESS_RESULT");
  return { state: "consistent_unaccepted", reason: "POLICY_MATCH_NOT_AUTHENTICATED" };
}

module.exports = { evaluateTrustedGate };
