const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTreeRuntime, nodes, text } = require('./helpers/bf-native-tree.cjs');
const { Session } = require('../.build/core/session.js');
for (const game of ['bf1', 'bfv']) for (const viewport of [
  { width: 402, height: 874, textSize: 'large' },
  { width: 320, height: 667, textSize: 'accessibility3' },
  { width: 768, height: 1024, textSize: 'large' },
]) test(`all populated/empty pages reconcile for ${game}, ${viewport.width}, ${viewport.textSize}`, async () => {
  const r = createTreeRuntime(viewport), { fixture } = r.load('tools/bf1-native-fixture.tsx');
  const app = r.load('Battlefield1Stats/ui/app.tsx'), details = r.load('Battlefield1Stats/ui/details.tsx'), profile = r.load('Battlefield1Stats/ui/profile-pages.tsx');
  for (const empty of [false, true]) {
    const bundle = fixture(game, empty), session = new Session({ player: async () => bundle, online: async g => ({ game: g, soldiers: 1, servers: 1, fetchedAt: bundle.fetchedAt }) }, { get: () => null, set: () => true }, () => bundle.fetchedAt);
    if (!empty) { await session.query(bundle.query); session.favorite(session.view.player.key); }
    await session.refreshOnline(game);
    const cases = [
      ['home', app.HomePage, { session }, '最近查询'], ['mine', app.MinePage, { session }, '收藏玩家'],
      ['online', app.OnlinePage, { session, game }, '战场速览'], ['player', details.PlayerPage, { session, query: bundle.query }, '玩家档案'],
      ['core', profile.CorePage, { bundle }, '核心战绩'], ['info', profile.InfoPage, { bundle }, '玩家资料'],
      ...['weapons', 'vehicles', 'reports'].map(kind => [kind, details.CollectionPage, { bundle, kind }, kind === 'weapons' ? '武器统计' : kind === 'vehicles' ? '载具统计' : '对局记录']),
    ];
    for (const [id, component, props, expected] of cases) {
      const tree = r.render(r.jsx(component, props), `${empty}/${id}`);
      assert.ok(text(tree).includes(expected), `${id}: missing ${expected}`);
      assert.equal(nodes(tree).filter(n => n.type === 'ScrollView').length, 1, id);
      assert.equal(nodes(tree).some(n => n.props?.fullScreenCover || n.props?.sheet), false, id);
      assert.equal(nodes(tree).some(n => n.type === 'Button' && n.props.title === '关闭'), false, id);
      for (const n of nodes(tree)) for (const [key, value] of Object.entries(n.props?.frame ?? {})) if (typeof value === 'number') assert.ok(Number.isFinite(value) && value >= 0, `${id}: bad ${key}`);
    }
    session.dispose();
  }
});
