import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const script=await readFile(new URL('../src/core.js',import.meta.url),'utf8');
const core=runInNewContext(script+'\ncore',{TextEncoder});
const max=core.UINT_MAX.toString(), token='0x'+'12'.repeat(20), owner='0x'+'ab'.repeat(20), spender='0x'+'91'.repeat(20);
const row=(raw, overrides={})=>({chainId:'1',token,owner,spender,raw,decimals:6,symbol:'DEMO',...overrides});
const snap=(rows=[],blocks={'1':'101'},label='review')=>({format:core.FORMAT,label,blocks,grants:rows});
const parse=data=>core.parse(JSON.stringify(data));
const both=(before,after)=>core.compare(parse(snap(before,{'1':'100'})),parse(snap(after,{'1':'101'})));
test('matching is case-insensitive for address bytes',()=>{
  const diff=both([row('111')],[row('120',{owner:owner.toUpperCase(),token:token.toUpperCase()})]);
  assert.equal(diff.rows.length,1);assert.equal(diff.rows[0].state,'raised');
});
test('chain IDs and spender identities are not merged',()=>{
  const diff=core.compare(parse(snap([row('1')],{'1':'101'})),parse(snap([row('0',{chainId:'10'}),row('3',{spender:'0x'+'00'.repeat(20)})],{'1':'102','10':'100999'})));
  assert.equal(diff.rows.length,3);assert.ok(diff.rows.every(r=>r.state.startsWith('only-')));
});
test('unknown is never an observed zero, in either direction',()=>{
  for (const raw of ['0','42',max]) {
    const before=both([row(raw)],[]).rows[0],after=both([],[row(raw)]).rows[0];
    assert.equal(before.state,'only-before');assert.equal(before.after,null);
    assert.equal(after.state,'only-after');assert.equal(after.before,null);
  }
});
for(const [b,a,state] of [['0','100','granted'],['100','0','cleared'],['0',max,'to-max'],[max,'0','cleared'],[max,'42','from-max'],['1',max,'to-max'],['100','70','lowered'],['7','70','raised'],[max,max,'same'],['0','0','same']]) {
  test(b.slice(0,5)+' → '+a.slice(0,5)+' classifies as '+state,()=>assert.equal(both([row(b)],[row(a)]).rows[0].state,state));
}
test('labels are not an identity key; conflicts prevent scaled display',()=>{
  const d=both([row('999',{decimals:2,symbol:'ONE'})],[row('1000',{decimals:6,symbol:'TWO'})]);const x=d.rows[0];
  assert.equal(x.state,'raised');assert.equal(x.label,'');assert.equal(x.conflictingDecimals,true);
  assert.equal(core.amount(x.before,x.conflictingDecimals).text,'999 raw');assert.equal(d.warnings.length,1);
});
test('unsigned string cap, no exponent, leading zero, fractional or approximate JS number',()=>{
  for(const raw of [1,-1,true,null,'01','00','-1','+1','1e3','1.5','0x10','12\n','12 ',String(core.UINT_MAX+1n),'9'.repeat(400)]) assert.throws(()=>parse(snap([row(raw)])),/decimal string/);
  assert.equal(parse(snap([row(max)])).grants.size,1);
});
test('duplicate case variants fail atomically',()=>assert.throws(()=>parse(snap([row('2'),row('5',{owner:owner.toUpperCase()})])),/duplicate/));
test('strict block metadata, EVM address form, decimals, raw bounds and size',()=>{
  assert.throws(()=>parse(snap([row('10',{chainId:'10'})])),/must have a block/);
  assert.throws(()=>parse(snap([row('10',{decimals:256})])),/decimals/);
  assert.throws(()=>parse(snap([row('10',{token:'0x'+'12'.repeat(20)+'\n'})])),/address/);
  assert.throws(()=>parse(snap([],{1:123})),/Block/);
  assert.throws(()=>parse(snap([],{'0':'1'})),/greater than zero/);
  assert.throws(()=>parse(snap([],{},'Empty')),/Provide block/);
  assert.throws(()=>core.parse('x'.repeat(core.LIMIT+1)),/1 MiB/);
  assert.throws(()=>parse(snap(Array(core.ROW_LIMIT+1).fill(row('1')))),/at most/);
});
test('reversed block order blocks report; equal height disagreement is a warning',()=>{
  const b=parse(snap([row('20')],{'1':'200'}));const a=parse(snap([row('40')],{'1':'100'}));const bad=core.compare(b,a);
  assert.equal(bad.reversed[0],'1');assert.equal(bad.rows.length,0);assert.throws(()=>core.report(b,a,bad),/reversed/);
  const equal=core.compare(b,parse(snap([row('40')],{'1':'200'})));assert.equal(equal.rows[0].sameBlockMismatch,true);assert.equal(equal.warnings.length,1);
  assert.equal(core.compare(b,parse(snap([],{1:'200'}))).warnings.length,0);
});
test('raw subtraction is never coerced to Number; seeded comparisons near precision boundaries',()=>{
  let n=1067n;let seen=0;
  for(let i=0;i<2200;i++){
    n=(n*48271n)%2147483647n;
    const start=i%2===0? (1n<<240n)+n : (1n<<53n)+n;
    const end=start+BigInt(i%3-1); const d=both([row(String(start))],[row(String(end))]);
    assert.equal(d.rows[0].before.raw,String(start));
    assert.equal(d.rows[0].after.raw,String(end));
    assert.equal(d.rows[0].state,i%3===0?'lowered':i%3===1?'same':'raised');seen++;
  }
  assert.equal(seen,2200);
});
test('exact formatting covers tiny, zero, 255 decimals, absent decimals and max',()=>{
  assert.equal(core.amount(row('100000001')).text,'100.000001');
  assert.equal(core.amount(row('1',{decimals:255})).text,'0.'+'0'.repeat(254)+'1');
  assert.equal(core.amount(row('123',{decimals:undefined})).text,'123 raw');
  assert.equal(core.amount(row('123',{decimals:0})).text,'123');
  assert.equal(core.amount(row('0')).text,'0');
  assert.equal(core.amount(row(max)).text,'Max uint256');
  assert.equal(core.amount(null).text,'Not observed');
});
test('export is deterministic, explicit and does not sweep up an input extra field',()=>{
  const b=parse(snap([row('111',{note:'should not be exported'})],{'1':'200'}));const a=parse(snap([],{1:'201'}));
  const exported=core.report(b,a,core.compare(b,a));const got=JSON.parse(JSON.stringify(exported));
  assert.equal(got.format,'grantglass-report-v1');assert.equal(got.rows[0].after,null);
  assert.equal(got.rows[0].before.raw,'111');assert.equal(got.rows[0].before.note,undefined);
  assert.equal(got.rows[0].owner,owner);
});
test('BOM and normalized label import; invisible controls rejected',()=>{
  assert.equal(core.parse('\uFEFF'+JSON.stringify(snap([],{1:'1'},'  review  '))).label,'review');
  assert.throws(()=>parse(snap([],{1:'1'},'abcd\u202Eef')),/label/);
});
