const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTreeRuntime, nodes, text } = require('./helpers/bf-native-tree.cjs');
const item = { id: 'demo', name: 'Demo Rifle', kind: 'weapon', stats: { kills: 4, hits: 12, shots: 24, seconds: 120 } };
const equipment = { kind: 'equipment', item, game: 'bf1', scope: 'lifetime' };
const report = { kind: 'report', game: 'bf1', playerName: 'Demo', report: { id: 'demo-round', map: 'Demo Map', mode: 'Demo Mode', server: 'Demo Server', stats: { kills: 9, deaths: 3, seconds: 300 }, equipment: [item] } };
const buttons = tree => nodes(tree).filter(n => n.type === 'Button');
test('the real app entry requests a full-screen presentation', async () => {
  const r = createTreeRuntime(); r.load('Battlefield1Stats/index.tsx');
  assert.equal(r.presentations.length, 1);
  assert.equal(r.presentations[0].modalPresentationStyle, 'fullScreen');
  r.dismiss(); await Promise.resolve();
});
test('idle tabs do not mount player destinations or detail presenters', () => {
  const r = createTreeRuntime(), { App } = r.load('Battlefield1Stats/ui/app.tsx');
  const player = { name: 'Demo', query: { name: 'Demo', game: 'bf1', platform: 'pc' } };
  const session = { db: { players: { demo: player }, caches: {}, favorites: ['demo'], recent: ['demo'] }, online: () => ({}) };
  r.render(r.jsx(App, { session }));
  assert.equal(r.mounted.includes('PlayerPage'), false);
  assert.equal(r.mounted.includes('DetailOverlay'), false);
});
test('inactive detail rows never construct a modal or toolbar', () => {
  const r = createTreeRuntime(), { DetailLink } = r.load('Battlefield1Stats/ui/details.tsx');
  const tree = r.render(r.jsx('VStack', {}, ...Array.from({ length: 8 }, (_, i) => r.jsx(DetailLink, { key: i, target: equipment }, r.jsx('Text', {}, 'row')))));
  assert.equal(r.presentations.length, 0);
  assert.equal(r.mounted.includes('DetailOverlay'), false);
  assert.equal(nodes(tree).filter(n => n.type === 'NavigationStack').length, 0);
  assert.equal(buttons(tree).some(n => n.props.accessibilityLabel === '关闭详情'), false);
});
test('one native modal owns summary, full detail, round equipment, back and close', async () => {
  const r = createTreeRuntime(), { DetailLink } = r.load('Battlefield1Stats/ui/details.tsx');
  const link = r.render(r.jsx(DetailLink, { target: report }, r.jsx('Text', {}, 'open')));
  const opened = link.props.action();
  await link.props.action(); // A repeated tap must not create another modal.
  assert.equal(r.presentations.length, 1);
  assert.equal(r.presentations[0].modalPresentationStyle, 'overFullScreen');
  let modal = r.renderModal();
  assert.match(text(modal), /Demo Map/);
  assert.equal(nodes(modal).some(n => n.type === 'ScrollView'), false);
  assert.equal(buttons(modal).filter(n => n.props.accessibilityLabel === '关闭详情').length, 2); // mask + card
  buttons(modal).find(n => n.props.title === '查看完整详情').props.action();
  modal = r.renderModal();
  assert.equal(nodes(modal).filter(n => n.type === 'NavigationStack').length, 0);
  assert.equal(buttons(modal).filter(n => n.props.accessibilityLabel === '关闭详情').length, 1);
  buttons(modal).find(n => n.props.accessibilityLabel?.startsWith('查看本场装备')).props.action();
  modal = r.renderModal();
  assert.match(text(modal), /本场/);
  assert.equal(r.presentations.length, 1);
  buttons(modal).find(n => n.props.accessibilityLabel === '返回上一项').props.action();
  modal = r.renderModal();
  assert.match(text(modal), /Demo Map/);
  assert.equal(buttons(modal).filter(n => n.props.accessibilityLabel === '关闭详情').length, 1);
  buttons(modal).find(n => n.props.accessibilityLabel === '关闭详情').props.action();
  await opened;
  assert.equal(r.modal(), undefined);
  const reopened = link.props.action();
  assert.equal(r.presentations.length, 2);
  r.renderModal();
  buttons(r.renderModal()).find(n => n.props.accessibilityLabel === '关闭详情').props.action();
  await reopened;
});
test('small-screen detail has one scrollable page and exactly one close control', async () => {
  const r = createTreeRuntime({ width: 320, height: 667 }), { presentDetail } = r.load('Battlefield1Stats/ui/details.tsx');
  const opened = presentDetail(equipment), tree = r.renderModal();
  assert.equal(nodes(tree).filter(n => n.type === 'ScrollView').length, 1);
  const close = buttons(tree).filter(n => n.props.accessibilityLabel === '关闭详情'); assert.equal(close.length, 1);
  close[0].props.action(); await opened;
});
