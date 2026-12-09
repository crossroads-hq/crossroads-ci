"use strict";

// Finite source-data checks and synthetic comparisons only. This test-local
// model is not a parser, helper, wrapper, harness, receipt or native adapter.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { evaluateTrustedGate } = require("./trusted-gate-policy");
const read = p => JSON.parse(fs.readFileSync(path.join(__dirname, "..", p)));
const spec = read("templates/trusted-pr-validation.helpers.json");
const prior = read("templates/trusted-pr-validation.inventory.json");
const template = read("templates/trusted-pr-validation.template.json");
const clone = x => structuredClone(x);
const GROUPS = ["changes", "workflow-lint", "scripts", "supply-chain"];
const MATCH = { state:"consistent_unaccepted", reason:"POLICY_MATCH_NOT_AUTHENTICATED" };
const keys = (x, names) => assert.deepEqual(Object.keys(x).sort(), names.split(" ").sort());
const unique = xs => assert.equal(new Set(xs).size, xs.length);

function inspect(s) {
  keys(s, "schema_version kind version closure implementation future_workflow_sha bounds sources facts helper_profiles requirements_status obligations reject_conditions coverage identity unresolved_s2_leaves remaining_proof");
  assert.equal(s.schema_version, 1); assert.equal(s.version, "dyr01-s4-v1");
  assert.equal(s.kind, "INERT_HELPER_REQUIREMENTS_NO_HARNESS");
  assert.equal(s.closure, "UNVERIFIED_DO_NOT_WIRE"); assert.equal(s.implementation, "UNIMPLEMENTED");
  assert.equal(s.future_workflow_sha, null); assert.equal(s.requirements_status, "SPECIFIED_NOT_ENFORCED");
  assert.deepEqual(s.bounds, {source_file_limit:12, source_files:10, reused_s3_files:5, new_source_files:5, recursive_crawl:false, upstream_execution:false, installed_runtime_equality:"UNVERIFIED"});
  assert.equal(s.sources.length, 10); unique(s.sources.map(x => x.id));
  const revisions = {"rhysd/actionlint":["1.7.12", "914e7df21a07ef503a81201c76d2b11c789d3fca"], "koalaman/shellcheck":["0.11.0", "aac0823e6b58f8a499e856e93738082691cbf212"], "PyCQA/pyflakes":["4.0.2", "4756a379502d8692cc5023f1b19aa92d190bfb3d"]};
  for (const x of s.sources) {
    keys(x, "id repository version commit root_tree path blob sha256 bytes url lines");
    assert.deepEqual([x.version, x.commit], revisions[x.repository]);
    for (const k of ["commit", "root_tree", "blob"]) assert.match(x[k], /^[a-f0-9]{40}$/u);
    assert.match(x.sha256, /^[a-f0-9]{64}$/u);
    assert.ok(Number.isSafeInteger(x.bytes) && x.bytes > 0 && Number.isSafeInteger(x.lines) && x.lines > 0);
    assert.ok(!x.path.startsWith("/") && !x.path.split("/").includes(".."));
    assert.equal(x.url, `https://github.com/${x.repository}/blob/${x.commit}/${x.path}`);
  }
  for (const p of prior.configuration_sources.filter(x => ["rhysd/actionlint", "koalaman/shellcheck", "PyCQA/pyflakes"].includes(x.repository))) {
    const x = s.sources.find(x => x.repository === p.repository && x.path === p.path);
    for (const k of ["commit", "blob", "sha256", "bytes"]) assert.equal(x[k], p[k]);
  }
  assert.deepEqual(s.facts.map(x => x.id), ["selection", "lookup-prefix", "process-io", "exit-loss", "shellcheck-applicability", "shellcheck-call", "pyflakes-call", "completion", "diagnostics-command-exit", "shellcheck-cli-controls", "pyflakes-cli-controls"]);
  for (const f of s.facts) {
    keys(f, "id classification refs claim"); assert.equal(f.classification, "SOURCE_OBSERVED_WITH_EXPLICIT_LIMITS");
    assert.ok(f.claim.length > 80 && f.refs.length > 0);
    for (const r of f.refs) {
      keys(r, "source start end"); const x = s.sources.find(x => x.id === r.source);
      assert.ok(x && Number.isSafeInteger(r.start) && Number.isSafeInteger(r.end) && r.start > 0 && r.end >= r.start && r.end <= x.lines);
    }
  }
  assert.deepEqual(s.helper_profiles.map(x => x.id), ["shellcheck", "pyflakes"]);
  for (const h of s.helper_profiles) {
    keys(h, "id selector generated_argv configured_prefix stdin output environment cwd");
    assert.equal(h.selector, `-${h.id}`); assert.equal(h.configured_prefix, "PREPENDED_AFTER_LOOKUP_OR_COMMAND_STRING_PARSE");
    assert.equal(h.environment, "NO_EXPLICIT_ENV_IN_PROCESS_SOURCE"); assert.equal(h.cwd, "NO_EXPLICIT_DIR_IN_PROCESS_SOURCE");
  }
  assert.deepEqual(s.helper_profiles[0].generated_argv, ["--norc", "-f", "json", "-x", "--shell", "<bash-or-sh>", "-e", "SC1091,SC2194,SC2050,SC2153,SC2154,SC2157,SC2043", "-"]);
  assert.deepEqual(s.helper_profiles[1].generated_argv, []);
  assert.equal(s.helper_profiles[0].output, "STDOUT_JSON"); assert.equal(s.helper_profiles[1].output, "COMBINED_STDOUT_STDERR");
  assert.equal(s.helper_profiles[0].stdin, "SETUP_PLUS_SANITIZED_RUN_PLUS_NEWLINE"); assert.equal(s.helper_profiles[1].stdin, "SANITIZED_RUN");
  keys(s.obligations, "selection propagation environment inventory applicability completion output diagnostics groups authority");
  for (const text of Object.values(s.obligations)) assert.ok(text.length > 80);
  assert.deepEqual(s.reject_conditions, ["missing_helper", "empty_helper", "disabled_helper", "unresolved_helper", "wrong_helper", "constructor_failure", "spawn_failure", "pipe_failure", "wait_failure", "unsupported_exit", "unknown_exit", "malformed_output", "incomplete_output", "missing_invocation", "pending_invocation", "missing_completion", "pending_completion", "cancelled", "timed_out", "swallowed_diagnostic", "swallowed_error", "unknown_applicability", "source_mismatch", "argv_mismatch", "config_mismatch", "stdin_mismatch", "environment_mismatch", "cwd_mismatch", "duplicate_unit", "extra_unit", "missing_unit", "incomplete_inventory"]);
  assert.deepEqual(s.coverage, {unit:"SOURCE_BOUND_WORKFLOW_JOB_STEP_HELPER_PAIR", actual_expected_inventory:"NOT_DERIVED_NO_RUNTIME_ADAPTER", applicable:"INVOCATION_AND_TERMINAL_COMPLETION_REQUIRED", not_applicable:"TRUSTED_SOURCE_BOUND_REASON_REQUIRED", unknown:"REJECT", direct_groups:GROUPS, direct_success_only:true, allow_skipped:[], positive_state:MATCH.state, positive_reason:MATCH.reason, candidate_output_authority:false});
  assert.deepEqual(s.identity, template.identity); assert.deepEqual(s.unresolved_s2_leaves, prior.unresolved_s2_leaves);
  assert.equal(s.unresolved_s2_leaves.length, 15); assert.equal(s.remaining_proof.length, 7);
}

// Expected data is an EXTERNAL symbolic policy input, never derived from
// observed success. Neither side has authenticated provenance in this model.
function compareFixture(e, o) {
  try {
    keys(e, "gate graph_version inventory_source units");
    keys(o, "gate graph_version inventory_source units descendants");
    assert.deepEqual(evaluateTrustedGate(e.gate, o.gate), MATCH);
    assert.equal(e.graph_version, template.graph_version); assert.equal(o.graph_version, e.graph_version);
    assert.match(e.inventory_source, /^[a-f0-9]{64}$/u); assert.equal(o.inventory_source, e.inventory_source);
    assert.ok(e.units.length > 0 && e.units.length <= 6); unique(e.units.map(u => u.id));
    assert.equal(o.units.length, e.units.length); unique(o.units.map(u => u.id));
    keys(o.descendants, spec.unresolved_s2_leaves.join(" "));
    for (const leaf of spec.unresolved_s2_leaves) assert.equal(o.descendants[leaf], "synthetic_only");
    for (const u of e.units) {
      keys(u, "id helper applicability reason identity");
      assert.ok(["shellcheck", "pyflakes"].includes(u.helper));
      assert.ok(["APPLICABLE", "NOT_APPLICABLE"].includes(u.applicability));
      assert.equal(typeof u.reason, "string"); assert.ok(u.reason.length > 0);
      keys(u.identity, "source config executable argv stdin environment cwd");
      for (const k of ["source", "config", "executable", "stdin", "environment", "cwd"]) assert.match(u.identity[k], /^[a-f0-9]{64}$/u);
      assert.ok(Array.isArray(u.identity.argv) && u.identity.argv.every(x => typeof x === "string"));
      const r = o.units.find(r => r.id === u.id); assert.ok(r);
      keys(r, "id helper applicability reason identity selection constructor spawn invocation completion exit output diagnostics error faults");
      for (const k of ["helper", "applicability", "reason", "identity"]) assert.deepEqual(r[k], u[k]);
      assert.deepEqual(r.faults, []);
      if (u.applicability === "NOT_APPLICABLE") {
        for (const k of ["selection", "constructor", "spawn", "invocation", "completion", "exit", "output", "diagnostics", "error"]) assert.equal(r[k], null);
      } else {
        assert.equal(r.selection, "enabled"); assert.equal(r.constructor, "ok"); assert.equal(r.spawn, "ok");
        assert.equal(r.invocation, "completed"); assert.equal(r.completion, "completed");
        assert.equal(r.exit, 0); assert.equal(r.output, "well_formed_complete_no_issues");
        assert.equal(r.diagnostics, 0); assert.equal(r.error, null);
      }
    }
    return MATCH;
  } catch { return { state:"rejected", reason:"INCOMPLETE_OR_INCONSISTENT_SYNTHETIC_COVERAGE" }; }
}

const sha = c => c.repeat(40), digest = c => c.repeat(64);
function fixture(event = "pull_request") {
  const candidate = event === "pull_request" ? {kind:event, pull_request_number:"17", head_sha:sha("a"), base_sha:sha("b"), base_ref:"refs/heads/main", event_sha:sha("c"), checkout_sha:sha("c"), ref:"refs/pull/17/merge"} : {kind:event, group_sha:sha("d"), base_sha:sha("b"), base_ref:"refs/heads/main", checkout_sha:sha("d"), ref:"refs/heads/gh-readonly-queue/main/pr-17-example"};
  const gate = {schema_version:1, target_repository_id:"1343918015", source:{repository_id:"1343918015", path:".github/workflows/trusted-pr-validation.yml", sha:sha("e")}, event, run:{id:"7", attempt:"1"}, candidate};
  const units = ["shellcheck", "pyflakes"].flatMap(helper => ["bash", "python"].map(shell => ({id:`synthetic.yml:build:${shell}:${helper}`, helper, applicability:(helper === "shellcheck" ? shell === "bash" : shell === "python") ? "APPLICABLE" : "NOT_APPLICABLE", reason:`synthetic source classifies ${shell}`, identity:{source:digest("1"), config:digest("2"), executable:digest("3"), argv:helper === "shellcheck" ? ["--norc", "-f", "json", "-x", "--shell", "bash", "-e", "SC1091,SC2194,SC2050,SC2153,SC2154,SC2157,SC2043", "-"] : [], stdin:digest("4"), environment:digest("5"), cwd:digest("6")}})));
  const e = {gate, graph_version:template.graph_version, inventory_source:digest("7"), units};
  const o = {...clone(e), gate:{...clone(gate), jobs:GROUPS.map(id => ({id, result:"success"}))}, units:units.map(u => ({...clone(u), ...Object.fromEntries(["selection", "constructor", "spawn", "invocation", "completion", "exit", "output", "diagnostics", "error"].map(k => [k, null])), faults:[], ...(u.applicability === "APPLICABLE" ? {selection:"enabled", constructor:"ok", spawn:"ok", invocation:"completed", completion:"completed", exit:0, output:"well_formed_complete_no_issues", diagnostics:0} : {})})), descendants:Object.fromEntries(spec.unresolved_s2_leaves.map(x => [x, "synthetic_only"]))};
  return [e, o];
}
test("finite inert spec and inherited identity/mandatory obligations", () => inspect(spec));
for (const event of ["pull_request", "merge_group"]) test(`${event}: bounded match remains unaccepted`, () => {const [e,o] = fixture(event), before = clone([e,o]); assert.deepEqual(compareFixture(e,o), MATCH); assert.deepEqual([e,o], before);});
test("self-consistent forgery is explicitly non-authenticating", () => {const [e,o] = fixture(); e.inventory_source = o.inventory_source = digest("f"); for (const u of e.units) u.identity.executable = digest("a"); o.units.forEach((u,i) => {u.identity = clone(e.units[i].identity);}); assert.deepEqual(compareFixture(e,o), MATCH);});

function rejects(name, mutate) { test(name, () => {const [e,o] = fixture(); mutate(e,o); assert.equal(compareFixture(e,o).state, "rejected");}); }
for (const condition of spec.reject_conditions) rejects(`rejects declared fault ${condition}`, (e,o) => {o.units[0].faults.push(condition);});
for (const index of [0,3]) {
  for (const key of Object.keys(fixture()[1].units[index])) rejects(`unit ${index} missing ${key}`, (e,o) => {delete o.units[index][key];});
  for (const key of ["source", "config", "executable", "argv", "stdin", "environment", "cwd"]) rejects(`unit ${index} mismatched ${key}`, (e,o) => {o.units[index].identity[key] = key === "argv" ? ["candidate-flag"] : digest("f");});
  for (const [key, values] of Object.entries({selection:[null,"", "disabled", "unresolved", "wrong"], constructor:[null,"failed"], spawn:[null,"failed"], invocation:[null,"pending"], completion:[null,"pending","cancelled","timed_out"], exit:[null,-1,1,2,3,4,99,"0"], output:[null,"null_json","malformed","incomplete","unmatched_pyflakes","empty_unknown"], diagnostics:[null,1], error:["swallowed", "failed"]})) {
    for (const value of values) rejects(`unit ${index} rejects ${key}=${String(value)}`, (e,o) => {o.units[index][key] = value;});
  }
}
for (const key of Object.keys(fixture()[0].gate)) rejects(`missing context ${key}`, (e,o) => {delete o.gate[key];});
for (const key of ["target_repository_id", "source", "event", "run", "candidate"]) rejects(`context mismatch ${key}`, (e,o) => {o.gate[key] = null;});
for (const key of Object.keys(fixture()[0].gate.candidate)) rejects(`PR ${key} identity drift`, (e,o) => {o.gate.candidate[key] = "wrong";});
for (const key of Object.keys(fixture("merge_group")[0].gate.candidate)) test(`merge-group ${key} identity drift`, () => {const [e,o] = fixture("merge_group"); o.gate.candidate[key] = "wrong"; assert.equal(compareFixture(e,o).state, "rejected");});
for (const key of ["id", "attempt"]) rejects(`run ${key} drift`, (e,o) => {o.gate.run[key] = "99";});
for (const key of ["repository_id", "path", "sha"]) rejects(`source ${key} drift`, (e,o) => {o.gate.source[key] = "wrong";});
for (const leaf of spec.unresolved_s2_leaves) rejects(`parent success cannot hide missing ${leaf}`, (e,o) => {delete o.descendants[leaf];});
for (const group of GROUPS) for (const result of ["skipped","failure","cancelled",null,"unknown"]) rejects(`${group} ${result} cannot be exempted`, (e,o) => {o.gate.jobs.find(j => j.id === group).result = result;});
for (const [name, mutate] of [
  ["zero outer exit without helper coverage", (e,o) => {o.units = [];}],
  ["missing unit", (e,o) => {o.units.pop();}], ["extra unit", (e,o) => {o.units.push(clone(o.units[0]));}],
  ["duplicate unit", (e,o) => {o.units[1] = clone(o.units[0]);}],
  ["unknown expected applicability", (e,o) => {e.units[0].applicability = "UNKNOWN";}],
  ["silent disable as not applicable", (e,o) => {o.units[0].applicability = "NOT_APPLICABLE";}],
  ["unbound not applicable reason", (e,o) => {e.units[1].reason = o.units[1].reason = "";}],
  ["unexpected invocation for not applicable", (e,o) => {o.units[1].invocation = "completed";}],
  ["only direct --norc", (e,o) => {o.units[0].identity.argv = o.units[0].identity.argv.filter(x => x !== "--norc");}],
  ["unbound prefix arguments", (e,o) => {o.units[0].identity.argv.unshift("--exclude=all");}],
  ["graph drift", (e,o) => {o.graph_version = "other";}], ["source inventory drift", (e,o) => {o.inventory_source = digest("f");}],
  ["invented authority flag", (e,o) => {o.authenticated = true;}],
]) rejects(name, mutate);
for (const [name, mutate] of [
  ["wire", s => {s.on = "pull_request";}], ["closure", s => {s.closure = "VERIFIED";}],
  ["runtime equality", s => {s.bounds.installed_runtime_equality = "VERIFIED";}],
  ["recursive crawl", s => {s.bounds.recursive_crawl = true;}], ["source substitution", s => {s.sources[0].commit = "main";}],
  ["inherited byte drift", s => {s.sources[0].sha256 = digest("f");}], ["invalid citation", s => {s.facts[0].refs[0].end = 99999;}],
  ["lost --norc", s => {s.helper_profiles[0].generated_argv.shift();}], ["invented Pyflakes flag", s => {s.helper_profiles[1].generated_argv.push("--isolated");}],
  ["environment overclaim", s => {s.helper_profiles[0].environment = "SEALED";}], ["enforcement", s => {s.requirements_status = "ENFORCED";}],
  ["lost failure", s => {s.reject_conditions.pop();}], ["lost obligation", s => {delete s.obligations.output;}],
  ["direct skip", s => {s.coverage.allow_skipped.push("scripts");}], ["candidate authority", s => {s.coverage.candidate_output_authority = true;}],
  ["future SHA", s => {s.future_workflow_sha = sha("a");}], ["identity conflation", s => {s.identity.pull_request.pop();}],
  ["lost descendant", s => {s.unresolved_s2_leaves.pop();}],
]) test(`spec rejects ${name}`, () => {const s = clone(spec); mutate(s); assert.throws(() => inspect(s));});
