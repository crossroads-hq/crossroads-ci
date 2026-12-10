"use strict";

// Finite JSON/source inspection and synthetic models only; no declared tool,
// action bundle, candidate, operational helper, process or network execution.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p));
const inventory = JSON.parse(read("templates/trusted-pr-validation.inventory.json"));
const config = JSON.parse(read("templates/trusted-pr-validation.configuration.json"));
const graph = JSON.parse(read("templates/trusted-pr-validation.graph.json"));
const template = JSON.parse(read("templates/trusted-pr-validation.template.json"));
const copy = x => structuredClone(x);
const sha256 = b => crypto.createHash("sha256").update(b).digest("hex");
const digest = (s, n) => assert.match(s, new RegExp(`^[a-f0-9]{${n}}$`, "u"));
const unique = xs => assert.equal(new Set(xs).size, xs.length);
const keys = (x, expected) => assert.deepEqual(Object.keys(x).sort(), expected.split(" ").sort());
const GROUPS = ["changes", "workflow-lint", "scripts", "supply-chain"];
const ACTIONS = [
  ["checkout", "actions/checkout", "3d3c42e5aac5ba805825da76410c181273ba90b1", ["main", "post"]],
  ["dependency", "actions/dependency-review-action", "bbc44d14a204704ccc493733616cd1e93a0321ec", ["main"]],
];

function inspect(i, c) {
  keys(i, "schema_version kind version closure s2 future_workflow_sha bounds actions tools configuration_sources unresolved_s2_leaves deferred limits");
  keys(c, "schema_version kind version inventory_path closure implementation future_workflow_sha authority origins requirements tool_configuration source_candidate_identity direct_groups direct_success_only allow_skipped closure_obligations");
  assert.equal(i.schema_version, 1); assert.equal(c.schema_version, 1);
  assert.equal(i.kind, "INERT_PERMITTED_INVENTORY_NO_EXECUTOR");
  assert.equal(c.kind, "INERT_GOVERNED_CONFIGURATION_SPEC_NO_HARNESS");
  assert.equal(i.version, "dyr01-s3-v1"); assert.equal(c.version, i.version);
  for (const x of [i, c]) { assert.equal(x.closure, "UNVERIFIED_DO_NOT_WIRE"); assert.equal(x.future_workflow_sha, null); }
  assert.equal(c.inventory_path, "templates/trusted-pr-validation.inventory.json");
  assert.deepEqual(i.bounds, { action_commits:2, unique_declared_entrypoint_blobs:2, entrypoint_roles:3, tools:5, configuration_source_files:7, recursive_crawl:false, third_party_source_in_repository:false });
  assert.deepEqual(i.s2.map(x => x.path), ["templates/trusted-pr-validation.template.json", "templates/trusted-pr-validation.graph.json"]);
  for (const s of i.s2) {
    keys(s, "commit path blob sha256 bytes");
    assert.equal(s.commit, "e7310be1e8636bc48108c729505750379043196c");
    const b = read(s.path);
    assert.equal(s.bytes, b.length); assert.equal(s.sha256, sha256(b));
    assert.equal(s.blob, crypto.createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex"));
  }
  assert.equal(graph.template_sha256, i.s2[0].sha256);
  assert.deepEqual(c.direct_groups, GROUPS); assert.deepEqual(template.direct_groups, GROUPS);
  assert.equal(c.direct_success_only, true); assert.deepEqual(c.allow_skipped, []);
  assert.deepEqual(i.unresolved_s2_leaves, graph.leaves.filter(l => l.status !== "specified").map(l => l.id));
  assert.equal(i.unresolved_s2_leaves.length, 15);
  assert.deepEqual(i.deferred, ["suite-expansion", "scan-semantics", "host-toolchain"]);
  assert.equal(i.actions.length, 2); unique(i.actions.map(a => a.id));
  for (const [index, [id, repo, commit, roles]] of ACTIONS.entries()) {
    const a = i.actions[index];
    keys(a, "id repository commit commit_sha256 root_tree dist_tree metadata entrypoints runtime binding behavior external_runtime commit_url root_tree_url dist_tree_url metadata_url entrypoint_url");
    assert.equal(a.id, id); assert.equal(a.repository, repo); assert.equal(a.commit, commit);
    for (const k of ["root_tree", "dist_tree"]) digest(a[k], 40);
    digest(a.commit_sha256, 64);
    assert.equal(a.commit_url, `https://api.github.com/repos/${repo}/git/commits/${commit}`);
    assert.equal(a.root_tree_url, `https://api.github.com/repos/${repo}/git/trees/${a.root_tree}`);
    assert.equal(a.dist_tree_url, `https://api.github.com/repos/${repo}/git/trees/${a.dist_tree}`);
    assert.equal(a.metadata_url, `https://raw.githubusercontent.com/${repo}/${commit}/action.yml`);
    assert.equal(a.entrypoint_url, `https://raw.githubusercontent.com/${repo}/${commit}/dist/index.js`);
    assert.equal(a.runtime, "node24"); assert.equal(a.binding, "RECOMPUTED_COMMIT_TREE_BLOB_BYTES");
    assert.equal(a.behavior, "UNVERIFIED"); assert.equal(a.external_runtime, "UNVERIFIED");
    assert.deepEqual(a.entrypoints.map(e => e.role), roles);
    for (const e of [a.metadata, ...a.entrypoints]) {
      keys(e, e.role ? "role path blob sha256 bytes" : "path blob sha256 bytes");
      digest(e.blob, 40); digest(e.sha256, 64); assert.ok(Number.isSafeInteger(e.bytes) && e.bytes > 0);
      assert.equal(e.path, e.role ? "dist/index.js" : "action.yml");
    }
    const s2 = graph.sources.find(s => s.repository === repo);
    assert.equal(a.metadata.blob, s2.blob); assert.equal(a.metadata.sha256, s2.sha256);
    if (id === "checkout") assert.deepEqual(a.entrypoints[0], { ...a.entrypoints[1], role:"main" });
  }
  assert.deepEqual(i.tools.map(t => ({ name:t.name, version:t.version, sha256:t.sha256 })), graph.tools);
  unique(i.tools.map(t => t.name));
  for (const t of i.tools) {
    keys(t, "name version sha256 asset asset_url declared_digest_origin published_sha256 published_evidence_url published_evidence_sha256 digest_evidence asset_bytes installed_bytes release_source_binary_equality");
    assert.equal(t.published_sha256, t.sha256); digest(t.sha256, 64); digest(t.published_evidence_sha256, 64);
    assert.equal(t.declared_digest_origin, "S2_GRAPH_AND_REFERENCE_CI");
    assert.equal(t.digest_evidence, "UPSTREAM_METADATA_MATCHES_DECLARATION");
    assert.equal(t.asset_bytes, "NOT_COLLECTED"); assert.equal(t.installed_bytes, "UNVERIFIED");
    assert.equal(t.release_source_binary_equality, "UNVERIFIED");
    assert.ok(t.asset_url.startsWith("https://")); assert.ok(t.name === "pyflakes" ? t.published_evidence_url === `https://pypi.org/pypi/pyflakes/${t.version}/json` : t.published_evidence_url.endsWith(`/v${t.version}`));
  }
  assert.equal(i.configuration_sources.length, 7); unique(i.configuration_sources.map(s => s.id));
  for (const s of i.configuration_sources) {
    keys(s, "id repository commit path blob sha256 bytes binding url"); digest(s.commit, 40); digest(s.blob, 40); digest(s.sha256, 64);
    assert.ok(!s.path.startsWith("/") && !s.path.split("/").includes(".."));
    assert.equal(s.url, `https://raw.githubusercontent.com/${s.repository}/${s.commit}/${s.path}`);
    assert.equal(s.binding, "EXACT_REF_SOURCE_BYTES_NOT_RELEASE_BINARY_EQUALITY");
  }
  assert.equal(c.implementation, "UNIMPLEMENTED");
  assert.deepEqual(c.authority, { expected:"external_governed_repository_path_full_sha", candidate:"UNTRUSTED_DATA_OR_INTENTIONALLY_UNTRUSTED_CODE", positive_model:"consistent_unaccepted", positive_reason:"POLICY_MATCH_NOT_AUTHENTICATED", candidate_output_authority:false, native_context:"UNIMPLEMENTED", native_authenticator:"UNIMPLEMENTED" });
  assert.deepEqual(c.origins, { command_harness:"MISSING_IMMUTABLE_IMPLEMENTATION", helpers:"DEFERRED_NOT_INSPECTED", configuration:"THIS_INERT_SPEC_EXTERNALLY_BOUND_BY_REVIEWED_COMMIT", tool_assets:"DECLARED_DIGEST_AND_UPSTREAM_METADATA_ONLY" });
  keys(c.requirements, "status paths environment configuration hooks_plugins candidate_data trusted_zone failure");
  assert.equal(c.requirements.status, "SPECIFIED_NOT_ENFORCED");
  for (const [k, v] of Object.entries(c.requirements)) assert.ok(typeof v === "string" && v.length > 10, k);
  assert.deepEqual(c.tool_configuration.map(t => t.tool), graph.tools.map(t => t.name));
  for (const t of c.tool_configuration) {
    keys(t, "tool applicability status sources settings missing"); assert.ok(t.missing.length > 0);
    assert.equal(t.status, t.tool === "gitleaks" ? "DEFERRED" : "PARTIAL_SOURCE_SPEC_RUNTIME_UNVERIFIED");
    for (const ref of t.sources) { const [id, lines] = ref.split(":"); assert.ok(i.configuration_sources.some(s => s.id === id)); assert.match(lines, /^[1-9]\d*-[1-9]\d*$/u); }
  }
  assert.deepEqual(c.tool_configuration[0].settings, { "-config-file":"absolute governed config required", "-shellcheck":"absolute governed helper required; empty forbidden", "-pyflakes":"absolute governed helper required; empty forbidden" });
  assert.deepEqual(c.tool_configuration.at(-1).sources, []); assert.deepEqual(c.tool_configuration.at(-1).settings, {});
  assert.equal(c.closure_obligations.length, 6); assert.ok(i.limits.length >= 4);
}

// Matching strings model consistency only, including a forged all-green record.
function model(i, c, results, proofs) {
  if (!Array.isArray(results) || results.length !== graph.jobs.length) return "rejected";
  const ids = results.map(r => r.id);
  if (new Set(ids).size !== ids.length || graph.jobs.some(j => !ids.includes(j.id)) || results.some(r => r.result !== "success")) return "rejected";
  if (graph.leaves.some(l => proofs[l.id] !== "verified")) return "unverified";
  inspect(i, c);
  return "consistent_unaccepted";
}
const success = graph.jobs.map(j => ({ id:j.id, result:"success" }));
const forged = Object.fromEntries(graph.leaves.map(l => [l.id, "verified"]));
test("finite source inventory, byte bindings, config applicability and authority boundary", () => inspect(inventory, config));
test("parent success cannot close absent leaf proofs", () => assert.equal(model(inventory, config, success, {}), "unverified"));
test("invented matching proof labels never authenticate", () => assert.equal(model(inventory, config, success, forged), "consistent_unaccepted"));
for (const leaf of graph.leaves) test(`missing mandatory ${leaf.id}`, () => { const p = { ...forged }; delete p[leaf.id]; assert.equal(model(inventory, config, success, p), "unverified"); });
for (const job of graph.jobs) for (const result of [undefined, "failure", "skipped", "cancelled", "unknown"]) test(`${job.id}: ${String(result)} cannot be hidden`, () => {
  assert.equal(model(inventory, config, success.map(r => r.id === job.id ? { ...r, result } : r), forged), "rejected");
});
for (const [name, transform] of [
  ["missing job", r => r.slice(1)], ["extra job", r => [...r, {id:"extra",result:"success"}]], ["duplicate job", r => [r[1], ...r.slice(1)]],
]) test(`rejects ${name}`, () => assert.equal(model(inventory, config, transform(success), forged), "rejected"));
const mutations = [
  ["workflow trigger", (i, c) => { c.on = "pull_request"; }],
  ["executor", i => { i.execute = "loader"; }],
  ["future source SHA", (i, c) => { c.future_workflow_sha = "a".repeat(40); }],
  ["false executable closure", i => { i.closure = "VERIFIED"; }],
  ["changed graph bytes", i => { i.s2[1].sha256 = "a".repeat(64); }],
  ["action substitution", i => { i.actions[0].commit = "main"; }],
  ["lost post", i => { i.actions[0].entrypoints.pop(); }],
  ["post byte drift", i => { i.actions[0].entrypoints[1].sha256 = "a".repeat(64); }],
  ["behavior overclaim", i => { i.actions[0].behavior = "VERIFIED"; }],
  ["asset overclaim", i => { i.tools[0].asset_bytes = "VERIFIED"; }],
  ["metadata mismatch", i => { i.tools[0].published_sha256 = "a".repeat(64); }],
  ["release substitution", i => { i.tools[0].version = "latest"; }],
  ["missing tool", i => { i.tools.pop(); }],
  ["mutable config source", i => { i.configuration_sources[0].commit = "main"; }],
  ["source traversal", i => { i.configuration_sources[0].path = "../candidate"; }],
  ["lost deferred obligation", i => { i.unresolved_s2_leaves.pop(); }],
  ["candidate authority", (i, c) => { c.authority.candidate_output_authority = true; }],
  ["native overclaim", (i, c) => { c.authority.native_authenticator = "IMPLEMENTED"; }],
  ["sealing overclaim", (i, c) => { c.requirements.status = "ENFORCED"; }],
  ["helper disabled", (i, c) => { c.tool_configuration[0].settings["-pyflakes"] = ""; }],
  ["tool configuration omitted", (i, c) => { c.tool_configuration.pop(); }],
  ["deferred config invention", (i, c) => { c.tool_configuration.at(-1).settings.flag = "invented"; }],
  ["skip relaxation", (i, c) => { c.allow_skipped.push("scripts"); }],
];
for (const [name, mutate] of mutations) test(`rejects ${name}`, () => { const i = copy(inventory), c = copy(config); mutate(i, c); assert.throws(() => inspect(i, c)); });
