'use strict';
// Fabricated finite metadata only. No exports, source resolver or runtime consumer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const root = join(__dirname, '..');
const rules = JSON.parse(readFileSync(join(root, 'templates/trusted-pr-validation.material-source-bridge.json')));
const prior = JSON.parse(readFileSync(join(root, 'templates/trusted-pr-validation.serialization-dependencies.json')));
const clone = x => structuredClone(x);
const hash = x => createHash('sha256').update(x).digest('hex');
const text = x => { assert.equal(typeof x, 'string'); assert.ok(x.length > 0 && x.length < 256); };
const sha = x => assert.match(x, /^[a-f0-9]{64}$/);
const git = x => assert.match(x, /^[a-f0-9]{40}$/);
function keys(x, s) {
  assert.ok(x && typeof x === 'object' && !Array.isArray(x));
  assert.deepEqual(Object.keys(x).sort(), s.split(' ').sort());
}
function bytes(x, kind, domain) {
  keys(x, 'kind domain sha256 size'); assert.equal(x.kind, kind); assert.equal(x.domain, domain); sha(x.sha256);
  assert.ok(Number.isSafeInteger(x.size) && x.size > 0);
}
function path(x) {
  text(x); assert.ok(!x.startsWith('/') && !x.includes('\\'));
  assert.ok(x.split('/').every(s => s && s !== '.' && s !== '..'));
}
function context(x) {
  keys(x, 'source target_repository_id event run graph_version pull_request merge_group');
  keys(x.source, 'repository_id path sha'); text(x.source.repository_id); path(x.source.path); git(x.source.sha);
  text(x.target_repository_id); keys(x.run, 'id attempt'); text(x.run.id); text(x.graph_version);
  assert.ok(Number.isSafeInteger(x.run.attempt) && x.run.attempt > 0);
  if (x.event === 'pull_request') {
    assert.equal(x.merge_group, null); const p = x.pull_request;
    keys(p, 'number head_sha base_sha base_ref event_sha checkout_sha ref');
    assert.ok(Number.isSafeInteger(p.number) && p.number > 0);
    for (const k of ['head_sha', 'base_sha', 'event_sha', 'checkout_sha']) git(p[k]);
    text(p.base_ref); text(p.ref); assert.equal(p.checkout_sha, p.event_sha);
  } else {
    assert.equal(x.event, 'merge_group'); assert.equal(x.pull_request, null); const g = x.merge_group;
    keys(g, 'group_sha base_sha base_ref checkout_sha ref');
    for (const k of ['group_sha', 'base_sha', 'checkout_sha']) git(g[k]);
    text(g.base_ref); text(g.ref); assert.equal(g.checkout_sha, g.group_sha);
  }
}
function shape(x) {
  keys(x, 'context package snapshot metadata pantry source receipt archive build asset installed executed representation wire_claims');
  context(x.context); keys(x.package, 'name version'); assert.equal(x.package.name, 'fixture-library');
  assert.match(x.package.version, /^\d+\.\d+(?:\.\d+){0,2}$/);
  keys(x.snapshot, 'repository commit path blob compiler_label'); text(x.snapshot.repository);
  git(x.snapshot.commit); path(x.snapshot.path); git(x.snapshot.blob);
  assert.match(x.snapshot.compiler_label, /^fixture-ghc-\d+\.\d+$/);
  bytes(x.metadata, 'hackage_cabal_metadata', 'hackage_cabal_file_bytes_sha256');
  bytes(x.pantry, 'pantry_tree', 'pantry_serialized_tree_sha256');
  keys(x.source, 'kind repository commit root_tree package_path package_tree relative_path mode blob file');
  assert.equal(x.source.kind, 'git_source_blob'); text(x.source.repository);
  for (const k of ['commit', 'root_tree', 'package_tree', 'blob']) git(x.source[k]);
  path(x.source.package_path); path(x.source.relative_path); assert.equal(x.source.mode, '100644');
  bytes(x.source.file, 'readable_source_file', 'ordinary_file_bytes_sha256');
  keys(x.receipt, 'metadata_sha256 pantry_sha256 repository commit root_tree package_path package_tree relative_path blob complete path_matches');
  assert.equal(x.receipt.metadata_sha256, x.metadata.sha256); assert.equal(x.receipt.pantry_sha256, x.pantry.sha256);
  for (const k of ['repository', 'commit', 'root_tree', 'package_path', 'package_tree', 'relative_path', 'blob']) assert.equal(x.receipt[k], x.source[k]);
  assert.equal(x.receipt.complete, true); assert.equal(x.receipt.path_matches, 1);
  // The receipt is only a fabricated claim. No real tree membership is verified here.
  bytes(x.archive, 'package_archive', 'archive_bytes_sha256');
  keys(x.build, 'kind declaration_commit recipe_blob compiler_label compiler inventory platform flags invocation complete');
  assert.equal(x.build.kind, 'actual_resolved_build_inventory'); git(x.build.declaration_commit); git(x.build.recipe_blob);
  assert.equal(x.build.compiler_label, x.snapshot.compiler_label);
  bytes(x.build.compiler, 'compiler_bytes', 'compiler_bytes_sha256');
  bytes(x.build.inventory, 'resolved_material_inventory', 'inventory_representation_bytes_sha256');
  for (const k of ['platform', 'flags', 'invocation']) text(x.build[k]); assert.equal(x.build.complete, true);
  bytes(x.asset, 'released_asset', 'released_asset_bytes_sha256');
  bytes(x.installed, 'installed_bytes', 'installed_bytes_sha256');
  bytes(x.executed, 'executed_bytes', 'executed_bytes_sha256');
  keys(x.representation, 'raw_sha256 decoded_sha256 values occurrences'); sha(x.representation.raw_sha256); sha(x.representation.decoded_sha256);
  assert.ok(Array.isArray(x.representation.values)); assert.ok(x.representation.values.length <= 4);
  for (const v of x.representation.values) { keys(v, 'message code'); text(v.message); assert.ok(Number.isSafeInteger(v.code)); }
  assert.equal(x.representation.decoded_sha256, hash(JSON.stringify(x.representation.values)));
  assert.equal(x.representation.occurrences, x.representation.values.length);
  assert.deepEqual(x.wire_claims, []);
}
function compare(expected, evidence) {
  const unknown = reason => ({ state: 'indeterminate', reason, wire: 'UNKNOWN', runtime: 'UNVERIFIED' });
  try { shape(expected); shape(evidence); } catch { return unknown('MISSING_MALFORMED_INCOMPLETE_OR_UNSUPPORTED'); }
  try { assert.deepEqual(evidence, expected); } catch { return unknown('IDENTITY_OR_REPRESENTATION_MISMATCH'); }
  return { state: 'consistent_unaccepted', reason: 'POLICY_MATCH_NOT_AUTHENTICATED', wire: 'UNKNOWN', runtime: 'UNVERIFIED' };
}

// Every identity/value below is deliberately fabricated, including the membership receipt.
const fixture = {
  context: {
    source: { repository_id: 'fixture-ci', path: 'external/fixture.yml', sha: '1111111111111111111111111111111111111111' },
    target_repository_id: 'fixture-target', event: 'pull_request', run: { id: 'fixture-run', attempt: 1 }, graph_version: 'fixture-graph',
    pull_request: { number: 9, head_sha: '2222222222222222222222222222222222222222', base_sha: '3333333333333333333333333333333333333333', base_ref: 'fixture-base', event_sha: '4444444444444444444444444444444444444444', checkout_sha: '4444444444444444444444444444444444444444', ref: 'refs/pull/9/merge' }, merge_group: null
  },
  package: { name: 'fixture-library', version: '101.2' },
  snapshot: { repository: 'fixture-snapshots', commit: '5555555555555555555555555555555555555555', path: 'fixture/record.yaml', blob: '6666666666666666666666666666666666666666', compiler_label: 'fixture-ghc-404.1' },
  metadata: { kind: 'hackage_cabal_metadata', domain: 'hackage_cabal_file_bytes_sha256', sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', size: 101 },
  pantry: { kind: 'pantry_tree', domain: 'pantry_serialized_tree_sha256', sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', size: 102 },
  source: { kind: 'git_source_blob', repository: 'fixture-library-repository', commit: '7777777777777777777777777777777777777777', root_tree: '8888888888888888888888888888888888888888', package_path: 'packages/fixture', package_tree: '9999999999999999999999999999999999999999', relative_path: 'src/Fixture.hs', mode: '100644', blob: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', file: { kind: 'readable_source_file', domain: 'ordinary_file_bytes_sha256', sha256: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', size: 103 } },
  receipt: { metadata_sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', pantry_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', repository: 'fixture-library-repository', commit: '7777777777777777777777777777777777777777', root_tree: '8888888888888888888888888888888888888888', package_path: 'packages/fixture', package_tree: '9999999999999999999999999999999999999999', relative_path: 'src/Fixture.hs', blob: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', complete: true, path_matches: 1 },
  archive: { kind: 'package_archive', domain: 'archive_bytes_sha256', sha256: 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd', size: 104 },
  build: { kind: 'actual_resolved_build_inventory', declaration_commit: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', recipe_blob: 'cccccccccccccccccccccccccccccccccccccccc', compiler_label: 'fixture-ghc-404.1', compiler: { kind: 'compiler_bytes', domain: 'compiler_bytes_sha256', sha256: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', size: 105 }, inventory: { kind: 'resolved_material_inventory', domain: 'inventory_representation_bytes_sha256', sha256: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', size: 106 }, platform: 'fixture-platform', flags: 'fixture-flags', invocation: 'fixture-invocation', complete: true },
  asset: { kind: 'released_asset', domain: 'released_asset_bytes_sha256', sha256: '1111111111111111111111111111111111111111111111111111111111111111', size: 107 },
  installed: { kind: 'installed_bytes', domain: 'installed_bytes_sha256', sha256: '2222222222222222222222222222222222222222222222222222222222222222', size: 108 },
  executed: { kind: 'executed_bytes', domain: 'executed_bytes_sha256', sha256: '3333333333333333333333333333333333333333333333333333333333333333', size: 109 },
  representation: { raw_sha256: '', decoded_sha256: '', values: [{ message: 'fixture-λ', code: 101 }, { message: 'fixture-λ', code: 101 }], occurrences: 2 },
  wire_claims: []
};
// These hand-written strings concern fabricated values only, never upstream output.
const rawA = '[{"message":"fixture-λ","code":101},{"message":"fixture-λ","code":101}]';
const rawB = '[ {"code":101,"message":"fixture-\\u03bb"}, {"code":101,"message":"fixture-\\u03bb"} ]';
fixture.representation.raw_sha256 = hash(rawA);
fixture.representation.decoded_sha256 = hash(JSON.stringify(fixture.representation.values));
test('complete fabricated records establish consistency only', () => {
  assert.deepEqual(compare(fixture, clone(fixture)), { state: 'consistent_unaccepted', reason: 'POLICY_MATCH_NOT_AUTHENTICATED', wire: 'UNKNOWN', runtime: 'UNVERIFIED' });
});
function reject(name, mutate, both = false) {
  test(name, () => { const e = clone(fixture); mutate(e); const r = compare(both ? clone(e) : fixture, e);
    assert.equal(r.state, 'indeterminate'); assert.equal(r.wire, 'UNKNOWN'); assert.equal(r.runtime, 'UNVERIFIED'); });
}
// Enumerated identity mutations: no network, tree traversal, semver solver or external tool.
const substitutions = [
  ['metadata', 'pantry'], ['pantry', 'metadata'], ['metadata', 'archive'], ['archive', 'asset'],
  ['asset', 'installed'], ['installed', 'executed'], ['executed', 'asset']
];
for (const [to, from] of substitutions) reject(`both sides cannot substitute ${from} for ${to}`, e => { e[to] = clone(e[from]); }, true);
for (const key of ['metadata', 'pantry', 'archive', 'asset', 'installed', 'executed']) {
  reject(`${key} same digest spelling with ordinary-file hash domain`, e => { e[key].domain = 'ordinary_file_bytes_sha256'; }, true);
  reject(`${key} missing`, e => { delete e[key]; }, true);
  reject(`${key} same version different bytes`, e => { e[key].sha256 = '4444444444444444444444444444444444444444444444444444444444444444'; });
  reject(`${key} invalid size`, e => { e[key].size = 0; }, true);
}
reject('ordinary file is not a Pantry tree', e => { e.source.file = clone(e.pantry); }, true);
reject('Git blob is not an ordinary file SHA256', e => { e.source.file.sha256 = e.source.blob; }, true);
reject('metadata revision mismatch at same package version', e => { e.metadata.sha256 = e.archive.sha256; }, true);
reject('same-version different source bytes', e => { e.source.file.sha256 = e.archive.sha256; });
reject('matching package range is not selected version', e => { e.package.version = '>= 101 && < 102'; }, true);
reject('compiler label is not package inventory', e => { e.build.inventory = e.snapshot.compiler_label; }, true);
reject('compiler label is not compiler bytes', e => { e.build.compiler = e.snapshot.compiler_label; }, true);
reject('source tree does not stand for blob', e => { e.source.kind = 'git_tree'; }, true);
for (const key of ['repository', 'commit', 'root_tree', 'package_path', 'package_tree', 'relative_path', 'blob']) {
  reject(`receipt lacks ${key}`, e => { delete e.receipt[key]; }, true);
  reject(`source ${key} conflicts with receipt`, e => { e.source[key] = key.includes('path') || key === 'repository' ? 'other/path' : 'dddddddddddddddddddddddddddddddddddddddd'; }, true);
}
for (const bad of ['', '/src/Fixture.hs', '../Fixture.hs', 'src/../Fixture.hs', 'src//Fixture.hs', './src/Fixture.hs', 'src\\Fixture.hs']) {
  reject(`matching invalid path ${JSON.stringify(bad)}`, e => { e.source.relative_path = bad; e.receipt.relative_path = bad; }, true);
}
reject('incomplete path membership', e => { e.receipt.complete = false; }, true);
for (const matches of [0, 2, '1']) reject(`ambiguous/missing path membership ${matches}`, e => { e.receipt.path_matches = matches; }, true);
reject('symlink mode cannot replace regular readable source', e => { e.source.mode = '120000'; }, true);
for (const [name, change] of [
  ['package', e => { e.package.name = 'another-library'; }],
  ['version', e => { e.package.version = '101.3'; }],
  ['source repository', e => { e.source.repository = 'another-repository'; e.receipt.repository = 'another-repository'; }],
  ['snapshot', e => { e.snapshot.commit = 'dddddddddddddddddddddddddddddddddddddddd'; }],
  ['compiler', e => { e.build.compiler.sha256 = e.archive.sha256; }],
  ['recipe', e => { e.build.recipe_blob = 'dddddddddddddddddddddddddddddddddddddddd'; }],
  ['declaration', e => { e.build.declaration_commit = 'dddddddddddddddddddddddddddddddddddddddd'; }],
  ['platform', e => { e.build.platform = 'another-platform'; }],
  ['flags', e => { e.build.flags = 'another-flags'; }],
  ['invocation', e => { e.build.invocation = 'another-invocation'; }],
  ['inventory', e => { e.build.inventory.sha256 = e.archive.sha256; }]
]) reject(`different ${name} context`, change);
reject('recipe text is not actual inventory', e => { e.build.kind = 'build_recipe'; }, true);
reject('incomplete build inventory', e => { e.build.complete = false; }, true);
reject('compiler contexts disagree', e => { e.build.compiler_label = 'fixture-ghc-405.1'; }, true);
for (const [label, mutate] of [
  ['source', e => { e.context.source.sha = 'dddddddddddddddddddddddddddddddddddddddd'; }],
  ['target', e => { e.context.target_repository_id = 'another-target'; }],
  ['run', e => { e.context.run.id = 'another-run'; }],
  ['attempt', e => { e.context.run.attempt = 2; }],
  ['graph', e => { e.context.graph_version = 'another-graph'; }],
  ['PR head', e => { e.context.pull_request.head_sha = 'dddddddddddddddddddddddddddddddddddddddd'; }],
  ['PR base', e => { e.context.pull_request.base_sha = 'dddddddddddddddddddddddddddddddddddddddd'; }]
]) reject(`different ${label} identity`, mutate);
reject('PR head cannot substitute event checkout', e => { e.context.pull_request.checkout_sha = e.context.pull_request.head_sha; }, true);
test('merge-group tuple stays distinct and unaccepted', () => {
  const g = clone(fixture); g.context.event = 'merge_group'; g.context.pull_request = null;
  g.context.merge_group = { group_sha: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', base_sha: '3333333333333333333333333333333333333333', base_ref: 'fixture-base', checkout_sha: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', ref: 'refs/heads/gh-readonly-queue/fixture' };
  assert.equal(compare(g, clone(g)).state, 'consistent_unaccepted');
  assert.equal(compare(fixture, g).state, 'indeterminate');
  g.context.merge_group.checkout_sha = '2222222222222222222222222222222222222222';
  assert.equal(compare(g, clone(g)).state, 'indeterminate');
});
test('raw representation and decoded values are independent', () => {
  assert.deepEqual(JSON.parse(rawA), JSON.parse(rawB)); assert.notEqual(hash(rawA), hash(rawB));
  const b = clone(fixture); b.representation.raw_sha256 = hash(rawB);
  assert.equal(compare(fixture, b).state, 'indeterminate');
  assert.equal(compare(b, clone(b)).state, 'consistent_unaccepted');
});
reject('decoded value changed with digest updated', e => { e.representation.values[0].message = 'other'; e.representation.decoded_sha256 = hash(JSON.stringify(e.representation.values)); });
reject('occurrence loss cannot deduplicate', e => { e.representation.values.pop(); e.representation.occurrences = 1; e.representation.decoded_sha256 = hash(JSON.stringify(e.representation.values)); });
reject('count cannot lie about duplicate occurrences', e => { e.representation.occurrences = 1; }, true);
reject('wire claim unsupported even on both sides', e => { e.wire_claims = ['compatible']; }, true);
reject('unmodeled authority field cannot promote', e => { e.accepted = true; }, true);
test('matching both sides forged identities authenticate nothing', () => {
  const forged = clone(fixture); forged.source.repository = 'forged-repository'; forged.receipt.repository = 'forged-repository';
  forged.metadata.sha256 = forged.archive.sha256; forged.receipt.metadata_sha256 = forged.archive.sha256;
  forged.source.file.sha256 = forged.asset.sha256;
  const r = compare(forged, clone(forged)); assert.equal(r.state, 'consistent_unaccepted');
  assert.equal(r.reason, 'POLICY_MATCH_NOT_AUTHENTICATED'); assert.equal(r.wire, 'UNKNOWN'); assert.equal(r.runtime, 'UNVERIFIED');
});
test('inherited source and proof obligations stay unchanged', () => {
  for (const p of rules.predecessors) assert.equal(hash(readFileSync(join(root, p.path))), p.sha256);
  for (const k of ['coverage', 'identity', 'unresolved_s2_leaves', 'retained', 'remaining_proof']) assert.deepEqual(rules[k], prior[k]);
  assert.equal(rules.unresolved_s2_leaves.length, 15);
  assert.deepEqual(rules.coverage.direct_groups, ['changes', 'workflow-lint', 'scripts', 'supply-chain']);
  assert.equal(rules.coverage.direct_success_only, true); assert.deepEqual(rules.coverage.allow_skipped, []);
  assert.equal(rules.coverage.not_applicable, 'TRUSTED_SOURCE_BOUND_REASON_REQUIRED');
  assert.equal(rules.coverage.unknown, 'REJECT'); assert.equal(rules.future_workflow_sha, null);
  assert.equal(rules.closure, 'UNVERIFIED_DO_NOT_WIRE'); assert.equal(rules.requirements_status, 'SPECIFIED_NOT_ENFORCED');
  assert.equal(rules.implementation, 'UNIMPLEMENTED'); assert.deepEqual(rules.finite_model.supported_wire_claims, []);
  assert.deepEqual(rules.saved_source.s8_limits, prior.source_boundary.limits);
});
