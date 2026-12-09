'use strict';
// Finite test-local identity model. No resolver, parser integration or runtime API.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const root = join(__dirname, '..');
const rules = JSON.parse(readFileSync(join(root, 'templates/trusted-pr-validation.serialization-dependencies.json')));
const prior = JSON.parse(readFileSync(join(root, 'templates/trusted-pr-validation.shellcheck-emitter.json')));
const hash = s => createHash('sha256').update(s).digest('hex');
const clone = x => structuredClone(x);
const digest = x => assert.match(x, /^[a-f0-9]{64}$/);
const commit = x => assert.match(x, /^[a-f0-9]{40}$/);
const text = x => { assert.equal(typeof x, 'string'); assert.ok(x.length > 0 && x.length <= 256); };
function keys(x, names) {
  assert.ok(x && typeof x === 'object' && !Array.isArray(x));
  assert.deepEqual(Object.keys(x).sort(), names.split(' ').sort());
}
function context(x) {
  keys(x, 'source target_repository_id event run graph_version pull_request merge_group');
  keys(x.source, 'repository_id path sha'); text(x.source.repository_id); text(x.source.path); commit(x.source.sha);
  text(x.target_repository_id); keys(x.run, 'id attempt'); text(x.run.id);
  assert.ok(Number.isSafeInteger(x.run.attempt) && x.run.attempt > 0); text(x.graph_version);
  if (x.event === 'pull_request') {
    assert.equal(x.merge_group, null);
    keys(x.pull_request, 'number head_sha base_sha base_ref event_sha checkout_sha ref');
    const p = x.pull_request;
    assert.ok(Number.isSafeInteger(p.number) && p.number > 0);
    for (const k of ['head_sha', 'base_sha', 'event_sha', 'checkout_sha']) commit(p[k]);
    text(p.base_ref); text(p.ref); assert.equal(p.checkout_sha, p.event_sha);
  } else {
    assert.equal(x.event, 'merge_group'); assert.equal(x.pull_request, null);
    keys(x.merge_group, 'group_sha base_sha base_ref checkout_sha ref');
    const g = x.merge_group;
    for (const k of ['group_sha', 'base_sha', 'checkout_sha']) commit(g[k]);
    text(g.base_ref); text(g.ref); assert.equal(g.checkout_sha, g.group_sha);
  }
}
function packages(xs) {
  assert.ok(Array.isArray(xs)); assert.equal(xs.length, 3);
  assert.deepEqual(xs.map(x => x.name), ['aeson', 'base', 'bytestring']);
  for (const p of xs) {
    keys(p, 'name version metadata_sha256 source_sha256'); text(p.version); assert.match(p.version, /^\d+\.\d+(?:\.\d+){0,2}$/);
    digest(p.metadata_sha256); digest(p.source_sha256);
  }
}
function shape(x) {
  keys(x, 'layer context declaration resolution source build representation wire_claims');
  assert.ok(['declaration_only', 'resolved_source', 'linked_build_asset'].includes(x.layer)); context(x.context);
  keys(x.declaration, 'commit manifest_sha256 constraints'); commit(x.declaration.commit); digest(x.declaration.manifest_sha256);
  keys(x.declaration.constraints, 'aeson base bytestring'); Object.values(x.declaration.constraints).forEach(text);
  keys(x.representation, 'profile raw_sha256 decoded_sha256 occurrences');
  assert.equal(x.representation.profile, 'synthetic-shellcheck-json-nine-field-v1');
  digest(x.representation.raw_sha256); digest(x.representation.decoded_sha256);
  assert.ok(Number.isSafeInteger(x.representation.occurrences) && x.representation.occurrences >= 0 && x.representation.occurrences <= 128);
  assert.deepEqual(x.wire_claims, []); // No supported wire claim: identity never proves serialization.
  if (x.layer === 'declaration_only') {
    assert.equal(x.resolution, null); assert.equal(x.source, null); assert.equal(x.build, null); return;
  }
  keys(x.resolution, 'record_sha256 compiler packages complete'); digest(x.resolution.record_sha256);
  text(x.resolution.compiler); assert.match(x.resolution.compiler, /^fixture-ghc-\d+\.\d+$/); packages(x.resolution.packages); assert.equal(x.resolution.complete, true);
  keys(x.source, 'compiler_sha256 packages complete'); digest(x.source.compiler_sha256);
  packages(x.source.packages); assert.equal(x.source.complete, true);
  assert.deepEqual(x.source.packages, x.resolution.packages);
  if (x.layer === 'resolved_source') { assert.equal(x.build, null); return; }
  keys(x.build, 'source_commit compiler compiler_sha256 resolution_sha256 materials_sha256 asset_sha256 packages complete');
  commit(x.build.source_commit); text(x.build.compiler); packages(x.build.packages);
  for (const k of ['compiler_sha256', 'resolution_sha256', 'materials_sha256', 'asset_sha256']) digest(x.build[k]);
  assert.equal(x.build.complete, true); assert.equal(x.build.source_commit, x.declaration.commit);
  assert.equal(x.build.compiler, x.resolution.compiler); assert.equal(x.build.compiler_sha256, x.source.compiler_sha256);
  assert.equal(x.build.resolution_sha256, x.resolution.record_sha256); assert.deepEqual(x.build.packages, x.source.packages);
}
function compare(expected, evidence) {
  // Inputs are already materialized synthetic data. No raw metadata decoding is modeled.
  const unknown = reason => ({ state: 'indeterminate', reason, wire: 'UNKNOWN', runtime: 'UNVERIFIED' });
  try { shape(expected); shape(evidence); } catch { return unknown('MISSING_MALFORMED_INCOMPLETE_OR_UNSUPPORTED'); }
  try { assert.deepEqual(evidence, expected); } catch { return unknown('IDENTITY_OR_REPRESENTATION_MISMATCH'); }
  if (evidence.layer === 'declaration_only') return unknown('DECLARATION_ONLY_NOT_RESOLUTION');
  return { state: 'consistent_unaccepted', reason: 'POLICY_MATCH_NOT_AUTHENTICATED', layer: evidence.layer, wire: 'UNKNOWN', runtime: 'UNVERIFIED' };
}

// Literal, deliberately fabricated versions/digests. None is an observed library inventory.
const resolved = {
  layer: 'resolved_source',
  context: {
    source: { repository_id: 'fixture-ci', path: 'external-fixture.yml', sha: '1111111111111111111111111111111111111111' },
    target_repository_id: 'fixture-target', event: 'pull_request', run: { id: 'fixture-run', attempt: 1 }, graph_version: 'fixture-graph-1',
    pull_request: { number: 8, head_sha: '2222222222222222222222222222222222222222', base_sha: '3333333333333333333333333333333333333333', base_ref: 'fixture-base', event_sha: '4444444444444444444444444444444444444444', checkout_sha: '4444444444444444444444444444444444444444', ref: 'refs/pull/8/merge' }, merge_group: null
  },
  declaration: { commit: '5555555555555555555555555555555555555555', manifest_sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', constraints: { aeson: 'fixture-range-A', base: 'fixture-range-B', bytestring: 'fixture-range-C' } },
  resolution: {
    record_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', compiler: 'fixture-ghc-404.1', complete: true,
    packages: [
      { name: 'aeson', version: '101.1', metadata_sha256: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', source_sha256: 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd' },
      { name: 'base', version: '202.1', metadata_sha256: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', source_sha256: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff' },
      { name: 'bytestring', version: '303.1', metadata_sha256: '0000000000000000000000000000000000000000000000000000000000000000', source_sha256: '9999999999999999999999999999999999999999999999999999999999999999' }
    ]
  },
  source: null, build: null,
  representation: { profile: 'synthetic-shellcheck-json-nine-field-v1', raw_sha256: '7777777777777777777777777777777777777777777777777777777777777777', decoded_sha256: '8888888888888888888888888888888888888888888888888888888888888888', occurrences: 2 },
  wire_claims: []
};
resolved.source = { compiler_sha256: '6666666666666666666666666666666666666666666666666666666666666666', packages: clone(resolved.resolution.packages), complete: true };
const declarationOnly = { ...clone(resolved), layer: 'declaration_only', resolution: null, source: null };
const linked = { ...clone(resolved), layer: 'linked_build_asset', build: {
  source_commit: '5555555555555555555555555555555555555555', compiler: 'fixture-ghc-404.1',
  compiler_sha256: '6666666666666666666666666666666666666666666666666666666666666666', resolution_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  materials_sha256: '1212121212121212121212121212121212121212121212121212121212121212', asset_sha256: '3434343434343434343434343434343434343434343434343434343434343434', packages: clone(resolved.source.packages), complete: true
} };

test('declaration-only is unknown, never range-as-resolution', () => {
  assert.equal(compare(declarationOnly, declarationOnly).reason, 'DECLARATION_ONLY_NOT_RESOLUTION');
  assert.equal(compare(resolved, declarationOnly).state, 'indeterminate');
});
for (const sample of [resolved, linked]) test(`${sample.layer} is consistency only, with wire/runtime unknown`, () => {
  assert.deepEqual(compare(sample, clone(sample)), { state: 'consistent_unaccepted', reason: 'POLICY_MATCH_NOT_AUTHENTICATED', layer: sample.layer, wire: 'UNKNOWN', runtime: 'UNVERIFIED' });
});
for (const version of ['>=1.4 && <2.3', '*', 'unknown', 'fixture-ghc-404.1']) test(`matching range/unknown/compiler-as-package version rejects: ${version}`, () => {
  const bad = clone(linked);
  for (const section of ['resolution', 'source', 'build']) bad[section].packages[0].version = version;
  assert.equal(compare(bad, bad).state, 'indeterminate');
});
for (const compiler of ['>=8', '101.1', 'unknown']) test(`matching range/package-as-compiler label rejects: ${compiler}`, () => {
  const bad = clone(linked); bad.resolution.compiler = compiler; bad.build.compiler = compiler;
  assert.equal(compare(bad, bad).state, 'indeterminate');
});
test('self-consistent forgery counterexample: all identity layers fabricated together', () => {
  const forgery = clone(linked); forgery.context.run.id = 'forged-run'; forgery.build.asset_sha256 = '5656565656565656565656565656565656565656565656565656565656565656';
  assert.equal(compare(forgery, forgery).state, 'consistent_unaccepted');
  assert.equal(compare(forgery, forgery).reason, 'POLICY_MATCH_NOT_AUTHENTICATED');
  assert.equal(compare(forgery, forgery).wire, 'UNKNOWN');
});
function mutate(name, change, sample = linked) {
  test(name, () => { const evidence = clone(sample); change(evidence); const result = compare(sample, evidence);
    assert.equal(result.state, 'indeterminate'); assert.equal(result.wire, 'UNKNOWN'); assert.equal(result.runtime, 'UNVERIFIED'); });
}
for (const k of Object.keys(linked)) mutate(`missing layer/member ${k}`, e => { delete e[k]; });
for (const k of Object.keys(linked.build)) mutate(`missing build member ${k}`, e => { delete e.build[k]; });
for (const k of Object.keys(linked.resolution)) mutate(`missing resolution member ${k}`, e => { delete e.resolution[k]; });
for (const k of Object.keys(linked.source)) mutate(`missing source member ${k}`, e => { delete e.source[k]; });
for (const section of ['declaration', 'resolution', 'source', 'build', 'representation', 'context']) {
  mutate(`unknown ${section} member`, e => { e[section].surprise = true; });
  mutate(`malformed ${section}`, e => { e[section] = []; });
}
for (const k of Object.keys(linked.declaration.constraints)) mutate(`substituted constraint ${k}`, e => { e.declaration.constraints[k] = 'different-range'; });
for (const section of ['resolution', 'source', 'build']) {
  for (const value of [false, null, 'UNKNOWN', 'true']) mutate(`${section} incomplete ${value}`, e => { e[section].complete = value; });
  mutate(`${section} missing package`, e => { e[section].packages.pop(); });
  mutate(`${section} duplicate/conflicting package`, e => { e[section].packages.push({ ...e[section].packages[0], version: '999.9' }); });
  mutate(`${section} wrong package role`, e => { e[section].packages[1].name = 'compiler'; });
  for (let i = 0; i < 3; i++) for (const k of ['version', 'metadata_sha256', 'source_sha256']) {
    mutate(`${section} package ${i} changed ${k}`, e => { e[section].packages[i][k] = k === 'version' ? '999.9' : hash('different-source'); });
    mutate(`${section} package ${i} missing ${k}`, e => { delete e[section].packages[i][k]; });
  }
}
for (const [section, names] of [['declaration', ['commit', 'manifest_sha256']], ['resolution', ['compiler', 'record_sha256']], ['source', ['compiler_sha256']], ['build', ['source_commit', 'compiler', 'compiler_sha256', 'resolution_sha256', 'materials_sha256', 'asset_sha256']]]) {
  for (const k of names) mutate(`${section} substituted ${k}`, e => { e[section][k] = k.includes('sha256') ? hash('substitution') : k.includes('commit') ? '7777777777777777777777777777777777777777' : 'different-compiler'; });
}
mutate('compiler version substituted for package version', e => { e.resolution.packages[0].version = e.resolution.compiler; });
mutate('package version substituted for compiler version', e => { e.build.compiler = e.source.packages[0].version; });
for (const claim of ['wire_compatible', 'fix:null', 'UTF-8', 'LF termination', 'key order', 'numeric precision', 'runtime_authenticated']) {
  mutate(`unsupported claim ${claim}`, e => { e.wire_claims = [claim]; });
}
for (const k of ['target_repository_id', 'graph_version']) mutate(`wrong context ${k}`, e => { e.context[k] = 'other'; });
for (const k of ['repository_id', 'path', 'sha']) mutate(`wrong source context ${k}`, e => { e.context.source[k] = k === 'sha' ? '7777777777777777777777777777777777777777' : 'other'; });
mutate('wrong run', e => { e.context.run.id = 'other'; }); mutate('wrong attempt', e => { e.context.run.attempt++; });
for (const k of Object.keys(linked.context.pull_request)) mutate(`wrong PR ${k}`, e => { e.context.pull_request[k] = k === 'number' ? 9 : k.endsWith('_sha') ? '7777777777777777777777777777777777777777' : 'other'; });
const group = clone(linked); group.context.event = 'merge_group'; group.context.pull_request = null;
group.context.merge_group = { group_sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', base_sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', base_ref: 'fixture-main', checkout_sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', ref: 'refs/heads/gh-readonly-queue/fixture' };
test('separate merge-group identity retains unknown wire status', () => { assert.equal(compare(group, group).wire, 'UNKNOWN'); assert.equal(compare(group, group).state, 'consistent_unaccepted'); });
for (const k of Object.keys(group.context.merge_group)) mutate(`wrong merge-group ${k}`, e => { e.context.merge_group[k] = k.endsWith('_sha') ? '7777777777777777777777777777777777777777' : 'other'; }, group);
mutate('PR head cannot replace event/checkout identity', e => { e.context.pull_request.checkout_sha = e.context.pull_request.head_sha; });
mutate('unknown event applicability', e => { e.context.event = 'UNKNOWN'; });
test('malformed expected context is not authority even when both inputs match', () => { const bad = clone(linked); bad.context.run.attempt = 0; assert.equal(compare(bad, bad).state, 'indeterminate'); });

// Hand-written representation fixtures; these are never Aeson output captures.
const literal = '[{"file":"a.sh","line":1,"endLine":1,"column":1,"endColumn":2,"level":"warning","code":2086,"message":"שלום","fix":{"replacements":[{"precedence":1,"insertionPoint":"beforeStart","line":1,"column":1,"endLine":1,"endColumn":2,"replacement":"\\\"$x\\\""}]}},{"file":"a.sh","line":1,"endLine":1,"column":1,"endColumn":2,"level":"warning","code":2086,"message":"שלום","fix":{"replacements":[{"precedence":1,"insertionPoint":"beforeStart","line":1,"column":1,"endLine":1,"endColumn":2,"replacement":"\\\"$x\\\""}]}}]';
const reordered = '[{"fix":{"replacements":[{"replacement":"\\\"$x\\\"","endColumn":2,"endLine":1,"column":1,"line":1,"insertionPoint":"beforeStart","precedence":1}]},"message":"\\u05e9\\u05dc\\u05d5\\u05dd","code":2086,"level":"warning","endColumn":2,"column":1,"endLine":1,"line":1,"file":"a.sh"},{"file":"a.sh","line":1,"endLine":1,"column":1,"endColumn":2,"level":"warning","code":2086,"message":"שלום","fix":{"replacements":[{"precedence":1,"insertionPoint":"beforeStart","line":1,"column":1,"endLine":1,"endColumn":2,"replacement":"\\\"$x\\\""}]}}]\r\n';
const decoded = JSON.parse(literal); // Only known literal fixtures, not an untrusted parser.
function representation(raw) {
  return { profile: resolved.representation.profile, raw_sha256: hash(raw), decoded_sha256: hash(JSON.stringify(decoded)), occurrences: 2 };
}
test('literal full fields/fix and repeated occurrences remain distinct from spelling', () => {
  assert.equal(decoded.length, 2); assert.deepEqual(decoded[0], decoded[1]);
  assert.deepEqual(JSON.parse(reordered), decoded); assert.notEqual(hash(literal), hash(reordered));
  const expected = clone(linked); expected.representation = representation(literal);
  const alternative = clone(expected); alternative.representation = representation(reordered);
  assert.equal(compare(expected, alternative).state, 'indeterminate');
  assert.equal(compare(alternative, alternative).wire, 'UNKNOWN');
});
for (const k of ['raw_sha256', 'decoded_sha256', 'occurrences', 'profile']) mutate(`representation mutation ${k}`, e => { e.representation[k] = k === 'occurrences' ? 1 : k === 'profile' ? 'five-field-subset' : hash('lost-field'); });
for (const k of Object.keys(decoded[0])) test(`concrete diagnostic value mutation ${k} changes preserved value digest`, () => {
  const changed = clone(decoded); changed[0][k] = k === 'fix' ? null : typeof changed[0][k] === 'number' ? 9 : 'changed';
  assert.notEqual(hash(JSON.stringify(changed)), hash(JSON.stringify(decoded)));
});
for (const k of Object.keys(decoded[0].fix.replacements[0])) test(`concrete replacement mutation ${k} changes preserved value digest`, () => {
  const changed = clone(decoded); changed[0].fix.replacements[0][k] = typeof changed[0].fix.replacements[0][k] === 'number' ? 9 : 'changed';
  assert.notEqual(hash(JSON.stringify(changed)), hash(JSON.stringify(decoded)));
});
test('dropping or deduplicating a serialized occurrence changes identity', () => { assert.notEqual(hash(JSON.stringify(decoded.slice(1))), hash(JSON.stringify(decoded))); });
test('retained S7 bytes and normative profile, S2 leaves, coverage and identity remain intact', () => {
  for (const p of rules.predecessors) assert.equal(hash(readFileSync(join(root, p.path))), p.sha256);
  assert.equal(prior.profile.diagnostic_fields.length, 9); assert.equal(prior.profile.replacement_fields.length, 7);
  assert.deepEqual(rules.coverage, prior.coverage); assert.deepEqual(rules.identity, prior.identity);
  assert.deepEqual(rules.unresolved_s2_leaves, prior.unresolved_s2_leaves); assert.equal(rules.unresolved_s2_leaves.length, 15);
  assert.equal(rules.closure, 'UNVERIFIED_DO_NOT_WIRE'); assert.equal(rules.future_workflow_sha, null);
  assert.equal(rules.compatibility_requirements.wire_status, 'UNKNOWN'); assert.deepEqual(rules.compatibility_requirements.supported_wire_claims, []);
});
