const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createClient,retryAt}=require('../.build/core/client.js');
const {combine,parseSnapshot,profile,reconcile,ratios,selectEquipment,parseOnline,QueryError}=require('../.build/core/domain.js');
const {Session,restore}=require('../.build/core/session.js');
const q={name:'A',game:'bf1',platform:'pc'};
const gt=(id=1,kills=10)=>({userName:'A',id,kills,deaths:5,secondsPlayed:120,weapons:[],vehicles:[]});
const other=(id=1,kills=20)=>({metadata:{name:'A',personaId:String(id)},stats:{kills,deaths:10,timePlayed:120},weapons:[],reports:[]});
const snap=(source,time=1000,id=1)=>parseSnapshot(source==='gametools'?gt(id):other(id),source,'bf1',time);
const issue=(source,kind='network')=>({source,kind,message:'暂不可用'});
const response=(status,body,header=null)=>({status,ok:status===200,headers:{get:()=>header},json:async()=>body});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject};};
const memory=()=>({value:null,get(){return this.value},set(value){this.value=structuredClone(value);return true;}});

test('targeted source requests only contact that provider and validate before HTTP',async()=>{
 const calls=[],client=createClient(async url=>{calls.push(url);return response(200,other());},()=>1000);
 const data=await client.player(q,{sources:['2788','2788']});assert.equal(calls.length,1);assert.equal(data.profileSource,'2788');
 for(const query of [{...q,game:'../x'},{...q,platform:'xbox'},{...q,name:'A\nB'},{...q,name:''}])await assert.rejects(client.player(query),e=>e.kind==='input');
 await assert.rejects(client.player(q,{sources:[]}),e=>e.kind==='input');await assert.rejects(client.online('invalid'),e=>e.kind==='input');assert.equal(calls.length,1);
});
test('source cooldown survives client recreation without blocking the other provider',async()=>{
 let time=1000;const store=memory(),calls=[];
 const fetcher=async url=>{const source=url.includes('gametools')?'gametools':'2788';calls.push(source);return source==='gametools'?response(429,null,'120'):response(200,other());};
 const a=createClient(fetcher,()=>time,store);await a.player(q);assert.equal(store.value.gametools,121000);
 const b=createClient(fetcher,()=>time,store);const data=await b.player(q);assert.equal(data.profileSource,'2788');assert.deepEqual(calls,['gametools','2788','2788']);
 assert.equal(data.issues[0].retryAt,121000);time=121001;await b.player(q);assert.equal(calls.filter(x=>x==='gametools').length,2);
});
test('broken cooldown storage does not turn successful data into a request failure',async()=>{
 const client=createClient(async()=>response(200,gt()),()=>1000,{get(){throw Error('broken');},set(){throw Error('disk');}});
 assert.equal((await client.player(q,{sources:['gametools']})).profileSource,'gametools');
 const limited=createClient(async()=>response(429,null,'60'),()=>1000,{get:()=>null,set(){throw Error('disk');}});
 await assert.rejects(limited.player(q),e=>e.kind==='rateLimit'&&e.issues.length===2);
});
test('Retry-After supports zero seconds, HTTP dates and a bounded default',()=>{
 const now=Date.parse('2026-12-05T00:00:00Z');assert.equal(retryAt('0',now),now);assert.equal(retryAt(' 2 ',now),now+2000);
 assert.equal(retryAt('Sat, 05 Dec 2026 00:02:00 GMT',now),now+120000);assert.equal(retryAt('bad',now),now+60000);
});
test('a 404 on one provider cannot conceal an outage on the other',async()=>{
 const client=createClient(async url=>url.includes('gametools')?response(404,null):Promise.reject(Error('offline')),()=>1000);
 await assert.rejects(client.player(q),e=>e.kind==='network'&&e.issues.length===2);
 const missing=createClient(async()=>response(404,null),()=>1000);await assert.rejects(missing.player(q),e=>e.kind==='notFound');
});
test('raw numerators and denominators take precedence over rounded provider ratios',()=>{
 const result=ratios({kills:10,deaths:3,seconds:180,wins:1,losses:2,hits:2,shots:3,headshots:1,kd:9,kpm:9,winRate:.9,accuracy:.9,headshotRate:.9});
 assert.equal(result.kd,10/3);assert.equal(result.kpm,10/3);assert.equal(result.winRate,1/3);assert.equal(result.accuracy,2/3);assert.equal(result.headshotRate,.1);
 assert.equal(ratios({accuracy:.75}).accuracy,.75);assert.equal(ratios({hits:0,shots:2}).accuracy,0);assert.equal(ratios({hits:1,shots:0,accuracy:.75}).accuracy,undefined);
});
test('refresh retains a verified failed source with its old timestamp and an issue',()=>{
 const previous=combine(q,[snap('gametools'),snap('2788')],[],1000),before=structuredClone(previous);
 const incoming=combine(q,[snap('gametools',2000)],[issue('2788')],2000);
 const result=reconcile(q,previous,incoming,['gametools','2788'],2000);
 assert.equal(result.sources.gametools.fetchedAt,2000);assert.equal(result.sources['2788'].fetchedAt,1000);assert.equal(result.fetchedAt,1000);
 assert.equal(result.issues[0].source,'2788');assert.deepEqual(previous,before);
 const recovered=reconcile(q,result,combine(q,[snap('2788',3000)],[],3000),['2788'],3000);
 assert.equal(recovered.sources.gametools.fetchedAt,2000);assert.equal(recovered.sources['2788'].fetchedAt,3000);assert.equal(recovered.issues.length,0);assert.equal(recovered.fetchedAt,2000);
});
test('refresh cannot reuse another identity, game, or an unprovable source',()=>{
 const previous=combine(q,[snap('gametools'),snap('2788')],[],1000);
 const next=combine(q,[snap('gametools',2000,2)],[],2000);assert.equal(reconcile(q,previous,next,['gametools'],2000).sources['2788'],undefined);
 const unproved=snap('gametools',2000);delete unproved.identity.personaId;
 assert.equal(reconcile(q,previous,combine(q,[unproved],[],2000),['gametools'],2000).sources['2788'],undefined);
 const otherGame={...previous,query:{...q,game:'bfv'}};assert.equal(reconcile(q,otherGame,next,['gametools'],2000).sources['2788'],undefined);
 const conflict=combine(q,[snap('gametools',2000),snap('2788',2000,2)],[],2000);
 assert.equal(reconcile(q,previous,conflict,['gametools','2788'],2000).sources['2788'],undefined);
});
test('equipment modules select one verified source without mixing counters',()=>{
 const primary=snap('gametools'),secondary=snap('2788');secondary.weapons=[{id:'w',name:'W',kind:'weapon',stats:{kills:2,seconds:60}}];
 const data=combine(q,[primary,secondary],[],1000);assert.equal(selectEquipment(data,'weapons').source,'2788');assert.equal(selectEquipment(data,'weapons').items[0].stats.kills,2);
 primary.weapons=[{id:'w2',name:'W',kind:'weapon',stats:{kills:1}}];assert.equal(selectEquipment(data,'weapons').source,'gametools');assert.equal(selectEquipment(data,'weapons').items.length,1);
});
test('partial retry fetches only the failed source and preserves profile timestamps',async()=>{
 let time=1000,fail=true;const calls=[],store=memory();
 const client=createClient(async url=>{const source=url.includes('gametools')?'gametools':'2788';calls.push(source);return source==='gametools'?response(200,gt()):response(fail?503:200,other());},()=>time);
 const session=new Session(client,store,()=>time);await session.query(q);assert.equal(session.view.data.issues[0].source,'2788');
 fail=false;time=2000;await session.retryIssues(q);assert.deepEqual(calls,['gametools','2788','2788']);assert.equal(session.view.data.profileSource,'gametools');assert.equal(session.view.data.sources.gametools.fetchedAt,1000);assert.equal(session.view.data.sources['2788'].fetchedAt,2000);assert.equal(session.view.data.issues.length,0);
 const recovered=restore(store.value);assert.equal(recovered.caches[session.view.player.key].sources['2788'].fetchedAt,2000);
});
test('failed targeted refresh keeps cache age and issues; a later success clears errors',async()=>{
 let time=1000,fail=false;const client=createClient(async url=>url.includes('gametools')?response(200,gt()):response(fail?503:200,other()),()=>time),session=new Session(client,memory(),()=>time);
 await session.query(q);const before=session.view.data;fail=true;time=2000;await session.retrySource(q,'2788');assert.equal(session.view.data.fetchedAt,1000);assert.equal(session.view.data.sources['2788'],before.sources['2788']);assert.ok(session.view.error);assert.equal(session.view.data.issues[0].source,'2788');
 fail=false;time=3000;await session.retryIssues(q);assert.equal(session.view.error,undefined);assert.equal(session.view.data.issues.length,0);
});
test('full refresh requested during a single-source task queues the missing source',async()=>{
 const first=deferred(),calls=[];let count=0;
 const client={player:async(query,request)=>{calls.push([...request.sources]);if(count++===0)return first.promise;return combine(q,[snap('2788',2000)],[],2000);},online:async()=>({})};
 const session=new Session(client,memory(),()=>2000);const a=session.retrySource(q,'gametools'),b=session.query(q,true);
 first.resolve(combine(q,[snap('gametools',1000)],[],1000));await a;await b;assert.deepEqual(calls,[['gametools'],['2788']]);assert.ok(session.view.data.sources.gametools);assert.ok(session.view.data.sources['2788']);
});
test('online total prefers the ALL object key even when its region label is absent',()=>{
 const value=parseOnline({regions:{ALL:{amounts:{soldierAmount:100,serverAmount:2}},EU:{amounts:{soldierAmount:100,serverAmount:2}}}},'bf1',1000);assert.equal(value.soldiers,100);assert.equal(value.servers,2);
});
test('invalid queries and disposed online refreshes never start network work',async()=>{
 let calls=0;const session=new Session({player:async()=>{calls++;},online:async()=>{calls++;}},memory());
 await session.query({...q,name:'A\nB'});assert.match(session.forQuery({...q,name:'A\nB'}).error,/玩家/);session.dispose();await session.refreshOnline('bf1',true);assert.equal(calls,0);
});
