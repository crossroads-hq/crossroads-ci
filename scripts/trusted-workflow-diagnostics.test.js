// Inert, test-local model over explicit finite synthetic data. No runtime export.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {createHash} = require('node:crypto');
const read = p => readFileSync(resolve(__dirname, '..', p));
const spec = JSON.parse(read('templates/trusted-pr-validation.diagnostics.json'));
const s5 = JSON.parse(read('templates/trusted-pr-validation.outputs.json'));
const s4 = JSON.parse(read('templates/trusted-pr-validation.helpers.json'));
const clone = x => structuredClone(x);
const bytes = text => [...Buffer.from(text, 'utf8')];
const GROUPS = ['changes','workflow-lint','scripts','supply-chain'];
const STAGES = ['extracted','filtered','sorted','forwarded'];
const POLICY = 'dyr01-s6-no-exemptions-v1';
const keys = (x, names) => assert.deepEqual(Object.keys(x).sort(), names.split(' ').sort());
const unique = xs => assert.equal(new Set(xs).size, xs.length);
const bounded = (xs, max) => assert.ok(Array.isArray(xs) && xs.length <= max);
const nonempty = x => typeof x === 'string' && x.length > 0;
const raw = xs => { bounded(xs,65536); assert.ok(xs.every(x => Number.isInteger(x) && x >= 0 && x <= 255)); };

test('requirements bind exact predecessors, source locations and retained policy', () => {
  assert.equal(spec.kind,'INERT_DIAGNOSTIC_ACCOUNTING_REQUIREMENTS_NO_RUNTIME_CONSUMER');
  assert.equal(spec.closure,'UNVERIFIED_DO_NOT_WIRE'); assert.equal(spec.implementation,'UNIMPLEMENTED');
  assert.equal(spec.requirements_status,'SPECIFIED_NOT_ENFORCED'); assert.equal(spec.future_workflow_sha,null);
  assert.deepEqual(spec.predecessors.map(x => x.head),['f26a0cbc37f521148bb38ed0e73f8bd87cac6db1','345f54d02e8094cbd28d218f6c02c27ff35d81f0']);
  for (const p of spec.predecessors) {
    assert.equal(createHash('sha256').update(read(p.path)).digest('hex'),p.sha256);
    assert.equal(p.source_files.length,3);
    for(const f of p.source_files) assert.equal(createHash('sha256').update(read(f.path)).digest('hex'),f.sha256);
  }
  assert.deepEqual(spec.source_boundary,{inventory_path:'templates/trusted-pr-validation.helpers.json',inventory_sha256:'ad2b2a95512211c4b290726307c324942c2c47b3d01386bdb8eca2458ff3d8bc',saved_sources_reused:10,new_upstream_files:0,execution:false,publisher_authentication:false,installed_runtime_equality:'UNVERIFIED'});
  assert.equal(spec.source_observations.length,5); unique(spec.source_observations.map(x => x.id));
  for (const o of spec.source_observations) for (const r of o.refs) {
    const source = s4.sources.find(x => x.id === r.source);
    assert.ok(source && Number.isInteger(r.start) && r.start > 0 && r.end >= r.start && r.end <= source.lines);
  }
  assert.deepEqual(spec.policy,{id:POLICY,authority:'EXTERNAL_IMMUTABLE_POLICY_REQUIRED_NOT_IMPLEMENTED',allow_filtered:[],allow_deduplicated:[],allow_skipped:[],candidate_text_authority:false});
  assert.deepEqual(spec.normative.bounds,{units:16,diagnostics_per_unit:128,errors_per_unit:16,raw_bytes_per_record:65536});
  for (const k of ['coverage','identity','unresolved_s2_leaves','remaining_proof']) assert.deepEqual(spec[k],s5[k]);
  assert.equal(spec.unresolved_s2_leaves.length,15); assert.deepEqual(spec.coverage.direct_groups,GROUPS);
});

function context(event='pull_request') {
  const sha = c => c.repeat(40);
  return {source:{repository_id:'100',path:'.github/workflows/future.yml',sha:sha('a')},target_repository_id:'200',event,run:{id:'300',attempt:'1'},graph_version:'synthetic-graph-v1',candidate:event === 'pull_request'
    ? {kind:event,pull_request_number:'7',head_sha:sha('b'),base_sha:sha('c'),base_ref:'refs/heads/main',event_sha:sha('d'),checkout_sha:sha('d'),ref:'refs/pull/7/merge'}
    : {kind:event,group_sha:sha('e'),base_sha:sha('c'),base_ref:'refs/heads/main',checkout_sha:sha('e'),ref:'refs/heads/gh-readonly-queue/main/synthetic'}};
}
function validateContext(c) {
  keys(c,'source target_repository_id event run graph_version candidate'); keys(c.source,'repository_id path sha'); keys(c.run,'id attempt');
  for (const x of [c.source.repository_id,c.target_repository_id,c.run.id,c.run.attempt]) assert.match(x,/^[1-9][0-9]*$/u);
  assert.match(c.source.sha,/^[a-f0-9]{40}$/u); assert.ok(nonempty(c.source.path) && nonempty(c.graph_version));
  const p=c.candidate; assert.equal(p.kind,c.event); assert.equal(p.base_ref,'refs/heads/main');
  if(c.event==='pull_request') {
    keys(p,'kind pull_request_number head_sha base_sha base_ref event_sha checkout_sha ref');
    assert.match(p.pull_request_number,/^[1-9][0-9]*$/u); assert.equal(p.checkout_sha,p.event_sha);
    assert.equal(p.ref,`refs/pull/${p.pull_request_number}/merge`);
    for(const x of [p.head_sha,p.base_sha,p.event_sha,p.checkout_sha]) assert.match(x,/^[a-f0-9]{40}$/u);
  } else {
    assert.equal(c.event,'merge_group'); keys(p,'kind group_sha base_sha base_ref checkout_sha ref');
    assert.equal(p.checkout_sha,p.group_sha); assert.ok(p.ref.startsWith('refs/heads/gh-readonly-queue/main/'));
    for(const x of [p.group_sha,p.base_sha,p.checkout_sha]) assert.match(x,/^[a-f0-9]{40}$/u);
  }
}
// The original record is already classified under S5. This model does not
// reimplement or authenticate its raw-output parser. Literal raw bytes below
// illustrate that boundary; exact original records must survive every stage.
function validateOriginal(o, unit) {
  keys(o,'unit context classification completion diagnostics errors raw_stdout raw_stderr');
  assert.deepEqual(o.unit,unit); validateContext(o.context);
  bounded(o.diagnostics,128); bounded(o.errors,16); raw(o.raw_stdout); raw(o.raw_stderr);
  unique(o.diagnostics.map(x=>x.id)); unique(o.errors.map(x=>x.id));
  for(const d of o.diagnostics) {
    keys(d,'id origin severity code message line column raw');
    assert.ok([d.id,d.origin,d.severity,d.message].every(nonempty)); assert.ok(d.code===null || nonempty(d.code));
    assert.ok(Number.isInteger(d.line) && d.line>0 && Number.isInteger(d.column) && d.column>0); raw(d.raw);
  }
  for(const e of o.errors) { keys(e,'id origin message raw'); assert.ok([e.id,e.origin,e.message].every(nonempty)); raw(e.raw); }
  keys(o.completion,'kind exit_code');
  assert.ok(['no_findings','findings','helper_failure','indeterminate','NOT_APPLICABLE'].includes(o.classification));
  if(unit.applicability==='NOT_APPLICABLE') {
    assert.ok(nonempty(unit.reason)); assert.equal(o.classification,'NOT_APPLICABLE');
    assert.deepEqual(o.completion,{kind:'not_invoked',exit_code:null});
    assert.deepEqual([o.diagnostics,o.errors,o.raw_stdout,o.raw_stderr],[[],[],[],[]]);
  } else {
    assert.equal(unit.applicability,'applicable'); assert.equal(unit.reason,null);
    if(o.classification==='no_findings' || o.classification==='findings') {
      assert.deepEqual(o.completion,{kind:'normal',exit_code:o.classification==='findings'?1:0});
      assert.equal(o.diagnostics.length>0,o.classification==='findings'); assert.equal(o.errors.length,0);
    } else assert.ok(['helper_failure','indeterminate'].includes(o.classification));
  }
}

function reconcile(expected, observed) {
  let reason='INVALID_ACCOUNTING', classification='indeterminate';
  const reject=()=>({state:'rejected',reason,classification});
  try {
    keys(expected,'context units descendants policy'); keys(observed,'context originals units descendants groups parent policy');
    validateContext(expected.context); validateContext(observed.context); assert.deepEqual(observed.context,expected.context);
    assert.equal(expected.policy,POLICY); assert.equal(observed.policy,expected.policy);
    bounded(expected.units,16); assert.ok(expected.units.length>0); unique(expected.units.map(x=>x.id));
    assert.deepEqual(expected.descendants,spec.unresolved_s2_leaves);
    assert.equal(observed.originals.length,expected.units.length); assert.equal(observed.units.length,expected.units.length);
    unique(observed.originals.map(x=>x.unit.id)); unique(observed.units.map(x=>x.id));
    const states=[];
    for(const unit of expected.units) {
      keys(unit,'id workflow job step helper helper_identity applicability reason');
      assert.ok([unit.id,unit.workflow,unit.job,unit.step].every(nonempty));
      assert.ok(['shellcheck','pyflakes'].includes(unit.helper));
      keys(unit.helper_identity,'source config executable argv stdin environment cwd');
      for(const k of ['source','config','executable','stdin','environment','cwd']) assert.match(unit.helper_identity[k],/^[a-f0-9]{64}$/u);
      assert.ok(Array.isArray(unit.helper_identity.argv) && unit.helper_identity.argv.every(x=>typeof x==='string'));
      const o=observed.originals.find(x=>x.unit.id===unit.id), u=observed.units.find(x=>x.id===unit.id);
      validateOriginal(o,unit); assert.deepEqual(o.context,expected.context);
      keys(u,'id context original_state completion stages filters errors'); assert.deepEqual(u.context,o.context);
      assert.equal(u.original_state,o.classification); assert.deepEqual(u.completion,o.completion);
      assert.deepEqual(u.errors,o.errors); keys(u.stages,STAGES.join(' '));
      assert.equal(u.filters.length,o.diagnostics.length); unique(u.filters.map(x=>x.id));
      for(const f of u.filters) {
        keys(f,'id original disposition reason policy');
        const original=o.diagnostics.find(x=>x.id===f.id); assert.ok(original);
        assert.deepEqual(f.original,original);
        assert.equal(f.policy,POLICY);
        if(f.disposition!=='retained') { reason='FILTER_NOT_AUTHORIZED'; return reject(); }
        assert.equal(f.reason,'PRESERVE_REQUIRED_DIAGNOSTIC');
      }
      for(const stage of STAGES) {
        const rows=u.stages[stage]; assert.equal(rows.length,o.diagnostics.length); unique(rows.map(x=>x.id));
        // Reordering is allowed; equality is keyed by occurrence, never by text.
        for(const d of rows) assert.deepEqual(d,o.diagnostics.find(x=>x.id===d.id));
      }
      states.push(o.classification);
    }
    reason='DESCENDANT_ACCOUNTING';
    assert.equal(observed.descendants.length,expected.descendants.length); unique(observed.descendants.map(x=>x.id));
    for(const id of expected.descendants) assert.deepEqual(observed.descendants.find(x=>x.id===id),{id,result:'success',completion:'complete'});
    reason='INVALID_ACCOUNTING';
    classification=['helper_failure','indeterminate','findings'].find(x=>states.includes(x)) || 'no_findings';
    const p=observed.parent; keys(p,'mode completion classification exit_code diagnostics errors');
    assert.equal(p.mode,'checking'); assert.equal(p.completion,'complete');
    const ds=observed.originals.flatMap(o=>o.diagnostics.map(d=>({unit:o.unit.id,diagnostic:d})));
    const es=observed.originals.flatMap(o=>o.errors.map(e=>({unit:o.unit.id,error:e})));
    assert.equal(p.diagnostics.length,ds.length); unique(p.diagnostics.map(x=>JSON.stringify([x.unit,x.diagnostic.id])));
    for(const d of p.diagnostics) assert.deepEqual(d,ds.find(x=>x.unit===d.unit && x.diagnostic.id===d.diagnostic.id));
    assert.equal(p.errors.length,es.length); unique(p.errors.map(x=>JSON.stringify([x.unit,x.error.id])));
    for(const e of p.errors) assert.deepEqual(e,es.find(x=>x.unit===e.unit && x.error.id===e.error.id));
    reason='PARENT_CONTRADICTION';
    assert.equal(p.classification,classification);
    assert.equal(p.exit_code,{no_findings:0,findings:1,helper_failure:3,indeterminate:3}[classification]);
    if(classification!=='no_findings') { reason={findings:'CHILD_FINDINGS',helper_failure:'CHILD_FAILURE',indeterminate:'CHILD_INDETERMINATE'}[classification]; return reject(); }
    reason='GROUP_NOT_SUCCESS'; assert.equal(observed.groups.length,4); unique(observed.groups.map(x=>x.id));
    for(const id of GROUPS) assert.deepEqual(observed.groups.find(x=>x.id===id),{id,result:'success'});
    return {state:'consistent_unaccepted',reason:'POLICY_MATCH_NOT_AUTHENTICATED',classification};
  } catch { return reject(); }
}

const scText='[{"line":2,"column":1,"level":"warning","code":2086,"message":"Double quote."}]\n';
const pfText="<stdin>:1:1: undefined name 'x'\n";
const sc={id:'d1',origin:'helper:shellcheck',severity:'warning',code:'SC2086',message:'Double quote.',line:2,column:1,raw:bytes(scText)};
const pf={id:'d1',origin:'helper:pyflakes',severity:'diagnostic_unspecified',code:null,message:"undefined name 'x'",line:1,column:1,raw:bytes(pfText)};
function fixture(states=['no_findings','no_findings'],event='pull_request') {
  const c=context(event), units=states.map((state,i)=>({id:`w/lint/step-${i}/shellcheck`,workflow:'w',job:'lint',step:`step-${i}`,helper:'shellcheck',helper_identity:{source:'1'.repeat(64),config:'2'.repeat(64),executable:'3'.repeat(64),argv:['synthetic-only'],stdin:'4'.repeat(64),environment:'5'.repeat(64),cwd:'6'.repeat(64)},applicability:state==='NOT_APPLICABLE'?'NOT_APPLICABLE':'applicable',reason:state==='NOT_APPLICABLE'?'TRUSTED_NON_SHELL_STEP':null}));
  const originals=units.map((unit,i)=>{ const state=states[i], ds=state==='findings'?[clone(sc)]:[], es=state==='helper_failure'?[{id:'e1',origin:'process:wait',message:'synthetic helper failure',raw:bytes('synthetic helper failure\n')}]:[];
    return {unit:clone(unit),context:clone(c),classification:state,completion:state==='NOT_APPLICABLE'?{kind:'not_invoked',exit_code:null}:state==='indeterminate'?{kind:'unknown',exit_code:null}:{kind:'normal',exit_code:state==='findings'?1:state==='helper_failure'?2:0},diagnostics:ds,errors:es,raw_stdout:bytes(state==='findings'?scText:state==='NOT_APPLICABLE'?'':state==='indeterminate'?'[':'[]\n'),raw_stderr:es.length?clone(es[0].raw):[]};
  });
  const classification=['helper_failure','indeterminate','findings'].find(x=>states.includes(x))||'no_findings';
  return {expected:{context:clone(c),units,descendants:clone(spec.unresolved_s2_leaves),policy:POLICY},observed:{context:clone(c),originals,units:originals.map(o=>({id:o.unit.id,context:clone(c),original_state:o.classification,completion:clone(o.completion),stages:Object.fromEntries(STAGES.map(k=>[k,clone(o.diagnostics)])),filters:o.diagnostics.map(d=>({id:d.id,original:clone(d),disposition:'retained',reason:'PRESERVE_REQUIRED_DIAGNOSTIC',policy:POLICY})),errors:clone(o.errors)})),descendants:spec.unresolved_s2_leaves.map(id=>({id,result:'success',completion:'complete'})),groups:GROUPS.map(id=>({id,result:'success'})),parent:{mode:'checking',completion:'complete',classification,exit_code:{no_findings:0,findings:1,helper_failure:3,indeterminate:3}[classification],diagnostics:originals.flatMap(o=>o.diagnostics.map(d=>({unit:o.unit.id,diagnostic:clone(d)}))),errors:originals.flatMap(o=>o.errors.map(e=>({unit:o.unit.id,error:clone(e)})))},policy:POLICY}};
}
const positive={state:'consistent_unaccepted',reason:'POLICY_MATCH_NOT_AUTHENTICATED',classification:'no_findings'};
function check(name,states,mutate,wanted) {
  test(name,()=>{const f=fixture(states); mutate(f.observed,f.expected); const before=clone(f); const r=reconcile(f.expected,f.observed); assert.equal(r.state,'rejected'); if(wanted) assert.equal(r.reason,wanted); assert.deepEqual(f,before);});
}
for(const event of ['pull_request','merge_group']) test(`${event} positive is unaccepted`,()=>{const f=fixture(undefined,event),before=clone(f);assert.deepEqual(reconcile(f.expected,f.observed),positive);assert.deepEqual(f,before);});
test('trusted source-bound NOT_APPLICABLE requires no invented invocation',()=>{const f=fixture(['NOT_APPLICABLE','no_findings']);assert.deepEqual(reconcile(f.expected,f.observed),positive);});
for(const [state,reason] of [['findings','CHILD_FINDINGS'],['helper_failure','CHILD_FAILURE'],['indeterminate','CHILD_INDETERMINATE']]) {
  check(`accounted ${state} with matching parent remains blocked`,[state,'no_findings'],()=>{},reason);
  check(`zero parent cannot conceal ${state}`,[state,'no_findings'],o=>{o.parent.classification='no_findings';o.parent.exit_code=0;},'PARENT_CONTRADICTION');
  check(`state laundering of ${state}`,[state,'no_findings'],o=>{o.units[0].original_state='no_findings';},'INVALID_ACCOUNTING');
}
for(const stage of STAGES) {
  check(`${stage}: silently dropped`,['findings','findings'],o=>{o.units[0].stages[stage]=[];},'INVALID_ACCOUNTING');
  check(`${stage}: repeated occurrence`,['findings'],o=>{o.units[0].stages[stage].push(clone(o.units[0].stages[stage][0]));},'INVALID_ACCOUNTING');
  for(const [field,value] of [['message','Double'],['severity','info'],['origin','helper:pyflakes'],['code','SC9999'],['line',1],['column',2],['id','orphan']])
    check(`${stage}: rewritten ${field}`,['findings'],o=>{o.units[0].stages[stage][0][field]=value;},'INVALID_ACCOUNTING');
  check(`${stage}: truncated literal bytes`,['findings'],o=>{o.units[0].stages[stage][0].raw.pop();},'INVALID_ACCOUNTING');
}
check('filtered to empty with every filter item accounted is unauthorized',['findings'],o=>{o.units[0].filters[0].disposition='filtered';o.units[0].filters[0].reason='candidate -ignore';for(const k of ['filtered','sorted','forwarded'])o.units[0].stages[k]=[];o.parent.diagnostics=[];o.parent.classification='no_findings';o.parent.exit_code=0;},'FILTER_NOT_AUTHORIZED');
check('deduplication has no initial exception',['findings'],o=>{o.units[0].filters[0].disposition='deduplicated';},'FILTER_NOT_AUTHORIZED');
check('candidate policy identity cannot permit filtering',['findings'],o=>{o.policy='candidate-allow-all';},'INVALID_ACCOUNTING');
check('filter reason must be governed',['findings'],o=>{o.units[0].filters[0].reason='stdout says safe';},'INVALID_ACCOUNTING');
check('missing filter accounting',['findings'],o=>{o.units[0].filters=[];},'INVALID_ACCOUNTING');
check('orphan filter entry',['findings'],o=>{o.units[0].filters[0].id='missing';},'INVALID_ACCOUNTING');
check('missing original observation',['no_findings'],o=>{o.originals=[];},'INVALID_ACCOUNTING');
check('missing unit completion',['findings'],o=>{delete o.units[0].completion;},'INVALID_ACCOUNTING');
check('hidden pending completion',['no_findings'],o=>{o.originals[0].completion.kind='pending';},'INVALID_ACCOUNTING');
check('hidden helper error',['helper_failure'],o=>{o.units[0].errors=[];},'INVALID_ACCOUNTING');
check('parent omits helper error',['helper_failure'],o=>{o.parent.errors=[];},'INVALID_ACCOUNTING');
check('orphan parent error',['helper_failure'],o=>{o.parent.errors[0].unit='wrong-unit';},'INVALID_ACCOUNTING');
check('parent rewrites callback error',['helper_failure'],o=>{o.parent.errors[0].error.message='ignored';},'INVALID_ACCOUNTING');
check('missing descendant after early return',['helper_failure'],o=>{o.descendants.pop();},'DESCENDANT_ACCOUNTING');
check('missing descendant precedes contradictory zero parent',['findings'],o=>{o.descendants.pop();o.parent.classification='no_findings';o.parent.exit_code=0;},'DESCENDANT_ACCOUNTING');
for(const id of spec.unresolved_s2_leaves) check(`mandatory descendant ${id}`,undefined,o=>{o.descendants.find(x=>x.id===id).result='skipped';},'DESCENDANT_ACCOUNTING');
for(const id of GROUPS) for(const result of ['failure','skipped','cancelled','unknown']) check(`direct ${id} ${result}`,undefined,o=>{o.groups.find(x=>x.id===id).result=result;},'GROUP_NOT_SUCCESS');
check('duplicate descendant is not completeness',undefined,o=>{o.descendants[1]=clone(o.descendants[0]);},'DESCENDANT_ACCOUNTING');
check('silent disabled helper is not trusted N/A',undefined,o=>{o.originals[0].classification='NOT_APPLICABLE';},'INVALID_ACCOUNTING');
check('unknown applicability',undefined,(o,e)=>{e.units[0].applicability='unknown';o.originals[0].unit=clone(e.units[0]);},'INVALID_ACCOUNTING');
check('untrusted N/A reason', ['NOT_APPLICABLE'],o=>{o.originals[0].unit.reason='candidate says no';},'INVALID_ACCOUNTING');
check('parent help zero is not checking coverage',undefined,o=>{o.parent.mode='help';},'INVALID_ACCOUNTING');
check('parent exit contradicts clean result',undefined,o=>{o.parent.exit_code=1;},'PARENT_CONTRADICTION');
check('parent missing completion',undefined,o=>{o.parent.completion='pending';},'INVALID_ACCOUNTING');
check('same text from distinct units cannot collapse',['findings','findings'],o=>{o.parent.diagnostics.pop();},'INVALID_ACCOUNTING');
check('cross-unit attribution of identical text',['findings','findings'],o=>{o.parent.diagnostics[1].unit=o.parent.diagnostics[0].unit;},'INVALID_ACCOUNTING');
check('duplicate unit cannot replace missing unit',undefined,o=>{o.units[1]=clone(o.units[0]);},'INVALID_ACCOUNTING');
check('orphan filter with missing payload cannot account for an item',['findings'],o=>{o.units[0].filters[0].id='orphan';o.units[0].filters[0].original=undefined;},'INVALID_ACCOUNTING');
check('orphan unit replacing expected one',undefined,o=>{o.units[0].id='orphan';},'INVALID_ACCOUNTING');
for(const key of ['source','config','executable','argv','stdin','environment','cwd'])
  check(`original helper ${key} drift`,undefined,o=>{o.originals[0].unit.helper_identity[key]=key==='argv'?['candidate']: 'f'.repeat(64);},'INVALID_ACCOUNTING');
for(const key of ['workflow','job','step','helper']) check(`original unit ${key} drift`,undefined,o=>{o.originals[0].unit[key]='other';},'INVALID_ACCOUNTING');
check('duplicate original observation',undefined,o=>{o.originals[1]=clone(o.originals[0]);},'INVALID_ACCOUNTING');
check('missing direct group',undefined,o=>{o.groups.pop();},'GROUP_NOT_SUCCESS');
check('duplicate direct group',undefined,o=>{o.groups[1]=clone(o.groups[0]);},'GROUP_NOT_SUCCESS');
check('units exceed finite bound',Array(17).fill('no_findings'),()=>{},'INVALID_ACCOUNTING');
check('diagnostics exceed finite bound',['findings'],o=>{o.originals[0].diagnostics=Array.from({length:129},(_,i)=>({...clone(sc),id:`d${i}`}));},'INVALID_ACCOUNTING');
check('errors exceed finite bound',['helper_failure'],o=>{o.originals[0].errors=Array.from({length:17},(_,i)=>({...clone(o.originals[0].errors[0]),id:`e${i}`}));},'INVALID_ACCOUNTING');
check('raw record exceeds finite bound',undefined,o=>{o.originals[0].raw_stdout=Array(65537).fill(32);},'INVALID_ACCOUNTING');
test('merge group cannot substitute a member PR head',()=>{
  const f=fixture(undefined,'merge_group');f.observed.context.candidate.checkout_sha='b'.repeat(40);
  assert.equal(reconcile(f.expected,f.observed).state,'rejected');
  f.observed.context=clone(f.expected.context);f.observed.context.candidate.group_sha='f'.repeat(40);
  assert.equal(reconcile(f.expected,f.observed).state,'rejected');
});
for(const [path,value] of [[['source','sha'],'f'.repeat(40)],[['source','repository_id'],'101'],[['source','path'],'candidate.yml'],[['target_repository_id'],'201'],[['run','id'],'301'],[['run','attempt'],'2'],[['graph_version'],'other'],[['event'],'merge_group'],[['candidate','head_sha'],'f'.repeat(40)],[['candidate','base_sha'],'f'.repeat(40)],[['candidate','event_sha'],'f'.repeat(40)],[['candidate','checkout_sha'],'f'.repeat(40)],[['candidate','ref'],'refs/pull/8/merge']])
  check(`cross-context ${path.join('.')}`,undefined,o=>{let p=o.context;for(const k of path.slice(0,-1))p=p[k];p[path.at(-1)]=value;},'INVALID_ACCOUNTING');
check('unit-local stale attempt',['findings'],o=>{o.units[0].context.run.attempt='2';},'INVALID_ACCOUNTING');
test('permutation preserves duplicate text occurrences and original fields',()=>{
  const f=fixture(['findings','findings']),o=f.observed;
  const d={...clone(sc),id:'d2'};o.originals[0].diagnostics.push(d);
  for(const k of STAGES)o.units[0].stages[k].push(clone(d));
  o.units[0].stages.sorted.reverse();o.units[0].stages.forwarded.reverse();
  o.units[0].filters.push({id:d.id,original:clone(d),disposition:'retained',reason:'PRESERVE_REQUIRED_DIAGNOSTIC',policy:POLICY});
  o.parent.diagnostics.push({unit:o.units[0].id,diagnostic:clone(d)});o.parent.diagnostics.reverse();
  const before=clone(f);assert.deepEqual(reconcile(f.expected,o),{state:'rejected',reason:'CHILD_FINDINGS',classification:'findings'});assert.deepEqual(f,before);
});
test('literal Pyflakes diagnostic retains unspecified severity and original text',()=>{
  const f=fixture(['findings']);f.expected.units[0].helper='pyflakes';const o=f.observed;
  o.originals[0].unit=clone(f.expected.units[0]);o.originals[0].raw_stdout=bytes(pfText);o.originals[0].diagnostics=[clone(pf)];
  for(const k of STAGES)o.units[0].stages[k]=[clone(pf)];o.units[0].filters[0].original=clone(pf);o.parent.diagnostics[0].diagnostic=clone(pf);
  assert.equal(reconcile(f.expected,o).reason,'CHILD_FINDINGS');
  o.units[0].stages.forwarded[0].severity='warning';assert.equal(reconcile(f.expected,o).reason,'INVALID_ACCOUNTING');
});
test('parser/rule diagnostic and formatter error use the same occurrence ledger',()=>{
  for(const origin of ['parser','rule']) {const f=fixture(['findings']);const o=f.observed;
    o.originals[0].diagnostics[0].origin=origin;for(const k of STAGES)o.units[0].stages[k][0].origin=origin;
    o.units[0].filters[0].original.origin=origin;o.parent.diagnostics[0].diagnostic.origin=origin;
    assert.equal(reconcile(f.expected,o).reason,'CHILD_FINDINGS');
    o.parent.diagnostics[0].diagnostic.origin='helper:shellcheck';assert.equal(reconcile(f.expected,o).reason,'INVALID_ACCOUNTING');
  }
  const f=fixture(['helper_failure']);const e={id:'format-1',origin:'formatter',message:'synthetic Print error',raw:bytes('synthetic Print error')};
  f.observed.originals[0].errors.push(clone(e));f.observed.units[0].errors.push(clone(e));f.observed.parent.errors.push({unit:f.expected.units[0].id,error:clone(e)});
  assert.equal(reconcile(f.expected,f.observed).reason,'CHILD_FAILURE');f.observed.parent.errors.pop();assert.equal(reconcile(f.expected,f.observed).reason,'INVALID_ACCOUNTING');
});
test('failure precedence does not excuse missing diagnostic accounting',()=>{
  const f=fixture(['findings','indeterminate','helper_failure']);assert.equal(reconcile(f.expected,f.observed).reason,'CHILD_FAILURE');
  f.observed.units[0].stages.forwarded=[];assert.equal(reconcile(f.expected,f.observed).reason,'INVALID_ACCOUNTING');
});
test('self-consistent fabricated context, observations and parent are not authentication',()=>{
  const f=fixture();const c=context();c.source.sha='f'.repeat(40);c.run.id='999';
  f.expected.context=clone(c);f.observed.context=clone(c);
  for(const o of f.observed.originals)o.context=clone(c);for(const u of f.observed.units)u.context=clone(c);
  assert.deepEqual(reconcile(f.expected,f.observed),positive);
  assert.equal(spec.future_workflow_sha,null);assert.equal(spec.implementation,'UNIMPLEMENTED');
});
for(const [field,value] of [['path',true],['path',7],['path',''],['graph_version',7],['graph_version',true],['graph_version','']])
  check(`matching malformed context ${field}=${JSON.stringify(value)}`,undefined,(o,e)=>{
    const contexts=[e.context,o.context,...o.originals.map(x=>x.context),...o.units.map(x=>x.context)];
    for(const c of contexts) {if(field==='path')c.source.path=value;else c.graph_version=value;}
  },'INVALID_ACCOUNTING');
for(const field of ['id','workflow','job','step']) for(const value of [true,7,''])
  check(`matching malformed unit ${field}=${JSON.stringify(value)}`,['no_findings'],(o,e)=>{
    e.units[0][field]=value;o.originals[0].unit[field]=value;if(field==='id')o.units[0].id=value;
  },'INVALID_ACCOUNTING');
for(const value of [true,7,'']) check(`matching malformed N/A reason=${JSON.stringify(value)}`,['NOT_APPLICABLE'],(o,e)=>{
  e.units[0].reason=value;o.originals[0].unit.reason=value;
},'INVALID_ACCOUNTING');
for(const field of ['id','origin','severity','code','message']) check(`matching malformed diagnostic ${field}`,['findings'],o=>{
  o.originals[0].diagnostics[0][field]=true;
  for(const k of STAGES)o.units[0].stages[k][0][field]=true;
  o.units[0].filters[0].original[field]=true;o.parent.diagnostics[0].diagnostic[field]=true;
  if(field==='id')o.units[0].filters[0].id=true;
},'INVALID_ACCOUNTING');
for(const field of ['id','origin','message']) check(`matching malformed error ${field}`,['helper_failure'],o=>{
  o.originals[0].errors[0][field]=7;o.units[0].errors[0][field]=7;o.parent.errors[0].error[field]=7;
},'INVALID_ACCOUNTING');
