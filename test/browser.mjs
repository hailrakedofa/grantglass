import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(process.env.GRANTGLASS_DEPS ? join(resolve(process.env.GRANTGLASS_DEPS),'package.json') : import.meta.url);
const {chromium}=require('playwright');
const axe=require.resolve('axe-core/axe.min.js');
const path=resolve(process.env.GRANTGLASS_HTML ?? join(root,'Grantglass.html'));
const temp=await mkdtemp(join(tmpdir(),'grantglass-test-'));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||undefined,args:['--no-sandbox']});
const context=await browser.newContext({offline:true,viewport:{width:1340,height:1080},acceptDownloads:true,reducedMotion:'reduce'});
const page=await context.newPage();
const requests=[],errors=[];
let checks=0,layouts=0,scans=0,downloads=0;
function eq(a,b,m){assert.equal(a,b,m);checks++}
function ok(a,m){assert.ok(a,m);checks++}
const $=id=>page.locator('#'+id);
const button = name => page.getByRole('button',{name,exact:true});
context.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))requests.push(r.url());});
context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
page.on('pageerror',e=>errors.push(e.message));
async function audit(p,label) {
  if(!await p.evaluate(()=>!!window.axe))await p.addScriptTag({path:axe});
  const result=await p.evaluate(async()=>window.axe.run());
  eq(result.violations.map(x=>x.id+':'+x.nodes.map(n=>n.target.join(' ')).join(',')).join('; '),'',label);
  scans++;
}
async function download(p=page){
 const signal=p.waitForEvent('download');await p.getByRole('button',{name:/Export review/}).click();
 const d=await signal;eq(d.suggestedFilename(),'grantglass-review.json');
 const filename=join(temp,'review-'+(++downloads)+'.json');await d.saveAs(filename);
 return JSON.parse(await readFile(filename,'utf8'));
}
async function input(side,data) {
  await page.locator('#edit-'+side).click();await $('source').fill(typeof data==='string'?data:JSON.stringify(data));await $('editor-save').click();
}
const rawMax=((1n<<256n)-1n).toString();
const addr=hex=>'0x'+hex.repeat(40).slice(0,40);
const row=(raw,over={})=>({chainId:'1',token:addr('a'),owner:addr('b'),spender:addr('c'),raw,symbol:'ALPHA',decimals:6,...over});
const capture=(label,rows=[],blocks={1:'303'})=>({format:'grantglass-snapshot-v1',label,blocks,grants:rows});
try {
 await page.goto(pathToFileURL(path).href);
 await $('total').getByText('8').waitFor();
 eq(await $('before-label').textContent(),'Monday snapshot');eq(await $('after-label').textContent(),'Friday snapshot');
 eq(await page.locator('#result-list button').count(),8);
 for(const [id,n] of Object.entries({'count-changed':5,'count-single':2,'count-same':1}))eq(await $(id).textContent(),String(n));
 ok(await $('inspect').getByText('Max uint256',{exact:true}).isVisible());
 await $('inspect').getByText('Raw values and verification notes').click();ok(await $('inspect').getByText('After: '+rawMax,{exact:true}).isVisible());
 await $('inspect').getByText('Raw values and verification notes').click();
 if (process.env.GRANTGLASS_PREVIEW==='1') {
    await mkdir(join(root,'assets'),{recursive:true});
    await page.screenshot({path:join(root,'assets','preview.jpg'),type:'jpeg',quality:80,fullPage:true});
 }
 await audit(page,'Desktop sample');
 const demo=await download();
 eq(demo.format,'grantglass-report-v1');eq(demo.rows.length,8);
 eq(demo.rows.find(r=>r.state==='to-max').after.raw,rawMax);
 eq(demo.rows.find(r=>r.state==='cleared').after.raw,'0');
 eq(demo.rows.find(r=>r.state==='only-before').after,null);
 eq(demo.rows.find(r=>r.state==='only-after').before,null);
 eq(demo.rows.find(r=>r.state==='same').chainId,'10');
 await button('One side').click();eq(await page.locator('#result-list button').count(),2);
 ok(await $('inspect').getByText('Not observed',{exact:true}).isVisible());ok(await $('inspect').getByText(/not evidence/).isVisible());
 await page.locator('#result-list button').last().click();
 ok(await $('inspect').getByText('Not observed',{exact:true}).isVisible());ok(await $('inspect').getByText(/not evidence of a new grant/).isVisible());
 const filtered=await download();eq(filtered.rows.length,8,'export always includes all rows');
 await button('Unchanged').click();eq(await page.locator('#result-list button').count(),1);
 await button('All').click();await $('search').fill('op mainnet');eq(await page.locator('#result-list button').count(),1);
 await $('search').fill('no results');eq(await page.locator('#result-list button').count(),0);ok(await $('inspect').getByText('Nothing to inspect').isVisible());
 await $('search').fill('');
 await $('swap').click();ok(await $('warning').getByText(/Before is newer/).isVisible());ok(await $('export').isDisabled());
 await audit(page,'Reversed captures');
 await $('swap').click();eq(await page.locator('#result-list button').count(),8);
 await $('help').click();ok(await $('guide').isVisible());await audit(page,'Help dialog');
 await page.keyboard.press('Escape');ok(!(await $('guide').isVisible()));eq(await page.evaluate(()=>document.activeElement.id),'help');
 await $('edit-before').click();eq(await page.evaluate(()=>document.activeElement.id),'source');
 await $('source').fill('garbage');await $('editor-save').click();ok(await $('edit-error').getByText(/not valid JSON/).isVisible());
 await audit(page,'Invalid snapshot editor');eq(await $('before-label').textContent(),'Monday snapshot');
 await page.keyboard.press('Escape');eq(await page.evaluate(()=>document.activeElement.id),'edit-before');
 await $('edit-before').click();ok((await $('source').inputValue()).includes('Monday snapshot'));
 await $('template').click();ok((await $('source').inputValue()).includes('Before capture'));
 await $('editor-cancel').click();eq(await $('before-label').textContent(),'Monday snapshot');
 await $('reset').click();ok(await $('export').isDisabled());ok(await $('inspect').getByText('Add a snapshot').isVisible());
 await audit(page,'Empty workspace');
 const before=capture('Current review',[row('33'),row('1',{chainId:'10'})],{'1':'303','10':'400'});
 const after=capture('Later review',[row('44',{symbol:'BETA',decimals:18}),row('0',{chainId:'10'})],{'1':'303','10':'401'});
 await $('edit-before').click();await $('file').setInputFiles({name:'too-large.json',mimeType:'application/json',buffer:Buffer.alloc(1024*1024+1,97)});
 await $('edit-error').getByText(/1 MiB/).waitFor();checks++;
 await $('file').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from([0xc5])});
 await $('edit-error').getByText(/UTF-8/).waitFor();checks++;
 await $('file').setInputFiles({name:'before.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(before))});
 await page.waitForFunction(()=>document.getElementById('source').value.includes('Current review'));checks++;
 await $('editor-save').click();eq(await $('before-label').textContent(),'Current review');ok(await $('export').isDisabled());
 await input('after',after);
 eq(await page.locator('#result-list button').count(),2);
 for(const [id,n] of Object.entries({'count-changed':2,'count-single':0,'count-same':0}))eq(await $(id).textContent(),String(n));
 ok(await $('warning').getByText(/same block height.*metadata differs/).isVisible());
 const exported=await download();eq(exported.rows.length,2);
 eq(exported.rows.find(r=>r.chainId==='1').after.raw,'44');
 eq(exported.rows.find(r=>r.chainId==='1').sameBlockMismatch,true);
 eq(exported.rows.find(r=>r.chainId==='1').conflictingDecimals,true);
 eq(exported.rows.find(r=>r.chainId==='10').state,'cleared');
 await page.locator('#result-list button').filter({hasText:'Raised'}).click();
 ok(await $('inspect').getByText('44 raw',{exact:true}).isVisible());
 await $('search').fill(addr('C').toUpperCase());eq(await page.locator('#result-list button').count(),2);
 await $('search').fill('');await $('edit-after').click();await $('editor-remove').click();ok(await $('export').isDisabled());
 // Force two pages of row rendering, plus text-only preview of HTML-like labels.
 const many=Array.from({length:64},(_,i)=>row('501',{spender:'0x'+i.toString(16).padStart(40,'0')}));
 await input('before',capture('<img src=x onerror=alert(1)>',[]));
 await input('after',capture('Larger capture',many,{1:'304'}));
 eq(await $('before-label').textContent(),'<img src=x onerror=alert(1)>');eq(await $('before-label').locator('img').count(),0);
 eq(await page.locator('#result-list button').count(),28);
 await $('more').click();eq(await page.locator('#result-list button').count(),56);
 await $('more').click();eq(await page.locator('#result-list button').count(),64);ok(await $('more').isHidden());
 eq((await download()).rows.length,64);
 await $('sample').click();eq(await $('total').textContent(),'8');
 for(const width of [320,326,344,360,375,390,414,435,436,480,568,640,720,759,760,761,768,810,960,1024,1280,1430,1680]){
  await page.setViewportSize({width,height:925});
  const xy=await page.evaluate(()=>({body:document.documentElement.scrollWidth,width:innerWidth,inspector:document.querySelector('#inspect').getBoundingClientRect().width, list:document.querySelector('#result-list').getBoundingClientRect().width}));
  ok(xy.body<=xy.width,'No horizontal scroll at '+width);ok(xy.inspector>=210 && xy.list>=208,'Usable panes at '+width);layouts++;
  if([320,436,760,761,1024].includes(width))await audit(page,'Responsive '+width);
 }
 const touchContext=await browser.newContext({offline:true,hasTouch:true,isMobile:true,viewport:{width:375,height:810},acceptDownloads:true,reducedMotion:'reduce'});
 const phone=await touchContext.newPage();
 touchContext.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))requests.push(r.url());});phone.on('pageerror',e=>errors.push(e.message));
 await phone.goto(pathToFileURL(path).href);
 await phone.getByRole('button',{name:'Changed',exact:true}).tap();
 eq(await phone.locator('#result-list button').count(),5);
 await phone.locator('#result-list button').filter({hasText:'Cleared'}).tap();
 ok(await phone.locator('#inspect').getByText('0',{exact:true}).isVisible());
 await audit(phone,'Emulated touch');
 eq((await download(phone)).rows.find(x=>x.state==='cleared').after.raw,'0');
 await touchContext.close();
 eq(requests.length,0,'No external requests');eq(errors.length,0,'No script errors');
 console.log(JSON.stringify({checks,layouts,scans,downloads,requests:requests.length,errors:errors.length,path}));
} finally { await browser.close();await rm(temp,{recursive:true,force:true}); }
