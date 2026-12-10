"use strict";

// Static JSON inspection and finite synthetic models only. Never execute a
// blueprint operation, candidate code, provider request or operational helper.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const templatePath = "templates/trusted-pr-validation.template.json";
const bytes = fs.readFileSync(path.join(root, templatePath));
const template = JSON.parse(bytes);
const graph = JSON.parse(fs.readFileSync(path.join(root, "templates/trusted-pr-validation.graph.json")));
const GROUPS = ["changes", "workflow-lint", "scripts", "supply-chain"];
// Zones are pinned by job id, not taken from each job's own label, so relabelling
// a trusted job as candidate cannot lift the candidate-code restrictions below.
const TRUSTED_JOBS = ["context", "changes", "lockfile-applicability", "supply-chain", "evaluator"];
// Conditions are pinned by job id too. Only the gate (evaluator) runs after a failed
// need; every other job keeps the success condition, so a rejected context skips the
// candidate jobs instead of letting them check out and execute candidate code.
const GATE_CONDITION = "!cancelled()", DEFAULT_CONDITION = "success()";
const conditionOf = id => id === "evaluator" ? GATE_CONDITION : DEFAULT_CONDITION;
const copy = value => structuredClone(value);
const sha = (value, size) => typeof value === "string" && new RegExp(`^[a-f0-9]{${size}}$`, "u").test(value) && value.length === size;

function acyclic(nodes, edges) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  assert.equal(byId.size, nodes.length, "duplicate identity");
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    assert.ok(byId.has(id), `missing dependency ${id}`);
    assert.ok(!visiting.has(id), "cycle");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const child of byId.get(id)[edges]) visit(child);
    visiting.delete(id); visited.add(id);
  }
  for (const id of byId.keys()) visit(id);
  return visited;
}

function inspect(t, g) {
  assert.deepEqual(Object.keys(t).sort(), ["schema_version","kind","graph_version","source_policy","target","identity","direct_groups","direct_success_only","allow_skipped","capabilities","candidate_inputs","trusted_inputs","forbidden_trusted_inputs","jobs"].sort());
  assert.equal(t.schema_version, 1); assert.equal(g.schema_version, 1);
  assert.equal(t.kind, "INERT_BLUEPRINT_NO_EXECUTOR");
  assert.equal(g.template_path, templatePath);
  assert.equal(g.template_sha256, crypto.createHash("sha256").update(bytes).digest("hex"));
  assert.equal(t.graph_version, g.graph_version);
  assert.equal(g.closure, "UNVERIFIED_DO_NOT_WIRE");
  assert.deepEqual(t.direct_groups, GROUPS);
  assert.equal(t.direct_success_only, true);
  assert.deepEqual(t.allow_skipped, []);
  assert.deepEqual(t.capabilities, { persist_checkout_credentials:false, inherited_secrets:false, write:false, oidc:false, app_keys:false, environments:false, credential_fallback:false });
  assert.deepEqual(t.source_policy, { repository_id:"1343918015", path:".github/workflows/trusted-pr-validation.yml", sha:null, selection:"external repository/path/full SHA; never moving main" });
  assert.deepEqual(t.target, { repository_id:"1343918015", ref:"refs/heads/main", events:["pull_request","merge_group"], same_repository_pr_only:true });
  assert.deepEqual(t.identity, { envelope:["source.repository_id","source.path","source.sha","target_repository_id","event","run.id","run.attempt","graph_version"], pull_request:["pull_request_number","head_sha","base_sha","base_ref","event_sha","checkout_sha","ref"], merge_group:["group_sha","base_sha","base_ref","checkout_sha","ref"], checkout_binding:"PR checkout_sha=event_sha; merge_group checkout_sha=group_sha; never head_sha substitution" });
  assert.deepEqual(t.trusted_inputs, ["reviewed governed immutable source/config", "server event/context", "complete same-run/attempt native scheduler results"]);
  assert.deepEqual(t.forbidden_trusted_inputs, ["candidate checkout/code/hooks", "candidate cache/artifact/workspace", "candidate outputs/stdout/receipts as authority"]);
  assert.deepEqual(g.applicability_rules, { dependency_diff:{pull_request:"required",merge_group:"not_applicable_pr_only"},lockfiles:{osv_scan:false,npm_audit:false,new_lockfile:"block_profile"},unknown:"unverified" });
  acyclic(t.jobs, "needs"); acyclic(g.leaves, "requires");
  assert.deepEqual(g.jobs, t.jobs.map(j => ({ id:j.id, needs:j.needs, steps:j.steps, matrix_instances:[j.id] })));
  assert.deepEqual(g.nested_reusable_calls, []);
  const leaves = new Map(g.leaves.map(l => [l.id, l]));
  const sources = new Set(["blueprint", "unresolved", ...g.sources.map(s => s.id)]);
  const reached = new Set();
  function reach(id) { assert.ok(leaves.has(id)); if (reached.has(id)) return; reached.add(id); leaves.get(id).requires.forEach(reach); }
  function closure(steps) {
    const seen = new Set();
    const walk = id => { if (seen.has(id)) return; seen.add(id); leaves.get(id).requires.forEach(walk); };
    steps.forEach(walk);
    return seen;
  }
  for (const j of t.jobs) {
    assert.deepEqual(Object.keys(j).sort(), ["id","needs","zone","runner","fresh_vm","permissions","condition","continue_on_error","matrix","steps"].sort());
    assert.equal(j.zone, TRUSTED_JOBS.includes(j.id) ? "trusted" : "candidate", `zone of ${j.id} is pinned`);
    assert.equal(j.runner, "ubuntu-24.04"); assert.equal(j.fresh_vm, true);
    assert.equal(j.condition, conditionOf(j.id), `condition of ${j.id} is pinned`);
    assert.equal(j.continue_on_error, false); assert.equal(j.matrix, null);
    assert.deepEqual(j.permissions, j.zone === "trusted" ? { contents:"read", actions:"read" } : { contents:"read" });
    assert.ok(j.steps.length > 0); j.steps.forEach(reach);
    if (j.zone === "trusted") for (const id of closure(j.steps)) {
      // Transitive: no operation reachable from a trusted job may check out or consume candidate bytes.
      assert.ok(id !== "candidate-checkout" && !("candidate" in leaves.get(id)), `trusted ${j.id} reaches candidate operation ${id}`);
    }
  }
  assert.equal(reached.size, leaves.size, "every leaf must be reachable and classified");
  for (const l of g.leaves) { assert.ok(sources.has(l.source)); assert.ok(["specified","unverified","unimplemented"].includes(l.status)); }
  for (const s of g.sources) { assert.ok(sha(s.commit,40)); assert.ok(sha(s.blob,40)); assert.ok(sha(s.sha256,64)); assert.ok(!s.path.includes("..")); }
  for (const tool of g.tools) assert.ok(sha(tool.sha256,64));
  const evaluator = t.jobs.find(j => j.id === "evaluator");
  assert.deepEqual(new Set(evaluator.needs), new Set(t.jobs.filter(j => j.id !== "evaluator").map(j => j.id)));
  for (const id of GROUPS) assert.ok(t.jobs.some(j => j.id === id));
  return reached;
}

// This model checks a necessary condition only, never native authenticity.
function model(results, proofs) {
  if (graph.jobs.some(j => results[j.id] !== "success")) return "rejected";
  if (graph.leaves.some(l => proofs[l.id] !== "verified")) return "unverified";
  return "consistent_unaccepted";
}
const success = Object.fromEntries(graph.jobs.map(j => [j.id, "success"]));
const fabricated = Object.fromEntries(graph.leaves.map(l => [l.id, "verified"]));

test("inert placement, finite graph, exact edges, source pins and restrictions", () => inspect(template, graph));
// Finite model of native scheduling: a job whose condition is the success default is
// skipped unless every need succeeded; the gate condition runs it regardless.
function schedule(failed) {
  const results = {};
  for (const id of acyclic(template.jobs, "needs")) {
    const j = template.jobs.find(x => x.id === id);
    const runs = j.condition === GATE_CONDITION || j.needs.every(n => results[n] === "success");
    results[id] = !runs ? "skipped" : id === failed ? "failure" : "success";
  }
  return results;
}
for (const failed of ["context", "changes"]) test(`failed ${failed}: no candidate job runs, gate runs and rejects`, () => {
  const results = schedule(failed);
  for (const j of template.jobs.filter(x => x.zone === "candidate")) assert.equal(results[j.id], "skipped", j.id);
  assert.equal(results.evaluator, "success");
  assert.equal(model(results, fabricated), "rejected");
});
test("all successful parents cannot cover unresolved mandatory leaves", () => assert.equal(model(success, {}), "unverified"));
test("even fabricated matching proof strings cannot establish authenticity", () => assert.equal(model(success, fabricated), "consistent_unaccepted"));
function applicability(event, dependencyOutcome, newLockfile) {
  const rule = graph.applicability_rules.dependency_diff[event];
  if (rule === undefined || typeof newLockfile !== "boolean") return "unverified";
  if (newLockfile) return "rejected";
  return dependencyOutcome === (rule === "required" ? "executed_success" : "not_applicable_pr_only") ? "consistent_unaccepted" : "rejected";
}
for (const event of ["pull_request","merge_group"]) {
  test(`${event}: docs-only still requires all direct groups`, () => assert.equal(model({...success,scripts:"skipped"},fabricated),"rejected"));
  test(`${event}: explicit nested applicability`, () => assert.equal(applicability(event,event === "pull_request" ? "executed_success" : "not_applicable_pr_only",false),"consistent_unaccepted"));
  test(`${event}: generic not-applicable rejected`, () => assert.equal(applicability(event,"not_applicable",false),"rejected"));
  test(`${event}: new lockfile invalidates disabled profile`, () => assert.equal(applicability(event,"executed_success",true),"rejected"));
}
test("unknown applicability is unverified", () => assert.equal(applicability("push","executed_success",false),"unverified"));
for (const j of graph.jobs) for (const result of [undefined,"failure","skipped","cancelled","neutral","timed_out","unknown"]) {
  test(`${j.id}: ${String(result)} cannot hide behind parent success`, () => assert.equal(model({ ...success, [j.id]:result }, fabricated), "rejected"));
}
for (const l of graph.leaves) test(`missing ${l.id} is unverified`, () => {
  const proofs = { ...fabricated }; delete proofs[l.id]; assert.equal(model(success, proofs), "unverified");
});
const mutations = [
  ["direct skip", t => t.allow_skipped.push("scripts")],
  ["hidden executor", t => t.on = "pull_request"],
  ["head substituted for event candidate", t => t.identity.pull_request.splice(4,1)],
  ["candidate authority", t => t.trusted_inputs.push("candidate receipts")],
  ["source SHA invention", t => t.source_policy.sha = "a".repeat(40)],
  ["write grant", t => t.jobs[2].permissions.contents = "write"],
  ["persist checkout token", t => t.capabilities.persist_checkout_credentials = true],
  ["candidate checkout in evaluator", t => t.jobs.at(-1).steps.push("candidate-checkout")],
  ["self-hosted runner", t => t.jobs[2].runner = "self-hosted"],
  ["single-CPU runner", t => t.jobs[2].runner = "ubuntu-slim"],
  ["hidden matrix", t => t.jobs[2].matrix = { x:[1,2] }],
  ["failure swallowed", t => t.jobs[2].continue_on_error = true],
  ["missing child need", t => t.jobs.at(-1).needs.pop()],
  ["unknown dependency", t => t.jobs[2].needs.push("absent")],
  ["cycle", t => t.jobs[0].needs.push("evaluator")],
  ["duplicate job", t => t.jobs.push(copy(t.jobs[0]))],
];
for (const [name, mutate] of mutations) test(`rejects ${name}`, () => {
  const t = copy(template); mutate(t); assert.throws(() => inspect(t, graph));
});
for (const [name, mutate] of [
  ["missing operation", g => g.leaves.pop()],
  ["unknown executable source", g => g.leaves[0].source = "absent"],
  ["unreachable operation", g => g.leaves.push({ id:"hidden", requires:[], source:"blueprint", status:"specified" })],
  ["mutable action pin", g => g.sources.at(-1).commit = "main"],
  ["false graph closure", g => g.closure = "verified"],
  ["template substitution", g => g.template_sha256 = "a".repeat(64)],
]) test(`rejects ${name}`, () => { const g = copy(graph); mutate(g); assert.throws(() => inspect(template,g)); });
// Condition pins: `!cancelled()` belongs to the gate only, and the gate must keep it.
for (const [name, id, condition] of [
  ["candidate job run after failed needs", "scripts", GATE_CONDITION],
  ["non-gate trusted job run after failed needs", "supply-chain", GATE_CONDITION],
  ["gate skipped by a failed need", "evaluator", DEFAULT_CONDITION],
]) test(`rejects ${name}`, () => {
  const t = copy(template); t.jobs.find(j => j.id === id).condition = condition;
  assert.throws(() => inspect(t, graph), new RegExp(`condition of ${id} is pinned`, "u"));
});
// Trust-zone bypasses: each mutation is otherwise self-consistent across template
// and graph, so it must be caught by the zone pin or the trusted closure check.
for (const [name, mutateT, mutateG, reason] of [
  ["evaluator relabelled candidate with candidate checkout", t => {
    const e = t.jobs.find(j => j.id === "evaluator");
    e.zone = "candidate"; e.permissions = { contents:"read" }; e.steps.push("candidate-checkout");
  }, g => g.jobs.find(j => j.id === "evaluator").steps.push("candidate-checkout"), /zone of evaluator is pinned/u],
  ["context relabelled candidate", t => {
    const c = t.jobs.find(j => j.id === "context");
    c.zone = "candidate"; c.permissions = { contents:"read" };
  }, () => {}, /zone of context is pinned/u],
  ["trusted leaf transitively requires candidate checkout", () => {},
    g => g.leaves.find(l => l.id === "native-evaluator").requires.push("candidate-checkout"),
    /trusted evaluator reaches candidate operation candidate-checkout/u],
]) test(`rejects ${name}`, () => {
  const t = copy(template), g = copy(graph); mutateT(t); mutateG(g);
  assert.throws(() => inspect(t, g), reason);
});
