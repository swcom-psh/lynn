import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { normalizeSnapshot, diffSnapshots, buildHistory, embedHistory } from './listing_history.mjs';
const cx = [{ code:'S', types:{A:116.8992} }];
function snapshot(ids){return [{code:'S',raw:ids.map(([id,price=50000,premium=2000])=>({mm_uid:id,BDONG_NM:'501',CORES_FLR_CNT_NM:'20',SPLY_SPC:116.90,prcl_price:47000,premium_price:premium,DEAL_AMT:price,BRKG_TELNO:'PRIVATE',FETR_DESC:'PRIVATE'}))}];}
test('new, missing, price and returning ads use IDs rather than row order or price',()=>{
 const history=buildHistory([{at:'2026-01-01',data:snapshot([['a'],['b']])},{at:'2026-01-02',data:snapshot([['a',49000,1000],['c']])},{at:'2026-01-03',data:snapshot([['b'],['c']])}],cx);
 assert.deepEqual(history.runs[1].changes.map(c=>c.kind).sort(),['added','missing','price']);
 assert.deepEqual(history.runs[0].changes.map(c=>c.kind).sort(),['missing','returned']);
 assert.equal(history.runs[2].changes.length,0);
 assert.ok(!JSON.stringify(history).includes('PRIVATE'));
});
test('one grouped offer can retain one broker while another disappears',()=>{
 const old=normalizeSnapshot(snapshot([['a'],['b']])),now=normalizeSnapshot(snapshot([['b']]));
 assert.deepEqual(diffSnapshots(old,now).map(c=>c.kind),['missing']);
 const h=buildHistory([{at:'1',data:snapshot([['a'],['b']])},{at:'2',data:snapshot([['b']])}],cx);
 assert.deepEqual(Object.values(h.groups),[['S:b']]);
});
test('same-day runs remain distinct and embedding cannot end the script tag',()=>{
 const h=buildHistory([{at:'2026-01-01T01:00:00Z',data:snapshot([['a']])},{at:'2026-01-01T02:00:00Z',data:snapshot([['b']])}],cx);
 assert.equal(h.runs.length,2);
 const html=embedHistory('      var LISTINGS = [\n];',{...h,test:'</script>'});
 assert.ok(!html.includes('</script>'));
 assert.equal((embedHistory(html,h).match(/HISTORY-BEGIN/g)||[]).length,1);
});
test('malformed advertisement identity is rejected',()=>{
 assert.throws(()=>normalizeSnapshot(snapshot([[null]])),/identifier/);
});
test('updater writes timestamped history; dry-run and partial empty fetch leave HTML intact',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lynn-update-test-'));
 fs.mkdirSync(path.join(dir,'tools'));
 for(const name of ['update_listings.mjs','listing_history.mjs'])fs.copyFileSync(new URL('./'+name,import.meta.url),path.join(dir,'tools',name));
 fs.writeFileSync(path.join(dir,'index.html'),'<b id="uniqN">2</b>\n      var LISTINGS = [\n        [501,"20","A",47000,2000,50000,1,""]\n      ];');
 const mock=path.join(dir,'fetch.mjs');
 fs.writeFileSync(mock,`globalThis.fetch=async (_,o)=>{const code=o.body.get('asil_bldcode'),s=code==='1500076070';return {ok:true,json:async()=>({next_page:false,list_result:process.env.TEST_EMPTY && s?[]:[{mm_uid:code+'-ad',BDONG_NM:s?'501':'401',CORES_FLR_CNT_NM:'20',SPLY_SPC:s?116.90:116.30,prcl_price:47000,premium_price:Number(process.env.TEST_PREMIUM||2000),DEAL_AMT:50000,BRKG_TELNO:'CONTACT_MUST_NOT_LEAK'}]})};};`);
 const run=(args=[],extra={})=>spawnSync(process.execPath,['--import',pathToFileURL(mock).href,path.join(dir,'tools/update_listings.mjs'),...args],{encoding:'utf8',env:{...process.env,...extra}});
 let r=run();assert.equal(r.status,0,r.stderr);let before=fs.readFileSync(path.join(dir,'index.html'),'utf8');
 assert.ok(!before.includes('CONTACT_MUST_NOT_LEAK'));
 r=run(['--dry'],{TEST_PREMIUM:'1000'});assert.equal(r.status,0,r.stderr);assert.equal(fs.readFileSync(path.join(dir,'index.html'),'utf8'),before);
 r=run([],{TEST_PREMIUM:'1000'});assert.equal(r.status,0,r.stderr);
 assert.equal(fs.readdirSync(path.join(dir,'tools/snapshots')).length,2);
 before=fs.readFileSync(path.join(dir,'index.html'),'utf8');assert.ok(before.includes('"kind":"price"'));
 r=run([],{TEST_EMPTY:'1'});assert.notEqual(r.status,0);assert.equal(fs.readFileSync(path.join(dir,'index.html'),'utf8'),before);
});
