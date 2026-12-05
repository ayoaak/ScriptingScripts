const {test}=require('node:test');const assert=require('node:assert/strict');
const {equipmentList,reportList,recentDays,progressValue,progression,bestClass,sumKnown,vehicleGroup}=require('../.build/core/browse.js');
const {parseSnapshot,combine,profile}=require('../.build/core/domain.js');const {restore,Session}=require('../.build/core/session.js');
const item=(name,kills,seconds,category='Smg')=>({id:name,name,kind:'weapon',category,stats:{kills,seconds}});
const round=(id,time,kills,wins=0,losses=0)=>({id,time,map:'M',mode:'Conquest',server:'Server A',stats:{kills,wins,losses},equipment:[]});
test('equipment filters intersect and sort missing values after real zero without mutating data',()=>{
 const data=[item('Unknown',undefined,undefined),item('Zero',0,60),item('Fast',2,1),item('Most',10,100)];const before=structuredClone(data);
 assert.deepEqual(equipmentList(data).map(x=>x.name),['Most','Fast','Zero','Unknown']);assert.equal(equipmentList(data,{sort:'kpm'})[0].name,'Fast');assert.equal(equipmentList(data,{text:'冲锋枪',sort:'time'}).length,4);assert.equal(equipmentList(data,{text:'FAST',category:'Rifle'}).length,0);assert.deepEqual(data,before);
});
test('vehicle groups use returned categories and keep unclassified vehicles available',()=>{
 assert.equal(vehicleGroup(item('A',1,1,'Heavy tank')),'tank');assert.equal(vehicleGroup(item('B',1,1,'Attack plane')),'plane');assert.equal(vehicleGroup(item('C',1,1,undefined)),'other');
 assert.equal(equipmentList([item('A',1,1,'Heavy tank'),item('B',1,1,'Horse')],{vehicle:'other'}).length,1);
});
test('report filters combine search, map, mode, time and unknown outcomes',()=>{
 const now=200*86400000,data=[round('w',now-1,1,1,0),round('u',now-2,0),round('old',now-40*86400000,10,0,1),round('missing',undefined,undefined)];
 assert.deepEqual(reportList(data,{days:7,text:'server',map:'M',mode:'Conquest',result:'结果未知'},now).map(r=>r.id),['u']);assert.equal(reportList(data,{sort:'oldest'})[3].id,'missing');assert.equal(reportList(data,{result:'失败'}).length,1);assert.equal(reportList(data,{sort:'kills'})[0].id,'old');
});
test('seven-day chart uses actual covered days and distinguishes zero from absent records',()=>{
 const end=new Date(2026,11,5,12).getTime(),data=[round('a',end,0),round('b',end-2*86400000,5),round('c',end-2*86400000+100,6),round('missing',undefined,10)];
 const bins=recentDays(data);assert.equal(bins.length,7);assert.equal(bins[6].kills,0);assert.equal(bins[4].kills,11);assert.equal(bins[5].kills,undefined);assert.equal(bins[5].count,0);assert.deepEqual(recentDays([]),[]);
 data.push(round('d',end-2*86400000+200,undefined));assert.equal(recentDays(data)[4].kills,undefined);
});
test('progress is based on explicit totals and never inferred from equipment use',()=>{
 const snapshot={progress:[{name:'Weapons',current:193,total:247},{name:'Dog tags',current:82,total:317}],weapons:[item('Unused',0,0)]};
 assert.equal(progression(snapshot,'Weapons').current,193);assert.equal(progression(snapshot,'Medals'),undefined);assert.equal(progressValue({current:0,total:20}),0);assert.equal(progressValue({current:2,total:0}),undefined);assert.equal(progressValue({current:30,total:20}),1);assert.equal(progressValue(undefined),undefined);
});
test('unknown totals remain unknown and all-zero classes do not invent a best class',()=>{
 assert.equal(sumKnown([item('Zero',0,0)],'kills'),0);assert.equal(sumKnown([item('Zero',0,0),item('Unknown',undefined,0)],'kills'),undefined);assert.equal(sumKnown([],'kills'),undefined);
 assert.equal(bestClass({classes:[{name:'A',kills:0}]}),undefined);assert.equal(bestClass({classes:[{name:'A',kills:1},{name:'B',kills:2}]}),'B');assert.equal(bestClass({bestClass:'C',classes:[]}),'C');
});
test('new profile fields retain provenance and survive storage alongside older cache shapes',async()=>{
 const q={name:'A',game:'bf1',platform:'pc'},raw={userName:'A',id:1,kills:1,bestClass:'Assault',roundsPlayed:12,squadScore:100,awardScore:50,bonusScore:0,gamemodes:[{gamemodeName:'Conquest',wins:1,losses:2,score:5}],platoons:[{name:'P',tag:'T'}],activePlatoon:{name:'P',tag:'T'}};
 const gt=parseSnapshot(raw,'gametools','bf1',1000),other=parseSnapshot({metadata:{name:'A',personaId:1,formerNames:[{name:'Old',time:500}]},stats:{kills:1}},'2788','bf1',1000);
 assert.equal(gt.stats.rounds,12);assert.equal(gt.stats.bonusScore,0);assert.equal(gt.platoons.length,1);assert.equal(other.formerNameHistory[0].time,500);
 let saved;const s=new Session({player:async()=>combine(q,[gt,other],[],1000),online:async()=>({})},{get:()=>null,set:v=>{saved=v;return true;}},()=>1000);await s.query(q);const key=s.view.player.key;
 assert.equal(restore(saved).caches[key].sources.gametools.modes[0].wins,1);delete saved.caches[key].sources.gametools.modes;delete saved.caches[key].sources.gametools.platoons;delete saved.caches[key].sources['2788'].formerNameHistory;assert.ok(restore(saved).caches[key]);
});
