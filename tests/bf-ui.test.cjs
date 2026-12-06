const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise both tab bodies through the real App entry. This checks JS render
// callbacks, not SwiftUI layout or the native bridge.
function renderApp(env, geometry, { deferReaders = false, arrayChildren = false } = {}) {
  const cache = new Map();
  const jsx = (type, props, ...children) => ({ type, props: { ...props, children: !arrayChildren && children.length === 1 ? children[0] : children } });
  const native = { __esModule: true, createElement: jsx,
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
    useEffect: () => {}, useObservable: value => ({ value }), Navigation: { useDismiss: () => () => {} } };
  for (const name of ['Group', 'Button', 'EnvironmentValuesReader', 'GeometryReader', 'HStack', 'Image', 'LazyVGrid', 'ScrollView', 'Spacer', 'Text', 'VStack', 'NavigationLink', 'NavigationStack', 'Picker', 'Menu', 'ProgressView', 'Tab', 'TabView', 'TextField']) native[name] = name;
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} }; cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, jsxFactory: 'S.createElement' } }).outputText;
    vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {})(name => {
      if (name === 'scripting') return native;
      const base = path.resolve(path.dirname(file), name);
      return load(['.ts', '.tsx'].map(ext => base + ext).find(fs.existsSync));
    }, module, module.exports);
    return module.exports;
  }
  function render(node) {
    if (node == null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.flatMap(item => [render(item)]);
    const { type, props } = node;
    if (typeof type === 'function') return render(type(props));
    const builder = Array.isArray(props.children) ? props.children[0] : props.children;
    if (type === 'EnvironmentValuesReader') return deferReaders ? null : render(builder(env));
    if (type === 'GeometryReader') return deferReaders ? null : render(builder(geometry));
    const background = props.background && props.background.type ? render(props.background) : null;
    return { type, props, background, children: render(props.children) };
  }
  const { App } = load(path.resolve('Battlefield1Stats/ui/app.tsx'));
  const session = { db: { players: {}, caches: {}, recent: [], favorites: [] }, online: () => ({}) };
  return render(jsx(App, { session }));
}
function textContent(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(' ');
  return textContent(node.children);
}
for (const [label, env, geometry] of [
  ['normal environment', { colorSchemeContrast: 'standard', dynamicTypeSize: 'large' }, { size: { width: 393, height: 800 }, safeAreaInsets: { top: 59 } }],
  ['environment without a text size', { colorSchemeContrast: 'standard' }, { size: { width: 393, height: 800 }, safeAreaInsets: { top: 59 } }],
  ['initial zero geometry', {}, { size: { width: 0, height: 0 } }],
  ['accessibility text size', { dynamicTypeSize: 'accessibility3' }, { size: { width: 320, height: 600 }, safeAreaInsets: { top: 0 } }],
]) test(`both tab bodies render with ${label}`, () => {
  const tree = renderApp(env, geometry), text = textContent(tree);
  for (const content of ['Battlefield Intel', '战场速览', '最近查询', '收藏玩家', '查询历史']) assert.ok(text.includes(content), content);
});
test('both tab bodies exist before native measurement callbacks arrive', () => {
  const tree = renderApp({}, {}, { deferReaders: true, arrayChildren: true });
  const text = textContent(tree);
  for (const content of ['Battlefield Intel', '战场速览', '最近查询', '收藏玩家', '查询历史']) assert.ok(text.includes(content), content);
});
