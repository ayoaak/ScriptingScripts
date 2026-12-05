// Offline replay of the two real providers through the new runtime-independent client.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createClient}=require('../.build/core/client.js');
const {profile,reports}=require('../.build/core/domain.js');
const directory=process.argv[2]||path.resolve(__dirname,'../.build/bf-api-audit');
const mapping={'gametools:bf1':'gametools-bf1','2788:bf1':'2788-bf1','gametools:bfv':'gametools-bfv-second','2788:bfv':'2788-bfv-second'};
const client=createClient(async url=>{
 const source=url.includes('gametools.network')?'gametools':'2788',game=url.includes('/bfv/')?'bfv':'bf1',name=mapping[`${source}:${game}`];
 const receipt=JSON.parse(fs.readFileSync(path.join(directory,name+'.receipt.json'),'utf8'));
 return {ok:receipt.status===200,status:receipt.status,headers:{get:()=>null},json:async()=>JSON.parse(fs.readFileSync(path.join(directory,name+'.body'),'utf8'))};
});
(async()=>{const checked=[];for(const game of ['bf1','bfv']){const name=JSON.parse(fs.readFileSync(path.join(directory,mapping[`gametools:${game}`]+'.body'),'utf8')).userName;const data=await client.player({name,game,platform:'pc'});assert.equal(data.issues.length,0);assert.equal(profile(data).identity.name,name);assert.ok(reports(data).length>0);checked.push({game,name,reports:reports(data).length,profileSource:data.profileSource});}console.log(JSON.stringify({result:'passed',mode:'offline HTTP receipt replay',checked},null,2));})().catch(e=>{console.error(e);process.exitCode=1;});
