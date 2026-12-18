'use strict';
const $ = id => document.getElementById(id);
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const short = v => v.slice(0,6)+'…'+v.slice(-4);
const chainLabels = {'1':'Ethereum','10':'OP Mainnet','137':'Polygon PoS','8453':'Base','42161':'Arbitrum One','11155111':'Sepolia'};
const chainName = v => Object.hasOwn(chainLabels,v) ? chainLabels[v]+' · '+v : 'Chain '+v;
const captures = {before:null, after:null};
const explanations = {
  'to-max':'Both captures contain this permission. The later value is exactly 2²⁵⁶ − 1.',
  'from-max':'The later observation is finite; the earlier value was max uint256.',
  granted:'The earlier allowance was explicitly zero. The later observation is positive.',
  cleared:'The earlier allowance was positive. The later capture explicitly reports zero.',
  raised:'Both captures contain this permission. The raw allowance increased.',
  lowered:'Both captures contain this permission. The raw allowance decreased.',
  'only-before':'The later capture has no matching row. This is not evidence that the allowance is zero.',
  'only-after':'The earlier capture has no matching row. This is not evidence of a new grant.',
  same:'The raw allowance is identical in both captures.'
};
const MAX_VISIBLE = 28;
let comparison = {rows:[],warnings:[],reversed:[]}, active = null, filter = 'all', limit = MAX_VISIBLE;
let editorSide, fileEpoch = 0, sampleLoaded = false;
const read = (text) => ({text, parsed:core.parse(text)});
const json = data => JSON.stringify(data,null,2);
const svg = (tag, attrs, parent) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
  if (parent) parent.append(node);
  return node;
};
function buildPlot(row) {
  const plot = el('div','plot');
  const art = svg('svg',{viewBox:'0 0 410 200',preserveAspectRatio:'xMidYMid meet','aria-hidden':'true'},plot);
  const b = core.amount(row.before,row.conflictingDecimals), a = core.amount(row.after,row.conflictingDecimals);
  const nodeY = s => ({missing:126,zero:114,finite:100,max:72}[s.className]);
  const c1 = 81, c2 = 329, y1=nodeY(b),y2=nodeY(a);
  for (const [x, y, s, isLeft] of [[c1,y1,b,true],[c2,y2,a,false]]) {
    svg('path',{d:isLeft ? 'M 20 '+y+' L '+(x-14)+' '+y : 'M '+(x+14)+' '+y+' L 390 '+y,class:'plot-axis dim'},art);
    if (s.className === 'max') svg('circle',{cx:x,cy:y,r:20,class:'plot-axis dim'},art);
  }
  svg('path',{d:'M '+c1+' '+y1+' C 160 '+y1+', 155 99, 205 99 S 257 '+y2+', '+c2+' '+y2,class:'plot-axis '+((!row.before || !row.after) ? 'dim' : '')},art);
  for(const [x,y,s] of [[c1,y1,b],[c2,y2,a]]) svg('circle',{cx:x,cy:y,r:10,class:'plot-node '+s.className},art);
  svg('rect',{x:199,y:93,width:12,height:12,rx:2,transform:'rotate(45 205 99)',class:'plot-node'},art);
  const top=el('div','diagram-col'), bottom=el('div','diagram-col plot-values');
  for(const [side,s,val,block] of [
    ['BEFORE',row.before,b,row.beforeBlock],['AFTER',row.after,a,row.afterBlock]
  ]) {
    const sideNode=el('div','plot-side',side);
    sideNode.append(el('span','',block ? 'Block '+block : 'Chain not in snapshot'));
    top.append(sideNode);
    const cell=el('div'), text=el('strong',val.className,val.text);
    text.title=val.text;
    cell.append(text);
    if (!s) cell.dataset.observed='false';
    bottom.append(cell);
  }
  plot.append(top,bottom);return plot;
}
function buildInspector(row) {
  const inspect=$('inspect');
  if (!row) {
    const box=el('div','inspector-empty'), state=comparison.reversed.length ? 'Swapped order' : !captures.before || !captures.after ? 'Add a snapshot' : 'Nothing to inspect';
    box.append(el('div','eyebrow','PERMISSION DIFF'), el('h2','',state),
      el('p','',comparison.reversed.length ? 'The before block is newer for at least one chain. Swap captures if the labels are reversed, or provide snapshots in consistent order.' : !captures.before || !captures.after ? 'Add a before and after snapshot, or load the fictional sample.' : 'Choose a different filter or import a snapshot containing permissions.'));
    inspect.replaceChildren(box);return;
  }
  const header=el('div','inspect-top'), summary=el('div');
  summary.append(el('div','eyebrow','SELECTED PERMISSION'),el('h2','',(row.label || 'Token '+short(row.token))+' allowance'),el('p','',chainName(row.chainId)));
  header.append(summary,el('span','badge '+row.state,core.STATES[row.state]));
  const addresses=el('dl','address-book');
  for(const [name,value] of [['Token contract',row.token],['Owner',row.owner],['Spender',row.spender]]) {
    const pair=el('div');pair.append(el('dt','',name),el('dd','',value));addresses.append(pair);
  }
  const details=el('details','detail-raw');details.append(el('summary','','Raw values and verification notes'),
    el('p','','Before: '+(row.before?.raw ?? 'not observed')),el('p','','After: '+(row.after?.raw ?? 'not observed')));
  if (row.sameBlockMismatch) details.append(el('p','','These values disagree at the same reported block height.'));
  if (row.conflictingDecimals) details.append(el('p','','Decimals disagree; both sides use raw units.'));
  if (row.conflictingSymbol) details.append(el('p','','Symbols disagree; identify the token by its address.'));
  if ([row.before,row.after].some(s=>s && BigInt(s.raw)===core.UINT_MAX))
    details.append(el('p','','Max uint256 is often treated as unlimited. Actual allowance behavior depends on the contract.'));
  inspect.replaceChildren(header,buildPlot(row),el('p','readout',explanations[row.state]),addresses,details);
}
function renderResults({keepScroll=false}={}) {
  const q=$('search').value.trim().toLowerCase();
  const visible=comparison.rows.filter(row => (filter==='all' || filter===core.category(row)) &&
    (!q || [row.chainId,chainName(row.chainId),row.label,row.token,row.owner,row.spender].some(x=>x.toLowerCase().includes(q))));
  if (!visible.slice(0,limit).some(x=>x.key===active)) active=visible[0]?.key ?? null;
  $('total').textContent=String(comparison.rows.length);
  $('row-status').textContent=visible.length+' matching permission '+(visible.length===1 ? 'row' : 'rows');
  const list=$('result-list'), last=list.scrollTop;
  const frag=document.createDocumentFragment();
  if (!visible.length) frag.append(el('p','empty-row',comparison.rows.length ? 'No rows match these filters.' : 'No comparable entries.'));
  for (const row of visible.slice(0,limit)) {
    const btn=el('button','result');btn.type='button';btn.dataset.key=row.key;btn.setAttribute('aria-pressed',row.key===active?'true':'false');
    const tag=el('span'); tagged(tag,row);
    btn.append(tag,el('span','badge '+row.state,core.STATES[row.state]));
    btn.addEventListener('click',()=>{
      active=row.key;
      for(const node of list.querySelectorAll('button'))node.setAttribute('aria-pressed',node.dataset.key===active?'true':'false');
      buildInspector(row);
      if(matchMedia('(max-width:760px)').matches && !matchMedia('(prefers-reduced-motion:reduce)').matches && document.activeElement!==btn) $('inspect').scrollIntoView({block:'nearest'});
    });
    frag.append(btn);
  }
  list.replaceChildren(frag);
  list.scrollTop=keepScroll?last:0;
  $('more').hidden=visible.length<=limit;
  $('list-foot').textContent=visible.length ? 'Showing '+Math.min(limit,visible.length)+' of '+visible.length : '';
  buildInspector(visible.find(row=>row.key===active));
}
function tagged(tag,row) {
  tag.append(el('strong','',(row.label || 'Token')+' · '+short(row.spender)),el('small','',chainName(row.chainId)));
}
function refresh() {
  for(const side of ['before','after']) {
    const parsed=captures[side]?.parsed;
    $(side+'-label').textContent=parsed?.label ?? 'Not loaded';
    $(side+'-meta').textContent=parsed ? parsed.grants.size+' rows · '+parsed.blocks.size+' '+(parsed.blocks.size===1?'chain':'chains') : 'Choose or paste a JSON file';
    $('edit-'+side).querySelector('.edit-label').textContent=parsed ? 'Edit' : 'Load';
    $("edit-"+side).setAttribute("aria-label",(parsed?"Edit ":"Load ")+side+" snapshot");
  }
  $('source-mode').textContent=sampleLoaded ? 'Fictional sample · safe to explore' : 'Local inputs · nothing is uploaded';
  comparison=captures.before && captures.after ? core.compare(captures.before.parsed,captures.after.parsed) : {rows:[],warnings:[],reversed:[]};
  $('export').disabled=!captures.before || !captures.after || !!comparison.reversed.length;
  $('reset').disabled=!captures.before && !captures.after;
  $('swap').disabled=!captures.before && !captures.after;
  const counts={changes:0,single:0,same:0};
  for(const row of comparison.rows)counts[core.category(row)]++;
  for(const [field,count] of Object.entries({'count-changed':counts.changes,'count-single':counts.single,'count-same':counts.same})) $(field).textContent=String(count);
  const warning=comparison.reversed.length ? 'Before is newer for '+comparison.reversed.map(chainName).join(', ')+'. Review the capture order.' : comparison.warnings.join(' ');
  $('warning').textContent=warning;$('warning').hidden=!warning;
  renderResults();
}
function cursorReset() {
  active=null;filter='all';limit=MAX_VISIBLE;$('search').value='';
  for(const b of document.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed',String(b.dataset.filter==='all'));
}
function loadSample() {
  captures.before=read(json(fixture('before')));captures.after=read(json(fixture('after')));
  sampleLoaded=true;cursorReset();refresh();
}
function closeEditor() { fileEpoch++;$('editor').close(); }
function openEditor(side) {
  editorSide=side;fileEpoch++;
  $('editor-title').textContent=side==='before'?'Before snapshot':'After snapshot';
  $('source').value=captures[side]?.text ?? ''; $('file').value='';
  $('editor-remove').hidden=!captures[side];$('edit-error').hidden=true;
  $('editor').showModal();$('source').focus();
}
function error(message){$('edit-error').textContent=message;$('edit-error').hidden=false;}
for(const side of ['before','after']) $('edit-'+side).addEventListener('click',()=>openEditor(side));
for(const id of ['editor-x','editor-cancel']) $(id).addEventListener('click',closeEditor);
$('editor').addEventListener('close',()=>{ fileEpoch++; $('edit-'+editorSide)?.focus(); });
$('editor-save').addEventListener('click',()=>{
  try { captures[editorSide]=read($('source').value); } catch(e) { error(e.message); return; }
  sampleLoaded=false;cursorReset();refresh();closeEditor();
});
$('editor-remove').addEventListener('click',()=>{captures[editorSide]=null;sampleLoaded=false;cursorReset();refresh();closeEditor();});
$('template').addEventListener('click',()=>{
  const preview=fixture(editorSide);
  preview.label=editorSide==='before'?'Before capture':'After capture';
  preview.grants=[preview.grants[0]];preview.blocks={'1':preview.blocks['1']};
  $('source').value=json(preview);$('source').focus();$('edit-error').hidden=true;fileEpoch++;
});
$('source').addEventListener('input',()=>{fileEpoch++;$('edit-error').hidden=true;});
$('file').addEventListener('change',async ()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;const epoch=++fileEpoch;
  try{
    if(file.size>core.LIMIT) throw Error('Snapshots are limited to 1 MiB.');
    const data=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if(epoch!==fileEpoch || !$('editor').open)return;
    $('source').value=data;$('source').focus();$('edit-error').hidden=true;
  }catch(e){if(epoch===fileEpoch && $('editor').open)error(e instanceof TypeError?'Choose a valid UTF-8 JSON file.':e.message);}
});
$('swap').addEventListener('click',()=>{ [captures.before,captures.after]=[captures.after,captures.before];cursorReset();refresh();});
$('sample').addEventListener('click',loadSample);
$('reset').addEventListener('click',()=>{ captures.before=captures.after=null;sampleLoaded=false;cursorReset();refresh();$('edit-before').focus(); });
$('help').addEventListener('click',()=>{$('guide').showModal();$('guide-x').focus();});
$('guide-x').addEventListener('click',()=> $('guide').close());
$('guide').addEventListener('close',()=> $('help').focus());
$('search').addEventListener('input',()=>{limit=MAX_VISIBLE;renderResults();});
for(const b of document.querySelectorAll('[data-filter]')) b.addEventListener('click',()=>{
  filter=b.dataset.filter;limit=MAX_VISIBLE;
  for(const other of document.querySelectorAll('[data-filter]')) other.setAttribute('aria-pressed',String(other===b));
  renderResults();
});
$('more').addEventListener('click',()=>{
  const prev=limit;limit+=MAX_VISIBLE;renderResults({keepScroll:true});$('result-list').children[prev]?.focus();
});
$('export').addEventListener('click',()=>{
  const payload=core.report(captures.before.parsed,captures.after.parsed,comparison);
  const url=URL.createObjectURL(new Blob([json(payload)+'\n'],{type:'application/json'}));
  const link=el('a');link.href=url;link.download='grantglass-review.json';
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
loadSample();
