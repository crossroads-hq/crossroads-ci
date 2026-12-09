"use strict";

// Explicit synthetic bytes only. No exports, command execution, collector or
// runtime caller. This finite model is deliberately narrower than upstream.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { TextDecoder } = require("node:util");
const { evaluateTrustedGate } = require("./trusted-gate-policy");
const bytes = text => Array.from(Buffer.from(text, "utf8"));
const read = p => fs.readFileSync(path.join(__dirname, "..", p));
const spec = JSON.parse(read("templates/trusted-pr-validation.outputs.json"));
const prior = JSON.parse(read("templates/trusted-pr-validation.helpers.json"));
const template = JSON.parse(read("templates/trusted-pr-validation.template.json"));
const clone = x => structuredClone(x);
const keys = (x, names) => assert.deepEqual(Object.keys(x).sort(), names.split(" ").sort());
const unique = xs => assert.equal(new Set(xs).size, xs.length);
const GROUPS = ["changes", "workflow-lint", "scripts", "supply-chain"];
const MATCH = {state:"consistent_unaccepted", reason:"POLICY_MATCH_NOT_AUTHENTICATED"};
const PHASES = ["construction", "spawn", "invocation", "stdin_write", "stdin_close", "wait"];
const LIMITS = {stream_bytes:65536, diagnostics:128, coordinate_max:999999, normal_exit_max:255};
const positive = x => Number.isSafeInteger(x) && x > 0;
const coordinate = x => positive(x) && x <= LIMITS.coordinate_max;

function inspect(s) {
  keys(s, "schema_version kind version closure implementation requirements_status future_workflow_sha source_boundary source_observations normative_profile coverage identity unresolved_s2_leaves remaining_proof");
  assert.equal(s.schema_version, 1); assert.equal(s.version, "dyr01-s5-v1");
  assert.equal(s.kind, "INERT_HELPER_OUTPUT_REQUIREMENTS_NO_RUNTIME_CONSUMER");
  assert.equal(s.closure, "UNVERIFIED_DO_NOT_WIRE"); assert.equal(s.implementation, "UNIMPLEMENTED");
  assert.equal(s.requirements_status, "SPECIFIED_NOT_ENFORCED"); assert.equal(s.future_workflow_sha, null);
  assert.deepEqual(s.source_boundary, {predecessor:"templates/trusted-pr-validation.helpers.json", sha256:"ad2b2a95512211c4b290726307c324942c2c47b3d01386bdb8eca2458ff3d8bc", saved_sources_reused:10, new_upstream_files:0, execution:false, publisher_authentication:false, installed_runtime_equality:"UNVERIFIED"});
  assert.equal(createHash("sha256").update(read(s.source_boundary.predecessor)).digest("hex"), s.source_boundary.sha256);
  assert.equal(s.source_observations.length, 6); unique(s.source_observations.map(x => x.id));
  for (const f of s.source_observations) for (const r of f.refs) {
    const source = prior.sources.find(x => x.id === r.source);
    assert.ok(source && positive(r.start) && r.end >= r.start && r.end <= source.lines);
  }
  assert.equal(s.normative_profile.scope, "FINITE_SYNTHETIC_DECODER_INPUT_SUBSET_NOT_FULL_UPSTREAM_FORMAT");
  assert.deepEqual(s.normative_profile.limits, LIMITS);
  assert.deepEqual(s.normative_profile.outcomes, ["no_findings", "findings", "helper_failure", "indeterminate"]);
  assert.deepEqual(s.normative_profile.parse_status, ["complete", "malformed", "unsupported", "incomplete", "not_attempted"]);
  assert.deepEqual(s.normative_profile.shellcheck.normal_exit, {0:"no_findings_only_with_empty_array",1:"findings_only_with_one_or_more_profile_records",2:"helper_failure",3:"helper_failure",4:"helper_failure"});
  assert.deepEqual(s.normative_profile.pyflakes.normal_exit, {0:"no_findings_only_with_empty_stdout",1:"findings_only_with_one_or_more_profile_lines"});
  assert.equal(s.normative_profile.pyflakes.mapping_status, "CONDITIONAL_API_MAIN_PATH_NOT_CONSOLE_ENTRYPOINT_PROOF");
  for (const k of ["coverage", "identity", "unresolved_s2_leaves", "remaining_proof"]) assert.deepEqual(s[k], prior[k]);
  assert.equal(s.unresolved_s2_leaves.length, 15);
  assert.deepEqual(s.coverage.direct_groups, GROUPS); assert.deepEqual(s.coverage.allow_skipped, []);
}

// Original bytes and process fields remain in the synthetic record unchanged.
// parse_status is independent of outcome, including known failure exits.
function decode(stream) {
  keys(stream, "bytes complete encoding");
  assert.equal(stream.complete, true); assert.equal(stream.encoding, "utf-8");
  assert.ok(Array.isArray(stream.bytes) && stream.bytes.length <= LIMITS.stream_bytes);
  assert.ok(stream.bytes.every(x => Number.isInteger(x) && x >= 0 && x <= 255));
  assert.ok(!(stream.bytes[0] === 239 && stream.bytes[1] === 187 && stream.bytes[2] === 191));
  const text = new TextDecoder("utf-8", {fatal:true}).decode(Uint8Array.from(stream.bytes));
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text));
  return text;
}
function parseOutput(helper, text) {
  if (helper === "shellcheck") {
    let rows;
    try { rows = JSON.parse(text); } catch { return {status:"malformed", count:null}; }
    try {
      assert.ok(Array.isArray(rows) && rows.length <= LIMITS.diagnostics);
      assert.ok(text === JSON.stringify(rows) || text === JSON.stringify(rows) + "\n");
      for (const r of rows) {
        keys(r, "line column level code message");
        assert.ok(coordinate(r.line) && coordinate(r.column) && positive(r.code));
        assert.ok(["error", "warning", "info", "style"].includes(r.level));
        assert.equal(typeof r.message, "string"); assert.ok(r.message.length > 0);
        assert.ok(!/[\u0000-\u001f\u007f]/u.test(r.message));
      }
      return {status:"complete", count:rows.length};
    } catch { return {status:"unsupported", count:null}; }
  }
  if (text === "") return {status:"complete", count:0};
  if (!text.endsWith("\n")) return {status:"incomplete", count:null};
  const lines = text.slice(0, -1).split("\n");
  if (lines.length > LIMITS.diagnostics) return {status:"unsupported", count:null};
  for (const line of lines) {
    const m = /^<stdin>:([1-9][0-9]{0,5}):([1-9][0-9]{0,5}): ([^\r\n]+)\r?$/u.exec(line);
    if (!m || !coordinate(Number(m[1])) || !coordinate(Number(m[2]))) return {status:"unsupported", count:null};
  }
  return {status:"complete", count:lines.length};
}
function classify(helper, r) {
  let parsed = {status:"not_attempted", count:null};
  const result = outcome => ({outcome, parse_status:parsed.status, diagnostics:parsed.count});
  try {
    assert.ok(["shellcheck", "pyflakes"].includes(helper));
    keys(r, "selection process completion stdout stderr discarded_bytes discarded_diagnostics");
    assert.equal(r.selection, "enabled");
    assert.equal(r.discarded_bytes, 0); assert.equal(r.discarded_diagnostics, 0);
    keys(r.process, PHASES.join(" ") + " error");
    keys(r.completion, "kind exit_code signal");
    const stdout = decode(r.stdout), stderr = decode(r.stderr);
    const failed = PHASES.findIndex(k => r.process[k] === "failed");
    if (failed !== -1) {
      PHASES.forEach((k, i) => assert.equal(r.process[k], i < failed ? "complete" : i === failed ? "failed" : "not_started"));
      assert.equal(typeof r.process.error, "string"); assert.ok(r.process.error.length > 0);
      assert.deepEqual(r.completion, {kind:failed === PHASES.length - 1 ? "unknown" : "not_started", exit_code:null, signal:null});
      return result("helper_failure");
    }
    for (const k of PHASES) assert.equal(r.process[k], "complete");
    assert.equal(r.process.error, null);
    assert.equal(r.completion.kind, "normal"); assert.equal(r.completion.signal, null);
    const code = r.completion.exit_code;
    assert.ok(Number.isInteger(code) && code >= 0 && code <= LIMITS.normal_exit_max);
    parsed = parseOutput(helper, stdout);
    if (helper === "shellcheck" && [2, 3, 4].includes(code)) return result("helper_failure");
    if (![0, 1].includes(code) || stderr !== "" || parsed.status !== "complete") return result("indeterminate");
    if (code === 0 && parsed.count === 0) return result("no_findings");
    if (code === 1 && parsed.count > 0) return result("findings");
    return result("indeterminate");
  } catch { return result("indeterminate"); }
}

const stream = text => ({bytes:bytes(text), complete:true, encoding:"utf-8"});
function record(stdout = "[]\n", code = 0, stderr = "") {
  return {selection:"enabled", process:{...Object.fromEntries(PHASES.map(k => [k,"complete"])), error:null}, completion:{kind:"normal", exit_code:code, signal:null}, stdout:stream(stdout), stderr:stream(stderr), discarded_bytes:0, discarded_diagnostics:0};
}
const diagnostic = '[{"line":2,"column":1,"level":"warning","code":2086,"message":"Double quote."}]\n';
const flake = "<stdin>:1:1: undefined name 'x'\n";
const cases = [
  ["SC empty array", "shellcheck", record(), "no_findings", "complete", 0],
  ["SC array no newline", "shellcheck", record("[]"), "no_findings", "complete", 0],
  ["SC diagnostic", "shellcheck", record(diagnostic,1), "findings", "complete", 1],
  ["SC null differs from []", "shellcheck", record("null\n"), "indeterminate", "unsupported", null],
  ["SC absent output", "shellcheck", record(""), "indeterminate", "malformed", null],
  ["SC malformed JSON", "shellcheck", record("[\n"), "indeterminate", "malformed", null],
  ["SC trailing text", "shellcheck", record("[]\nnoise"), "indeterminate", "malformed", null],
  ["SC trailing JSON", "shellcheck", record("[][]"), "indeterminate", "malformed", null],
  ["SC unexpected root", "shellcheck", record("{}"), "indeterminate", "unsupported", null],
  ["SC incomplete record", "shellcheck", record('[{"line":2}]',1), "indeterminate", "unsupported", null],
  ["SC additional emitter fields uninspected", "shellcheck", record(diagnostic.replace('"line":2','"file":"-","line":2'),1), "indeterminate", "unsupported", null],
  ["SC duplicate field", "shellcheck", record(diagnostic.replace('"line":2','"line":2,"line":2'),1), "indeterminate", "unsupported", null],
  ["SC TAB whitespace outside canonical subset", "shellcheck", record("[]\t"), "indeterminate", "unsupported", null],
  ["SC pretty JSON outside subset", "shellcheck", record("[ ]\n"), "indeterminate", "unsupported", null],
  ["SC code0 with diagnostic", "shellcheck", record(diagnostic,0), "indeterminate", "complete", 1],
  ["SC code1 without diagnostic", "shellcheck", record("[]",1), "indeterminate", "complete", 0],
  ["SC stderr only", "shellcheck", record("",0,"failure\n"), "indeterminate", "malformed", null],
  ["SC noisy stderr", "shellcheck", record("[]",0,"noise\n"), "indeterminate", "complete", 0],
  ["SC mixed channels", "shellcheck", record(diagnostic,1,"noise\n"), "indeterminate", "complete", 1],
  ["PF empty stdout", "pyflakes", record(""), "no_findings", "complete", 0],
  ["PF recognized line", "pyflakes", record(flake,1), "findings", "complete", 1],
  ["PF TAB in diagnostic message", "pyflakes", record("<stdin>:1:1: undefined\tname\n",1), "findings", "complete", 1],
  ["PF CRLF", "pyflakes", record(flake.replace("\n","\r\n"),1), "findings", "complete", 1],
  ["PF two lines", "pyflakes", record(flake+flake,1), "findings", "complete", 2],
  ["PF unmatched text discarded upstream", "pyflakes", record("noise\n",1), "indeterminate", "unsupported", null],
  ["PF unmatched prefix", "pyflakes", record("noise\n"+flake,1), "indeterminate", "unsupported", null],
  ["PF unmatched suffix", "pyflakes", record(flake+"noise\n",1), "indeterminate", "unsupported", null],
  ["PF missing newline", "pyflakes", record(flake.trimEnd(),1), "indeterminate", "incomplete", null],
  ["PF truncated message", "pyflakes", record("<stdin>:1:",1), "indeterminate", "incomplete", null],
  ["PF malformed coordinates", "pyflakes", record("<stdin>:0:x: bad\n",1), "indeterminate", "unsupported", null],
  ["PF incomplete fields", "pyflakes", record("<stdin>:\n",1), "indeterminate", "unsupported", null],
  ["PF syntax continuation", "pyflakes", record("<stdin>:1:7: syntax error\nprint(\n      ^\n",1), "indeterminate", "unsupported", null],
  ["PF stderr diagnostic", "pyflakes", record("",1,flake), "indeterminate", "complete", 0],
  ["PF mixed channels", "pyflakes", record(flake,1,flake), "indeterminate", "complete", 1],
  ["PF code0 with diagnostic", "pyflakes", record(flake,0), "indeterminate", "complete", 1],
  ["PF code1 without diagnostic", "pyflakes", record("",1), "indeterminate", "complete", 0],
  ["PF unknown exit2", "pyflakes", record("",2,"usage\n"), "indeterminate", "complete", 0],
];
test("finite requirements preserve inherited identities and unresolved obligations", () => inspect(spec));
for (const [name, helper, r, outcome, status, count] of cases) test(name, () => {
  const before = clone(r);
  assert.deepEqual(classify(helper,r), {outcome,parse_status:status,diagnostics:count});
  assert.deepEqual(r,before);
});
for (const code of [2,3,4]) for (const text of ["[]", "failure\n", diagnostic]) test(`SC failure exit ${code} retains parse distinction for ${text.slice(0,8)}`, () => {
  const r = record(text,code,"failure detail\n"), before = clone(r), c = classify("shellcheck",r);
  assert.equal(c.outcome,"helper_failure"); assert.equal(c.parse_status,text === "failure\n" ? "malformed" : "complete"); assert.deepEqual(r,before);
});
for (const helper of ["shellcheck","pyflakes"]) {
  const clean = () => record(helper === "shellcheck" ? "[]" : "");
  function rejects(name, mutate) {test(`${helper}: ${name}`, () => {const r = clean(); mutate(r); const before = clone(r); assert.equal(classify(helper,r).outcome,"indeterminate"); assert.deepEqual(r,before);});}
  for (const key of Object.keys(clean())) rejects(`missing ${key}`, r => {delete r[key];});
  for (const phase of PHASES) {
    rejects(`missing phase ${phase}`, r => {delete r.process[phase];});
    rejects(`pending phase ${phase}`, r => {r.process[phase] = "pending";});
    test(`${helper}: explicit ${phase} failure`, () => {
      const r = clean(), index = PHASES.indexOf(phase);
      PHASES.forEach((k,i) => {r.process[k] = i < index ? "complete" : i === index ? "failed" : "not_started";});
      r.process.error = "synthetic phase error"; r.completion = {kind:phase === "wait" ? "unknown" : "not_started",exit_code:null,signal:null};
      assert.equal(classify(helper,r).outcome,"helper_failure");
      r.process.wait = "complete"; if (phase !== "wait") assert.equal(classify(helper,r).outcome,"indeterminate");
    });
  }
  for (const kind of ["signal","timeout","cancelled","unknown","pending","not_started"]) rejects(`terminal ${kind}`, r => {r.completion={kind,exit_code:null,signal:kind === "signal" ? "SIGTERM" : null};});
  for (const code of [null,-1,5,99,256,"0",0.5]) rejects(`unsupported exit ${String(code)}`, r => {r.completion.exit_code=code;});
  for (const channel of ["stdout","stderr"]) {
    rejects(`${channel} truncated`, r => {r[channel].complete=false;});
    rejects(`${channel} unknown completeness`, r => {r[channel].complete=null;});
    rejects(`${channel} replacement forbidden`, r => {r[channel].bytes=[255];});
    rejects(`${channel} incomplete UTF8`, r => {r[channel].bytes=[226,130];});
    rejects(`${channel} BOM`, r => {r[channel].bytes=[239,187,191,...r[channel].bytes];});
    rejects(`${channel} NUL`, r => {r[channel].bytes.push(0);});
    rejects(`${channel} non-byte`, r => {r[channel].bytes=[256];});
    rejects(`${channel} size bound`, r => {r[channel].bytes=Array(LIMITS.stream_bytes+1).fill(32);});
    rejects(`${channel} combined stream`, r => {r[channel].encoding="combined";});
  }
  rejects("discarded diagnostic", r => {r.discarded_diagnostics=1;});
  rejects("unaccounted byte", r => {r.discarded_bytes=1;});
  rejects("unknown loss count", r => {r.discarded_bytes=null;});
  rejects("silent disable", r => {r.selection="disabled";});
  rejects("contradictory signal and normal exit", r => {r.completion.signal="SIGTERM";});
  rejects("invented outcome label", r => {r.claimed_outcome="no_findings";});
  rejects("swallowed phase error", r => {r.process.error="lost error";});
  test(`${helper}: diagnostic count bound`, () => {const r=record(helper === "shellcheck" ? JSON.stringify(Array(129).fill(JSON.parse(diagnostic)[0])) : flake.repeat(129),1); assert.equal(classify(helper,r).outcome,"indeterminate");});
}
for (const [field,value] of [["line",0],["column",1000000],["code",0],["level","unknown"],["message",""]]) test(`SC unsupported diagnostic ${field}`, () => {
  const rows=JSON.parse(diagnostic); rows[0][field]=value; assert.equal(classify("shellcheck",record(JSON.stringify(rows),1)).outcome,"indeterminate");
});

// Inherits S1 context comparison; this envelope is a finite consistency model,
// not a real inventory, receipt, collector, authenticity or coverage proof.
function compare(e,o) {
  try {
    keys(e,"gate graph_version inventory_source units"); keys(o,"gate graph_version inventory_source units descendants");
    assert.deepEqual(evaluateTrustedGate(e.gate,o.gate),MATCH);
    assert.equal(e.graph_version,template.graph_version); assert.equal(o.graph_version,e.graph_version);
    assert.match(e.inventory_source,/^[a-f0-9]{64}$/u); assert.equal(o.inventory_source,e.inventory_source);
    assert.ok(e.units.length > 0 && e.units.length <= 6); unique(e.units.map(x=>x.id));
    assert.equal(o.units.length,e.units.length); unique(o.units.map(x=>x.id));
    keys(o.descendants,spec.unresolved_s2_leaves.join(" "));
    for (const leaf of spec.unresolved_s2_leaves) assert.equal(o.descendants[leaf],"synthetic_only");
    for (const u of e.units) {
      keys(u,"id helper applicability reason identity");
      assert.equal(typeof u.id,"string"); assert.ok(u.id.length > 0);
      assert.ok(["shellcheck","pyflakes"].includes(u.helper));
      assert.ok(["APPLICABLE","NOT_APPLICABLE"].includes(u.applicability));
      assert.equal(typeof u.reason,"string"); assert.ok(u.reason.length > 0);
      keys(u.identity,"source config executable argv stdin environment cwd");
      for (const k of ["source","config","executable","stdin","environment","cwd"]) assert.match(u.identity[k],/^[a-f0-9]{64}$/u);
      assert.ok(Array.isArray(u.identity.argv) && u.identity.argv.every(x=>typeof x === "string"));
      const r=o.units.find(x=>x.id === u.id); keys(r,"id helper applicability reason identity record");
      for (const k of ["id","helper","applicability","reason","identity"]) assert.deepEqual(r[k],u[k]);
      if (u.applicability === "NOT_APPLICABLE") assert.equal(r.record,null);
      else assert.equal(classify(u.helper,r.record).outcome,"no_findings");
    }
    return MATCH;
  } catch {return {state:"rejected",reason:"INCOMPLETE_OR_INCONSISTENT_SYNTHETIC_OUTPUT"};}
}
const sha=c=>c.repeat(40), digest=c=>c.repeat(64);
function fixture(event="pull_request") {
  const candidate=event === "pull_request" ? {kind:event,pull_request_number:"17",head_sha:sha("a"),base_sha:sha("b"),base_ref:"refs/heads/main",event_sha:sha("c"),checkout_sha:sha("c"),ref:"refs/pull/17/merge"} : {kind:event,group_sha:sha("d"),base_sha:sha("b"),base_ref:"refs/heads/main",checkout_sha:sha("d"),ref:"refs/heads/gh-readonly-queue/main/pr-17-example"};
  const gate={schema_version:1,target_repository_id:"1343918015",source:{repository_id:"1343918015",path:".github/workflows/trusted-pr-validation.yml",sha:sha("e")},event,run:{id:"7",attempt:"1"},candidate};
  const units=["shellcheck","pyflakes"].flatMap(helper=>["bash","python"].map(shell=>({id:`synthetic.yml:build:${shell}:${helper}`,helper,applicability:(helper === "shellcheck" ? shell === "bash" : shell === "python") ? "APPLICABLE" : "NOT_APPLICABLE",reason:`synthetic source classifies ${shell}`,identity:{source:digest("1"),config:digest("2"),executable:digest("3"),argv:helper === "shellcheck" ? prior.helper_profiles[0].generated_argv.map(x=>x === "<bash-or-sh>" ? "bash" : x) : [],stdin:digest("4"),environment:digest("5"),cwd:digest("6")}})));
  const e={gate,graph_version:template.graph_version,inventory_source:digest("7"),units};
  const o={...clone(e),gate:{...clone(gate),jobs:GROUPS.map(id=>({id,result:"success"}))},units:units.map(u=>({...clone(u),record:u.applicability === "NOT_APPLICABLE" ? null : record(u.helper === "shellcheck" ? "[]\n" : "")})),descendants:Object.fromEntries(spec.unresolved_s2_leaves.map(x=>[x,"synthetic_only"]))};
  return [e,o];
}
for (const event of ["pull_request","merge_group"]) test(`${event}: literal-byte no-findings remains unaccepted`, () => {const [e,o]=fixture(event), before=clone([e,o]); assert.deepEqual(compare(e,o),MATCH); assert.deepEqual([e,o],before);});
test("internally consistent forged bytes/context do not authenticate", () => {
  const [e,o]=fixture(); e.inventory_source=o.inventory_source=digest("f");
  e.gate.run.id=o.gate.run.id="999"; e.units.forEach((u,i)=>{u.identity.executable=digest("a"); o.units[i].identity=clone(u.identity);});
  assert.deepEqual(compare(e,o),MATCH);
});
function rejectsEnvelope(name,mutate) {test(name,()=>{const [e,o]=fixture(); mutate(e,o); assert.equal(compare(e,o).state,"rejected");});}
for (const [name,helper,r] of cases.filter(x=>x[3] !== "no_findings")) rejectsEnvelope(`parent success cannot hide ${name}`,(e,o)=>{o.units.find(x=>x.helper === helper && x.record).record=clone(r);});
for (const leaf of spec.unresolved_s2_leaves) rejectsEnvelope(`mandatory descendant ${leaf}`,(e,o)=>{delete o.descendants[leaf];});
for (const id of GROUPS) for (const result of ["skipped","failure","cancelled",null,"unknown"]) rejectsEnvelope(`direct ${id} ${result}`,(e,o)=>{o.gate.jobs.find(x=>x.id === id).result=result;});
for (const key of ["source","config","executable","argv","stdin","environment","cwd"]) rejectsEnvelope(`unit identity drift ${key}`,(e,o)=>{o.units[0].identity[key]=key === "argv" ? ["candidate-option"] : digest("f");});
for (const event of ["pull_request","merge_group"]) for (const key of Object.keys(fixture(event)[0].gate.candidate)) test(`${event} candidate ${key} drift`,()=>{const [e,o]=fixture(event); o.gate.candidate[key]="wrong"; assert.equal(compare(e,o).state,"rejected");});
for (const key of ["repository_id","path","sha"]) rejectsEnvelope(`source ${key} drift`,(e,o)=>{o.gate.source[key]="wrong";});
for (const key of ["id","attempt"]) rejectsEnvelope(`run ${key} drift`,(e,o)=>{o.gate.run[key]="99";});
for (const key of ["target_repository_id","event"]) rejectsEnvelope(`envelope ${key} drift`,(e,o)=>{o.gate[key]="wrong";});
for (const [name,mutate] of [
  ["missing process",(e,o)=>{delete o.units[0].record.process;}], ["missing completion",(e,o)=>{delete o.units[0].record.completion;}],
  ["empty expected inventory",(e,o)=>{e.units=[];o.units=[];}], ["missing unit",(e,o)=>{o.units.pop();}],
  ["extra unit",(e,o)=>{o.units.push(clone(o.units[0]));}], ["duplicate unit",(e,o)=>{o.units[1]=clone(o.units[0]);}],
  ["unknown applicability",(e,o)=>{e.units[0].applicability=o.units[0].applicability="UNKNOWN";}],
  ["silent disable as NA",(e,o)=>{o.units[0].applicability="NOT_APPLICABLE";o.units[0].record=null;}],
  ["unbound NA reason",(e,o)=>{e.units[1].reason=o.units[1].reason="";}], ["NA invocation",(e,o)=>{o.units[1].record=record();}],
  ["graph drift",(e,o)=>{o.graph_version="other";}], ["inventory drift",(e,o)=>{o.inventory_source=digest("f");}],
  ["invented authority",(e,o)=>{o.authenticated=true;}]
]) rejectsEnvelope(name,mutate);
