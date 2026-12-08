// Finite hand-written synthetic fixtures and test-local model only. No exports,
// emitter/helper/process execution, runtime consumer, or authentication.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {createHash} = require('node:crypto');
const read = p => readFileSync(resolve(__dirname, '..', p));
const spec = JSON.parse(read('templates/trusted-pr-validation.shellcheck-emitter.json'));
const s6 = JSON.parse(read('templates/trusted-pr-validation.diagnostics.json'));
const bytes = s => Buffer.from(s, 'utf8');
const FIELDS = 'file line endLine column endColumn level code message fix';
const REPLACEMENT = 'precedence insertionPoint line column endLine endColumn replacement';
const keys = (x, names) => {
  assert.ok(x && typeof x === 'object' && !Array.isArray(x));
  assert.deepEqual(Object.keys(x).sort(), names.split(' ').sort());
};
const scalar = s => typeof s === 'string' && !/[\uD800-\uDFFF]/u.test(s);
const integer = (n, min=1) => assert.ok(Number.isSafeInteger(n) && n >= min && n <= 999999);
const range = r => {
  for(const k of ['line','column','endLine','endColumn']) integer(r[k]);
  assert.ok(r.endLine > r.line || (r.endLine === r.line && r.endColumn >= r.column));
};

// Deliberately local and bounded: detect duplicate decoded names BEFORE object
// materialization. JSON.parse alone would erase duplicate/conflicting members.
function parseLiteral(text) {
  let i=0;
  const ws = () => { while(/[ \t\r\n]/u.test(text[i] || '') && i < text.length) i++; };
  function string() {
    const start=i++;
    while(i < text.length) {
      const c=text[i++];
      if(c === '\\') { i++; continue; }
      if(c === '"') {
        const s=JSON.parse(text.slice(start,i)); assert.ok(scalar(s)); return s;
      }
    }
    throw Error('incomplete string');
  }
  function value(depth) {
    assert.ok(depth <= 8); ws(); const c=text[i];
    if(c === '"') return string();
    if(c === '[' || c === '{') {
      const object=c === '{', end=object ? '}' : ']'; i++; ws();
      const result=object ? Object.create(null) : [], names=new Set();
      if(text[i] === end) { i++; return result; }
      for(;;) {
        let k;
        if(object) {
          assert.equal(text[i],'"'); k=string(); assert.ok(!names.has(k)); names.add(k);
          ws(); assert.equal(text[i++],':');
        }
        const v=value(depth+1); if(object) result[k]=v; else result.push(v);
        ws(); if(text[i] === end) { i++; return result; }
        assert.equal(text[i++],','); ws();
      }
    }
    const token=/^(?:null|true|false|-?(?:0|[1-9][0-9]*))/u.exec(text.slice(i));
    assert.ok(token); i+=token[0].length;
    assert.notEqual(token[0],'-0');
    const v=JSON.parse(token[0]);
    if(typeof v === 'number') assert.ok(Number.isSafeInteger(v));
    return v;
  }
  const result=value(0); ws(); assert.equal(i,text.length); return result;
}

function decodeFixture(input) {
  const raw=[...input];
  try {
    assert.ok(Buffer.isBuffer(input) && input.length <= 65536);
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);
    assert.ok(!text.startsWith('\uFEFF'));
    const records=parseLiteral(text);
    assert.ok(Array.isArray(records) && records.length <= 128);
    for(const r of records) {
      keys(r,FIELDS); range(r); integer(r.code);
      assert.ok(scalar(r.file) && r.file.length && scalar(r.message) && r.message.length);
      assert.ok(['error','warning','info','style'].includes(r.level));
      if(r.fix !== null) {
        keys(r.fix,'replacements');
        assert.ok(Array.isArray(r.fix.replacements) && r.fix.replacements.length <= 128);
        for(const f of r.fix.replacements) {
          keys(f,REPLACEMENT); range(f); integer(f.precedence,-999999);
          assert.ok(['beforeStart','afterEnd'].includes(f.insertionPoint)); assert.ok(scalar(f.replacement));
        }
      }
    }
    return {format_state:'compatible_synthetic',raw,records};
  } catch {
    return {format_state:'indeterminate',raw};
  }
}

const EMPTY='[]';
const ONE='[{"file":"-","line":2,"endLine":2,"column":6,"endColumn":8,"level":"warning","code":2086,"message":"Quote this.","fix":null}]';
const FIX='[{"file":"dir/שלום.sh","line":2,"endLine":3,"column":6,"endColumn":8,"level":"info","code":2086,"message":"Quote \\"x\\".\\nNext \\u263a","fix":{"replacements":[{"precedence":1,"insertionPoint":"beforeStart","line":2,"column":6,"endLine":2,"endColumn":6,"replacement":"\\""},{"precedence":-1,"insertionPoint":"afterEnd","line":3,"column":8,"endLine":3,"endColumn":8,"replacement":""}]}}]';
const REORDERED=' \r\n[ { "fix": null, "message":"Quote this.", "code":2086, "level":"warning", "endColumn":8, "column":6, "endLine":2, "line":2, "file":"-" } ]\t\r\n';
const ESCAPED='[{"\\u0066ile":"\\u002d","line":2,"endLine":2,"column":6,"endColumn":8,"level":"warning","code":2086,"message":"Quote this\\u002e","fix":null}]\n';
const MULTI='[{"file":"a.sh","line":2,"endLine":2,"column":6,"endColumn":8,"level":"warning","code":2086,"message":"Quote this.","fix":null},{"file":"b.sh","line":4,"endLine":4,"column":1,"endColumn":3,"level":"error","code":1000,"message":"Other.","fix":{"replacements":[]}}]';
const REPEATED='[{"file":"-","line":2,"endLine":2,"column":6,"endColumn":8,"level":"warning","code":2086,"message":"Quote this.","fix":null},{"file":"-","line":2,"endLine":2,"column":6,"endColumn":8,"level":"warning","code":2086,"message":"Quote this.","fix":null}]';
const plain = x => JSON.parse(JSON.stringify(x));

test('requirements bind predecessors and preserve all policy/identity/unknown leaves', () => {
  assert.equal(spec.kind,'INERT_SHELLCHECK_EMITTER_REQUIREMENTS_NO_RUNTIME_CONSUMER');
  assert.equal(spec.closure,'UNVERIFIED_DO_NOT_WIRE'); assert.equal(spec.implementation,'UNIMPLEMENTED');
  assert.equal(spec.requirements_status,'SPECIFIED_NOT_ENFORCED'); assert.equal(spec.future_workflow_sha,null);
  for(const f of spec.predecessors) assert.equal(createHash('sha256').update(read(f.path)).digest('hex'),f.sha256);
  for(const k of ['coverage','identity','unresolved_s2_leaves']) assert.deepEqual(spec[k],s6[k]);
  for(const proof of s6.remaining_proof) assert.ok(spec.remaining_proof.includes(proof));
  assert.equal(spec.unresolved_s2_leaves.length,15);
  assert.deepEqual(spec.coverage.direct_groups,['changes','workflow-lint','scripts','supply-chain']);
  assert.deepEqual(spec.coverage.allow_skipped,[]); assert.equal(spec.coverage.direct_success_only,true);
  assert.equal(spec.source_boundary.sources.length,5); assert.equal(spec.source_boundary.shellcheck_file_cap,8);
  assert.equal(spec.source_boundary.execution,false);
  assert.deepEqual(spec.profile.diagnostic_fields.sort(),FIELDS.split(' ').sort());
  assert.deepEqual(spec.profile.replacement_fields.sort(),REPLACEMENT.split(' ').sort());
});

for(const [name,text,count] of [['empty',EMPTY,0],['one',ONE,1],['fix/Unicode/escaped newline',FIX,1],['reordered whitespace',REORDERED,1],['escaped names/text',ESCAPED,1],['multiple files',MULTI,2],['repeated occurrences',REPEATED,2],['LF','[]\n',0],['CRLF','[]\r\n',0]]) {
  test(`literal synthetic ${name}: preserve raw and every decoded field`, () => {
    const input=bytes(text), before=Buffer.from(input), r=decodeFixture(input);
    assert.equal(r.format_state,'compatible_synthetic'); assert.equal(r.records.length,count);
    assert.deepEqual(plain(r.records),JSON.parse(text)); assert.deepEqual(r.raw,[...input]); assert.deepEqual(input,before);
  });
}
test('representation variants retain distinct raw and equal diagnostic values', () => {
  for(const text of [REORDERED,ESCAPED]) {
    assert.deepEqual(plain(decodeFixture(bytes(text)).records),JSON.parse(ONE));
    assert.notDeepEqual(decodeFixture(bytes(text)).raw,decodeFixture(bytes(ONE)).raw);
  }
});
test('fix fields, original location, severity and Unicode newline survive', () => {
  const r=plain(decodeFixture(bytes(FIX)).records)[0];
  assert.equal(r.file,'dir/שלום.sh'); assert.equal(r.message,'Quote "x".\nNext ☺');
  assert.equal(r.level,'info'); assert.equal(r.line,2); assert.equal(r.endLine,3);
  assert.equal(r.fix.replacements[0].replacement,'"'); assert.equal(r.fix.replacements[1].replacement,'');
});
test('identical occurrences are never compacted', () => {
  const r=decodeFixture(bytes(REPEATED)); assert.equal(r.records.length,2); assert.deepEqual(r.records[0],r.records[1]);
});

const invalid=[
  ['null','null'],['json1 wrapper','{"comments":[]}'],['object','{}'],['incomplete','['],['empty stream',''],
  ['trailing document','[][]'],['trailing junk','[]x'],['trailing comma','[1,]'],['BOM','\uFEFF[]'],
  ['duplicate same root field',ONE.replace('"line":2','"line":2,"line":2')],
  ['duplicate conflicting field',ONE.replace('"line":2','"line":2,"line":3')],
  ['duplicate escaped name',ONE.replace('"line":2','"line":2,"\\u006cine":2')],
  ['nested duplicate',FIX.replace('"precedence":1','"precedence":1,"precedence":2')],
  ['unknown field',ONE.replace('"fix":null','"fix":null,"origin":"invented"')],
  ['unknown fix field',FIX.replace('"replacements":','"aux":0,"replacements":')],
  ['unknown replacement field',FIX.replace('"precedence":1','"precedence":1,"file":"x"')],
  ['five-field S5 subset','[{"line":2,"column":6,"level":"warning","code":2086,"message":"Quote this."}]'],
  ['missing fix',ONE.replace(',"fix":null','')],['fraction',ONE.replace('"line":2','"line":2.0')],
  ['exponent',ONE.replace('"line":2','"line":2e0')],['unsafe integer',ONE.replace('2086','9007199254740993')],
  ['negative zero',ONE.replace('2086','-0')],['lone surrogate',ONE.replace('Quote this.','\\ud800')],
  ['raw newline string',ONE.replace('Quote this.','bad\nmessage')],['unknown severity',ONE.replace('warning','notice')],
];
for(const [name,text] of invalid) test(`unsupported ${name} remains indeterminate with raw intact`, () => {
  const r=decodeFixture(bytes(text)); assert.equal(r.format_state,'indeterminate'); assert.deepEqual(r.raw,[...bytes(text)]);
  assert.equal(r.records,undefined);
});
for(const input of [Buffer.from([255]),Buffer.from([0xc3]),Buffer.from([0xef,0xbb,0xbf,91,93]),bytes(' '.repeat(65537))]) {
  test(`invalid encoding/size ${createHash('sha256').update(input).digest('hex')}`, () => {
    const r=decodeFixture(input); assert.equal(r.format_state,'indeterminate'); assert.deepEqual(r.raw,[...input]);
  });
}
for(const key of FIELDS.split(' ')) for(const value of [undefined,true,{},[]]) test(`reject malformed ${key}=${String(value)}`, () => {
  const r=JSON.parse(ONE); if(value === undefined) delete r[0][key]; else r[0][key]=value;
  assert.equal(decodeFixture(bytes(JSON.stringify(r))).format_state,'indeterminate');
});
for(const key of ['line','endLine','column','endColumn','code']) for(const value of [0,-1,1000000]) test(`reject ${key} bound ${value}`, () => {
  const r=JSON.parse(ONE); r[0][key]=value; assert.equal(decodeFixture(bytes(JSON.stringify(r))).format_state,'indeterminate');
});
for(const [name,mutate] of [
  ['reversed end',r=>r[0].endLine=1],['empty file',r=>r[0].file=''],['empty message',r=>r[0].message=''],
  ['fix false',r=>r[0].fix=false],['missing replacements',r=>r[0].fix={}],
  ['replacement enum',r=>r[0].fix.replacements[0].insertionPoint='before'],
  ['replacement fractional precedence',r=>r[0].fix.replacements[0].precedence=0.1],
  ['replacement reversed end',r=>r[0].fix.replacements[0].endLine=1],
  ['replacement missing text',r=>delete r[0].fix.replacements[0].replacement],
  ['too many replacements',r=>r[0].fix.replacements=Array(129).fill(r[0].fix.replacements[0])],
]) test(`reject concrete mutation ${name}`, () => {
  const r=JSON.parse(FIX); mutate(r); assert.equal(decodeFixture(bytes(JSON.stringify(r))).format_state,'indeterminate');
});
test('diagnostic count finite boundary', () => {
  const r=JSON.parse(ONE)[0];
  assert.equal(decodeFixture(bytes(JSON.stringify(Array(128).fill(r)))).records.length,128);
  assert.equal(decodeFixture(bytes(JSON.stringify(Array(129).fill(r)))).format_state,'indeterminate');
});
test('depth and malformed lexical inputs are bounded', () => {
  for(const text of ['['.repeat(10)+']'.repeat(10),'[true]','[false]','[null]','[01]','["unterminated]','["bad\\q"]'])
    assert.equal(decodeFixture(bytes(text)).format_state,'indeterminate');
});

// This checks only fixture format agreement. It does not classify process output
// or evaluate a gate. A self-consistent forgery demonstrates the missing authority.
function agreement(expected,input) {
  const r=decodeFixture(input);
  if(r.format_state !== 'compatible_synthetic' || JSON.stringify(expected) !== JSON.stringify(plain(r.records)))
    return {state:'rejected',reason:'FORMAT_OR_DATA_DISAGREEMENT'};
  return {state:'consistent_unaccepted',reason:'POLICY_MATCH_NOT_AUTHENTICATED'};
}
test('self-consistent fabricated tool output supplies no authentication', () => {
  const forged=bytes('[]'); // Neither a process nor an invocation exists.
  assert.deepEqual(agreement([],forged),{state:'consistent_unaccepted',reason:'POLICY_MATCH_NOT_AUTHENTICATED'});
});
for(const [name,mutate] of [
  ['drop occurrence',r=>r.pop()],['repeat occurrence',r=>r.push(r[0])],['change file',r=>r[0].file='other'],
  ['change original location',r=>r[0].column++],['change severity',r=>r[0].level='style'],
  ['change code',r=>r[0].code++],['trim period',r=>r[0].message='Quote this'],['lose fix',r=>r[1].fix=null],
]) test(`preservation oracle detects ${name}`, () => {
  const original=JSON.parse(MULTI), changed=structuredClone(original); mutate(changed);
  assert.equal(agreement(original,bytes(JSON.stringify(changed))).state,'rejected');
});
