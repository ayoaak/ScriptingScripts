const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const calls = [];
const context = vm.createContext({Widget: {http: {request: async options => {
  calls.push(options); return {data: [{id:'test'}]};
}}}});
vm.runInContext(fs.readFileSync('rex-telegram-probe.js','utf8'),context);
(async () => {
  const params={baseUrl:'http://127.0.0.1:8766/',accessToken:'offline-token',page:'2'};
  await context.loadCreators(params);
  assert.equal(calls[0].url,'http://127.0.0.1:8766/api/creators');
  assert.equal(calls[0].params.page,'2');
  assert.equal(calls[0].headers['X-Rex-Token'],'offline-token');
  await context.searchVideos({...params,keyword:'食贫道'});
  assert.equal(calls[1].params.keyword,'食贫道');
  await context.loadDetail('http://127.0.0.1:8766/api/creators/abc123?token=offline-token');
  assert.equal(calls[2].method,'GET');
  await assert.rejects(context.loadDetail('file:///etc/passwd'));
  await assert.rejects(context.loadCreators({...params,accessToken:''}));
  assert.equal(context.WidgetMetadata.id,'com.ayoaak.rex.telegram-probe');
  console.log('Widget routing, credentials and detail validation passed');
})().catch(error => { console.error(error); process.exitCode=1; });
