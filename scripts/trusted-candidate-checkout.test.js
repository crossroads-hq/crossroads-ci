"use strict";

// Synthetic metadata only: no filesystem, processes, providers or action calls.
const test = require("node:test");
const assert = require("node:assert/strict");
const { diagnoseCandidateCheckout: diagnose } = require("./trusted-candidate-checkout.cjs");
const sha = c => c.repeat(40), snap = "a".repeat(64);
const copy = value => structuredClone(value);
const bytes = value => Buffer.from(JSON.stringify(value));
const HOLDS = ["POLICY_ORIGIN", "SOURCE_AUTHORITY", "STARTUP", "CREDENTIALS", "CANDIDATE_BYTES",
  "INTERVAL", "CLEANUP", "PROMOTION", "CURRENTNESS", "ATTEMPT_PROVENANCE", "GRAPH_CLOSURE"];

function fixture(group = false) {
  const candidate = group ? {
    kind: "merge_group", action: "checks_requested", group_sha: sha("c"), base_sha: sha("b"),
    base_ref: "refs/heads/main", checkout_sha: sha("c"), ref: "refs/heads/gh-readonly-queue/main/pr-17-example",
  } : {
    kind: "pull_request", pull_request_number: "17", head_sha: sha("a"), base_sha: sha("b"),
    base_ref: "refs/heads/main", event_sha: sha("c"), checkout_sha: sha("c"), ref: "refs/pull/17/merge",
  };
  const expected = {
    repository: "crossroads-hq/crossroads-ci", repository_id: "1343918015",
    source: { repository_id: "1343918015", path: ".github/workflows/trusted-pr-validation.yml", sha: sha("d"), job_key: "context" },
    graph_version: "dyr01-s2-v1", action: { repository: "actions/checkout", sha: "3d3c42e5aac5ba805825da76410c181273ba90b1" },
    run: { id: "123", attempt: "1", job_id: "456" }, rule_id: "789", job: "scripts", candidate,
  };
  const phase = { run_id: "123", attempt: "1", job_id: "456", candidate_sha: sha("c"), result: "success" };
  return { schema_version: 1, expected, observed: {
    binding: copy(expected), main: copy(phase), post: copy(phase), cleanup: "claimed_complete",
    mode: "git", history: "complete", producer: "claimed_trusted", interval: "claimed_complete",
    pre_snapshot: snap, post_snapshot: snap,
  } };
}
const seen = new Set();
function check(input, reason) {
  const result = diagnose(input);
  assert.deepEqual(Object.keys(result), ["schema_version", "status", "class", "reason", "holds"]);
  assert.equal(result.schema_version, 1);
  assert.equal(result.status, "HELD");
  assert.equal(result.reason, reason);
  assert.equal(result.class, reason.startsWith("INPUT_") || reason.endsWith("_SCHEMA") ? "input_error" : "metadata_hold");
  assert.deepEqual(result.holds, HOLDS);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 1024);
  assert.deepEqual(diagnose(input), result, "deterministic metadata only");
  seen.add(reason);
  return result;
}
function variant(reason, change, group = false) {
  const f = fixture(group); change(f); return check(bytes(f), reason);
}

for (const group of [false, true]) test(`matching ${group ? "group" : "PR"} claims remain held`, () => {
  check(bytes(fixture(group)), "METADATA_ONLY");
  check(new Uint8Array(bytes(fixture(group))), "METADATA_ONLY");
});

test("byte boundary, encoding, grammar, depth and duplicate precedence", () => {
  for (const value of [null, undefined, "{}", {}, [], 1]) check(value, "INPUT_TYPE");
  check(Buffer.alloc(0), "INPUT_SIZE");
  const valid = bytes(fixture());
  check(Buffer.concat([valid, Buffer.alloc(16384 - valid.length, 32)]), "METADATA_ONLY");
  check(Buffer.concat([valid, Buffer.alloc(16385 - valid.length, 32)]), "INPUT_SIZE");
  check(Buffer.from([0xc3, 0x28]), "INPUT_UTF8");
  check(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), valid]), "INPUT_BOM");
  check(Buffer.from("[".repeat(9) + "]".repeat(9)), "INPUT_DEPTH");
  check(Buffer.from("[".repeat(8) + "]".repeat(8)), "INPUT_ROOT");
  for (const value of ["", " ", "{", "{} {}", '{"x":1,}', '{"x":"\\q"}', 'NaN']) {
    check(Buffer.from(value || " "), "INPUT_JSON");
  }
  check(Buffer.from('{"x":1,"\\u0078":2}'), "INPUT_DUPLICATE");
  check(Buffer.from('{"x":1,"x":2,}'), "INPUT_JSON");
  check(Buffer.from('{"x":1e400}'), "INPUT_NONFINITE");
  check(Buffer.from('{"x":1,"x":1e400}'), "INPUT_DUPLICATE");
  check(Buffer.from('{"a":{"x":1},"b":{"x":2}}'), "INPUT_ROOT");
  check(Buffer.from('{"x":"[{\\\"x\\\":0}]"}'), "INPUT_ROOT");
  for (const v of [null, [], true, 1, { schema_version: 2, expected: {}, observed: null }]) check(bytes(v), "INPUT_ROOT");
  const text = valid.toString();
  check(Buffer.from(text.replace('"run_id":"123"', '"run_id":"123","run_id":"123"')), "INPUT_DUPLICATE");
  check(Buffer.from(text.replace('"id":"123"', '"id":"123","\\u0069d":"123"')), "INPUT_DUPLICATE");
});

for (const side of ["expected", "observed"]) test(`${side} closed schema, canonical IDs and roles`, () => {
  const reason = side === "expected" ? "EXPECTED_SCHEMA" : "OBSERVED_SCHEMA";
  const binding = f => side === "expected" ? f.expected : f.observed.binding;
  for (const group of [false, true]) {
    for (const section of [null, "source", "action", "run", "candidate"]) {
      const f = fixture(group), b = binding(f), sample = section ? b[section] : b;
      for (const key of Object.keys(sample)) variant(reason, v => { const b = binding(v); delete (section ? b[section] : b)[key]; }, group);
      variant(reason, v => { const b = binding(v); (section ? b[section] : b).extra = "synthetic"; }, group);
    }
  }
  for (const invalid of ["0", "01", "-1", "1.0", "1e2", "1\n", "9007199254740992", "1".repeat(17), 123, true]) {
    variant(reason, f => { binding(f).run.id = invalid; });
  }
  variant("METADATA_ONLY", f => { binding(f).run.id = "9007199254740991";
    f.expected.run.id = f.observed.binding.run.id = f.observed.main.run_id = f.observed.post.run_id = "9007199254740991"; });
  for (const invalid of ["a".repeat(39), "a".repeat(41), "A".repeat(40), sha("a") + "\n", "main", 1]) {
    variant(reason, f => { binding(f).source.sha = invalid; });
  }
  variant(reason, f => { binding(f).run.job_id = "context"; });
  variant(reason, f => { binding(f).repository = "x".repeat(257); });
});

test("observation schema is validated independently, including phases and enums", () => {
  const example = fixture().observed;
  for (const section of [null, "main", "post"]) {
    const sample = section ? example[section] : example;
    for (const key of Object.keys(sample)) variant("OBSERVED_SCHEMA", f => { delete (section ? f.observed[section] : f.observed)[key]; });
    variant("OBSERVED_SCHEMA", f => { (section ? f.observed[section] : f.observed).extra = true; });
  }
  for (const key of ["cleanup", "mode", "history", "producer", "interval", "pre_snapshot", "post_snapshot"]) {
    variant("OBSERVED_SCHEMA", f => { f.observed[key] = "unsupported"; });
  }
  variant("OBSERVED_SCHEMA", f => { f.expected.source.sha = null; f.observed.main.attempt = "01"; });
});

for (const side of ["EXPECTED", "OBSERVED"]) test(`${side} profile is checked before matching`, () => {
  const b = f => side === "EXPECTED" ? f.expected : f.observed.binding;
  for (const key of ["repository", "repository_id"]) variant(`${side}_REPOSITORY`, f => { b(f)[key] = key.endsWith("_id") ? "42" : "example/other"; });
  for (const [key, value] of [["repository_id", "42"], ["path", ".github/workflows/other.yml"], ["job_key", "456"]]) {
    variant(`${side}_SOURCE`, f => { b(f).source[key] = value; });
  }
  for (const key of ["graph_version", "job"]) variant(`${side}_PROFILE`, f => { b(f)[key] = "unknown"; });
  for (const [key, value] of [["repository", "example/action"], ["sha", sha("a")]]) variant(`${side}_ACTION`, f => { b(f).action[key] = value; });
  variant(`${side}_CANDIDATE`, f => { b(f).candidate.checkout_sha = b(f).candidate.head_sha; });
  for (const group of [false, true]) variant(`${side}_CANDIDATE`, f => { b(f).candidate.base_ref = "refs/heads/other"; }, group);
  variant(`${side}_CANDIDATE`, f => { b(f).candidate.ref = "refs/pull/17/head"; });
  variant(`${side}_CANDIDATE`, f => { b(f).candidate.action = "destroyed"; }, true);
  variant(`${side}_CANDIDATE`, f => { b(f).candidate.checkout_sha = sha("a"); }, true);
  for (const ref of ["refs/heads/main", "refs/heads/gh-readonly-queue/main/", "refs/heads/gh-readonly-queue/main/x.lock", "refs/heads/gh-readonly-queue/main/a..b", "refs/heads/gh-readonly-queue/main/x\n"]) {
    variant(`${side}_CANDIDATE`, f => { b(f).candidate.ref = ref; }, true);
  }
});

test("null future selections stay explicit holds; they are never filled from observations", () => {
  for (const side of ["expected", "observed"]) for (const path of [["source", "sha"], ["run", "id"], ["run", "attempt"], ["run", "job_id"], ["rule_id"], ["candidate"]]) {
    variant(side === "expected" ? "EXPECTED_INCOMPLETE" : "OBSERVED_INCOMPLETE", f => {
      const b = side === "expected" ? f.expected : f.observed.binding;
      if (path.length === 1) b[path[0]] = null; else b[path[0]][path[1]] = null;
    });
  }
  variant("OBSERVED_MISSING", f => { f.observed = null; });
  variant("EXPECTED_INCOMPLETE", f => { f.observed = null; f.expected.source.sha = null; });
  variant("EXPECTED_REPOSITORY", f => { f.expected.source.sha = null; f.expected.repository_id = "42"; });
});

test("bindings distinguish source, policy, run, attempt, job and candidate", () => {
  for (const side of ["expected", "observed"]) variant("ATTEMPT", f => { (side === "expected" ? f.expected : f.observed.binding).run.attempt = "2"; });
  variant("BINDING_SOURCE", f => { f.observed.binding.source.sha = sha("a"); });
  variant("BINDING_JOB", f => { f.observed.binding.job = "secret-scan"; });
  variant("BINDING_RULE", f => { f.observed.binding.rule_id = "1234"; });
  for (const key of ["id", "job_id"]) variant("BINDING_RUN", f => { f.observed.binding.run[key] = "999"; });
  for (const key of ["head_sha", "base_sha"]) variant("BINDING_CANDIDATE", f => { f.observed.binding.candidate[key] = sha("f"); });
  variant("BINDING_CANDIDATE", f => { f.observed.binding.candidate = fixture(true).expected.candidate; });
  variant("BINDING_CANDIDATE", f => { f.observed.binding.candidate.event_sha = f.observed.binding.candidate.checkout_sha = sha("f"); });
  variant("METADATA_ONLY", f => { // Legitimately coincident roles are not rejected.
    const equal = f.expected.action.sha;
    for (const b of [f.expected, f.observed.binding]) {
      b.source.sha = equal;
      for (const key of ["head_sha", "base_sha", "event_sha", "checkout_sha"]) b.candidate[key] = equal;
    }
    f.observed.main.candidate_sha = f.observed.post.candidate_sha = equal;
  });
});

test("lifecycle, acquisition, history and producer claims never clear authority holds", () => {
  for (const phase of ["main", "post"]) {
    const prefix = phase.toUpperCase();
    variant(`${prefix}_MISSING`, f => { f.observed[phase] = null; });
    for (const key of ["run_id", "attempt", "job_id", "candidate_sha"]) variant(`${prefix}_BINDING`, f => {
      f.observed[phase][key] = key === "candidate_sha" ? sha("f") : "2";
    });
    for (const result of ["failed", "cancelled"]) variant(`${prefix}_FAILED`, f => { f.observed[phase].result = result; });
  }
  for (const cleanup of ["missing", "failed"]) variant(`CLEANUP_${cleanup.toUpperCase()}`, f => { f.observed.cleanup = cleanup; });
  for (const mode of ["rest", "unknown"]) variant("MODE", f => { f.observed.mode = mode; });
  variant("HISTORY", f => { f.expected.job = f.observed.binding.job = "secret-scan"; f.observed.history = "shallow"; });
  variant("HISTORY", f => { f.observed.history = "unknown"; });
  variant("METADATA_ONLY", f => { f.observed.history = "shallow"; });
  for (const producer of ["candidate", "unknown"]) variant(`PRODUCER_${producer.toUpperCase()}`, f => { f.observed.producer = producer; });
  for (const key of ["pre_snapshot", "post_snapshot"]) variant("SNAPSHOTS_MISSING", f => { f.observed[key] = null; });
  variant("INTERVAL_MISSING", f => { f.observed.interval = "missing"; }); // Equal hashes do not witness the interval.
  variant("METADATA_ONLY", f => { f.observed.post_snapshot = "b".repeat(64); }); // Neither do different hashes.
  variant("MAIN_FAILED", f => { f.observed.main.result = "failed"; f.observed.post = null; f.observed.mode = "rest"; });
});

test("key order, caller mutation and untrusted text cannot alter the fixed output", () => {
  const f = fixture();
  f.observed.binding.candidate = Object.fromEntries(Object.entries(f.observed.binding.candidate).reverse());
  const input = bytes(f), original = Buffer.from(input);
  const result = check(input, "METADATA_ONLY");
  assert.deepEqual(input, original);
  result.holds.length = 0; result.status = "changed";
  check(input, "METADATA_ONLY");
  const marker = "synthetic-private-note";
  f.observed.binding.source.path = marker;
  assert.ok(!JSON.stringify(check(bytes(f), "OBSERVED_SOURCE")).includes(marker));
});

test("all documented finite diagnostics are reachable and bounded", () => {
  const reasons = `INPUT_TYPE INPUT_SIZE INPUT_UTF8 INPUT_BOM INPUT_DEPTH INPUT_JSON INPUT_DUPLICATE INPUT_NONFINITE INPUT_ROOT
EXPECTED_SCHEMA OBSERVED_SCHEMA EXPECTED_REPOSITORY EXPECTED_SOURCE EXPECTED_PROFILE EXPECTED_ACTION EXPECTED_CANDIDATE
OBSERVED_REPOSITORY OBSERVED_SOURCE OBSERVED_PROFILE OBSERVED_ACTION OBSERVED_CANDIDATE EXPECTED_INCOMPLETE OBSERVED_MISSING
OBSERVED_INCOMPLETE ATTEMPT BINDING_SOURCE BINDING_JOB BINDING_RULE BINDING_RUN BINDING_CANDIDATE MAIN_MISSING MAIN_BINDING MAIN_FAILED
POST_MISSING POST_BINDING POST_FAILED CLEANUP_MISSING CLEANUP_FAILED MODE HISTORY PRODUCER_CANDIDATE PRODUCER_UNKNOWN SNAPSHOTS_MISSING
INTERVAL_MISSING METADATA_ONLY`.split(/\s+/);
  assert.deepEqual([...seen].sort(), reasons.sort());
});
