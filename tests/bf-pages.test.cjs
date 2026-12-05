const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {parseSnapshot, combine, profile, reports, parseOnline, outcome, ratios, QueryError, lookupKey} = require('../.build/core/domain.js');
const {createClient} = require('../.build/core/client.js');
const {Session, restore, migrateLegacy} = require('../.build/core/session.js');
const {recent, metrics} = require('../.build/core/presentation.js');
const q = (name='A',game='bf1') => ({name,game,platform:'pc'});
const raw = (name='A',personaId='1',kills=10) => ({metadata:{name,personaId},stats:{kills,deaths:5,timePlayed:120,wins:1,losses:1},weapons:[],reports:[]});
const snap = (name='A',id='1',kills=10,game='bf1') => parseSnapshot(raw(name,id,kills),'2788',game,1000);
const bundle = (name='A',id='1',kills=10,game='bf1') => combine(q(name,game),[snap(name,id,kills,game)],[],1000);
const memory = () => ({value:null,get(){return this.value},set(v){this.value=structuredClone(v);return true;}});
const deferred = () => {let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
const response = (status,body={}) => ({status,ok:status===200,headers:{get:()=>null},json:async()=>body});

test('same-named headshots are interpreted according to source and scope',()=>{
 const gt=parseSnapshot({userName:'A',id:1,kills:10,headShots:2,headshots:'20%',accuracy:'33.3%',weapons:[{weaponName:'W',headshotKills:1,headshots:'10%',kills:10,timeEquipped:20}],vehicles:[]},'gametools','bf1',1);
 assert.equal(gt.stats.headshots,2);assert.equal(gt.stats.headshotRate,.2);assert.equal(gt.weapons[0].stats.headshots,1);
 assert.equal(snap().stats.headshots,undefined);assert.equal(ratios({kills:0,deaths:0}).kd,undefined);
 const zeros=ratios({kills:0,deaths:0,seconds:0,wins:0,losses:0,shots:0,kd:0,kpm:0,accuracy:0,headshotRate:0,winRate:0});assert.ok(Object.values(zeros).every(x=>x===undefined));
});
test('vehicle and gadget capabilities are kept separate, including per-round equipment',()=>{
 const s=parseSnapshot({...raw(),weapons:[{type:'VEHICLE',name:'Tank',kills:0,destroyed:2},{type:'GADGET',name:'Charge',kills:2}],reports:[{map:'M',mode:'C',stats:{wins:0,losses:0},weapons:[{type:'VEHICLE',name:'Boat',kills:1}]}]},'2788','bf1',1);
 assert.equal(s.vehicles.length,1);assert.equal(s.weapons[0].kind,'gadget');assert.equal(outcome(s.reports[0].stats),'结果未知');
 assert.equal(metrics(s.vehicles[0].stats,'equipment',true).some(x=>x.label==='命中率'),false);
});
test('identity mismatches and missing proof do not attach another players reports',()=>{
 const gt=parseSnapshot({userName:'A',id:9,kills:10},'gametools','bf1',1);
 const b=combine(q(),[gt,snap('B','2')],[],1);
 assert.equal(b.sources['2788'],undefined);assert.equal(b.issues[0].kind,'identity');assert.equal(profile(b).source,'gametools');
});
test('online ALL is preferred over regions without double-counting',()=>{
 const r=parseOnline({regions:{ALL:{region:'ALL',amounts:{soldierAmount:100,serverAmount:2}},EU:{region:'EU',amounts:{soldierAmount:100,serverAmount:2}}}},'bf1',1);
 assert.equal(r.soldiers,100);assert.equal(r.servers,2);
});
test('recent ratios use sums, not averages, and exclude unknown outcomes',()=>{
 const s=snap();s.reports=[{id:'1',map:'M',mode:'C',stats:{kills:20,deaths:10,seconds:600,wins:1,losses:0},equipment:[]},{id:'2',map:'M',mode:'C',stats:{kills:0,deaths:2,seconds:60,wins:0,losses:0},equipment:[]}];
 const r=recent(combine(q(),[s],[],1));assert.equal(r.unknown,1);assert.equal(r.metrics.find(x=>x.label==='合计 K/D').value,'1.67');assert.equal(r.metrics.find(x=>x.label==='明确赛果胜率').value,'100.00%');
});
test('HTTP error bodies do not have to be JSON; one provider can still succeed',async()=>{
 const calls=[];
 const c=createClient(async(url,options)=>{calls.push({url,options});if(url.includes('gametools'))return response(200,{userName:'A',id:1,kills:10});return {...response(404),json:()=>{throw Error('must not parse')}}});
 const r=await c.player(q(' A &雪 '));assert.equal(r.profileSource,'gametools');assert.equal(r.issues[0].kind,'notFound');assert.ok(calls.every(c=>c.url.includes('name=A%20%26%E9%9B%AA')));assert.ok(calls.every(c=>c.options.timeout===20));
});
test('429 respects Retry-After per source and avoids repeat calls during cooldown',async()=>{
 let calls=0;const c=createClient(async()=>{calls++;return {...response(429),headers:{get:()=> '120'}}},()=>1000);
 await assert.rejects(c.player(q()),e=>e.kind==='rateLimit');await assert.rejects(c.player(q()),e=>e.kind==='rateLimit');assert.equal(calls,2);
});
test('switching players hides the old cache and late responses cannot replace selection',async()=>{
 const a=deferred(),b=deferred(),calls=[];const c=new Session({player(query){calls.push(query.name);return query.name==='A'?a.promise:b.promise},online:async()=>({})},memory(),()=>1000);
 const qa=c.query(q('A')),qb=c.query(q('B'));assert.equal(c.view.data,undefined);assert.equal(c.view.selected.name,'B');
 a.resolve(bundle('A','1',100));await qa;assert.equal(c.view.data,undefined);b.resolve(bundle('B','2',200));await qb;
 assert.equal(profile(c.view.data).stats.kills,200);assert.deepEqual(calls,['A','B']);assert.equal(profile(c.forQuery(q('A')).data).stats.kills,100);
});
test('only latest queued selection executes; same request is deduplicated',async()=>{
 const pending=deferred(),calls=[];const c=new Session({player(query){calls.push(query.name);return query.name==='A'?pending.promise:Promise.resolve(bundle(query.name,'2'))},online:async()=>({})},memory(),()=>1000);
 const qa=c.query(q('A'));assert.equal(c.query(q('A')),qa);const qb=c.query(q('B')),qc=c.query(q('C'));await qb;pending.resolve(bundle());await qa;await qc;assert.deepEqual(calls,['A','C']);
});
test('BF1 and BFV caches for the same persona remain isolated and recover',async()=>{
 const storage=memory();const c=new Session({player:async x=>bundle(x.name,'1',x.game==='bf1'?10:99,x.game),online:async()=>({})},storage,()=>1000);
 await c.query(q());c.favorite(c.view.player.key);await c.query(q('A','bfv'));assert.equal(Object.keys(c.db.caches).length,2);
 const recovered=restore(storage.value);assert.equal(recovered.favorites.length,1);assert.equal(Object.keys(recovered.caches).length,2);
});
test('failed refresh preserves cache; persistence failures stay visible',async()=>{
 let fail=false;const storage=memory(),c=new Session({player:async()=>{if(fail)throw new QueryError('network','offline');return bundle()},online:async()=>({})},storage,()=>1000);
 await c.query(q());fail=true;await c.refresh();assert.equal(c.view.data.fetchedAt,1000);assert.equal(c.view.error,'offline');storage.set=()=>false;c.favorite(c.view.player.key);assert.match(c.storageError,/保存/);
});
test('legacy favorites migrate without deleting original data or pretending old cache is fresh',()=>{
 const old={version:1,players:{'persona:1':{name:'A',personaId:'1',lookupName:'A'}},favorites:['persona:1'],recent:['persona:1']};const before=JSON.stringify(old);const r=migrateLegacy(old);
 assert.equal(r.favorites[0],'bf1:pc:persona:1');assert.deepEqual(r.caches,{});assert.equal(JSON.stringify(old),before);
});
test('a corrupt nested equipment cache is skipped without losing favorites',async()=>{
 const storage=memory(),c=new Session({player:async()=>bundle(),online:async()=>({})},storage,()=>1000);
 await c.query(q());const key=c.view.player.key;c.favorite(key);
 storage.value.caches[key].sources['2788'].reports=[{id:'bad',map:'M',mode:'C',stats:{kills:1},equipment:[{id:'w',name:'W',kind:'weapon'}]}];
 const recovered=restore(storage.value);assert.deepEqual(recovered.favorites,[key]);assert.equal(recovered.caches[key],undefined);
});
test('duplicate timestamps do not collapse separate report rows',()=>{
 const r={time:1000,map:'M',mode:'C',stats:{kills:0},weapons:[]};
 const snapshot=parseSnapshot({...raw(),reports:[r,r]},'2788','bf1',1000);
 assert.equal(snapshot.reports.length,2);assert.notEqual(snapshot.reports[0].id,snapshot.reports[1].id);
});
test('real captured BF1/BFV payloads render the expected module boundaries',t=>{
 const dir='.build/bf-api-audit';if(!fs.existsSync(dir)){t.skip('Requires local API captures; no network requests are made');return;}
 const read=n=>JSON.parse(fs.readFileSync(`${dir}/${n}.body`,'utf8'));
 for(const [game,gt,other] of [['bf1','gametools-bf1','2788-bf1'],['bfv','gametools-bfv-second','2788-bfv-second']]){
  const primary=parseSnapshot(read(gt),'gametools',game,1000);
  const data=combine(q(primary.identity.name,game),[primary,parseSnapshot(read(other),'2788',game,1000)],[],1000);
  assert.equal(data.issues.length,0);assert.equal(reports(data).length,read(other).reports.length);assert.equal(profile(data).weapons.length,read(gt).weapons.length);
  assert.equal(metrics(reports(data)[0].stats,'report').some(x=>x.label==='总得分'),false);
 }
});

test('detail navigation keeps one modal and returns to the exact report and scope',()=>{
 const {detailNavigate}=require('../.build/core/detail.js');
 const report={kind:'report',report:{id:'r',map:'M',mode:'C',stats:{kills:90},equipment:[]},game:'bf1',playerName:'A'};
 const equipment={kind:'equipment',item:{id:'e',name:'W',kind:'weapon',stats:{kills:3}},game:'bf1',scope:'report'};
 const start=[{target:report,full:false}];
 const full=detailNavigate(start,{type:'full'});assert.equal(full.length,2);assert.equal(start.length,1);
 assert.equal(detailNavigate(full,{type:'full'}),full);
 const weapon=detailNavigate(full,{type:'select',target:equipment});assert.equal(weapon.at(-1).target.item.stats.kills,3);assert.equal(weapon.at(-1).target.scope,'report');
 const back=detailNavigate(weapon,{type:'back'});assert.deepEqual(back,full);assert.deepEqual(detailNavigate(back,{type:'back'}),start);
 assert.equal(detailNavigate(start,{type:'back'}),start);
});
test('summary metrics preserve Figma order and use only the selected equipment scope',()=>{
 const {detailMetrics}=require('../.build/core/detail.js');
 const t={kind:'equipment',item:{id:'w',name:'W',kind:'weapon',stats:{kills:4,hits:12,shots:24,headshots:1,seconds:120}},game:'bf1',scope:'report'};
 const a=detailMetrics(t);assert.deepEqual(a.map(x=>x.label),['本场击杀','每分钟击杀','命中率','爆头率','命中 / 击杀','持有时长']);
 assert.equal(a[0].value,'4');assert.equal(a[2].value,'50.00%');assert.equal(a[4].value,'3.00');assert.equal(detailMetrics(t,true).find(x=>x.label==='爆头数').value,'1');
 const vehicle=detailMetrics({...t,item:{...t.item,kind:'vehicle',stats:{kills:0,destroyed:0}}});
 assert.equal(vehicle.length,4);assert.equal(vehicle.find(x=>x.label==='载具摧毁').value,'0');assert.ok(vehicle.every(x=>x.label!=='命中率'));
 const missing=detailMetrics({...t,item:{...t.item,stats:{kills:0}}});assert.equal(missing[4].value,'—');
});
test('report summary has no fabricated score or win and complete detail keeps all metrics',()=>{
 const {detailMetrics}=require('../.build/core/detail.js');
 const target={kind:'report',report:{id:'r',map:'M',mode:'C',stats:{kills:0,deaths:0,wins:0,losses:0},equipment:[]},game:'bf1',playerName:'A'};
 const result=detailMetrics(target);assert.equal(result.length,6);assert.equal(result[5].value,'结果未知');assert.equal(result[2].value,'—');assert.ok(result.every(m=>m.label!=='总得分'));
 assert.ok(detailMetrics(target,true).some(m=>m.label==='夺取狗牌'));
});
test('fixed non-scrolling summaries defer to full details on small screens and enlarged text',()=>{
 const {detailLayout}=require('../.build/core/detail.js');
 assert.deepEqual(detailLayout(390,844,'large'),{full:false,width:390,height:557});
 assert.equal(detailLayout(320,844,'large').full,true);assert.equal(detailLayout(375,667,'large').full,true);
 for(const size of ['xLarge','xxLarge','xxxLarge','accessibility1','accessibility5'])assert.equal(detailLayout(390,844,size).full,true);
 assert.equal(detailLayout(1024,1366,'large').width,560);
});
