// JS reconciliation/presentation regression harness. It is not a SwiftUI renderer.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
function createTreeRuntime({ width = 402, height = 874, textSize = 'large' } = {}) {
  const modules = new Map(), hooks = new Map(), presentations = [], mounted = [];
  let frame, currentModal, serial = 0, dirty = false;
  const jsx = (type, props, ...children) => ({ type, props: { ...props, children: children.length === 1 ? children[0] : children } });
  const native = { __esModule: true, createElement: jsx, Script: { exit: () => {} }, useEffect: effect => { if (frame.path.endsWith('/MeasurePage')) effect(); },
    useState(initial) {
      const key = `${frame.path}:${frame.slot++}`;
      if (!hooks.has(key)) hooks.set(key, typeof initial === 'function' ? initial() : initial);
      return [hooks.get(key), value => { const previous = hooks.get(key), next = typeof value === 'function' ? value(previous) : value; if (next !== previous) { hooks.set(key, next); dirty = true; } }];
    },
    useObservable(initial) { return native.useState(() => ({ value: initial }))[0]; },
    Navigation: {
      present(options) { return new Promise(resolve => { const modal = { ...options, resolve, id: ++serial }; presentations.push(modal); currentModal = modal; }); },
      useDismiss: () => () => { if (currentModal) { const old = currentModal; currentModal = undefined; old.resolve(); } },
    },
  };
  for (const name of ['Group', 'Button', 'EnvironmentValuesReader', 'GeometryReader', 'HStack', 'Image', 'LazyVGrid', 'ScrollView', 'Spacer', 'Text', 'VStack', 'ZStack', 'NavigationLink', 'NavigationStack', 'Picker', 'Menu', 'ProgressView', 'Tab', 'TabView', 'TextField']) native[name] = name;
  function load(file) {
    file = path.resolve(file);
    if (modules.has(file)) return modules.get(file).exports;
    const module = { exports: {} }; modules.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: '__jsx' } }).outputText;
    vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { __jsx: jsx, Device: { screen: { width, height } }, Storage: { get: () => undefined, set: () => true }, console, setTimeout, clearTimeout })(name => {
      if (name === 'scripting') return native;
      const base = path.resolve(path.dirname(file), name);
      return load(['.ts', '.tsx'].map(ext => base + ext).find(fs.existsSync));
    }, module, module.exports);
    return module.exports;
  }
  function render(node, at = 'root') {
    if (node == null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map((child, i) => render(child, `${at}/${child?.props?.key ?? i}`));
    const { type, props } = node;
    if (typeof type === 'function') {
      const previous = frame; frame = { path: `${at}/${type.name}`, slot: 0 }; mounted.push(type.name);
      const output = type(props); frame = previous;
      return render(output, `${at}/${type.name}`);
    }
    if (type === 'EnvironmentValuesReader') return render(props.children({ colorSchemeContrast: 'standard', dynamicTypeSize: textSize }), `${at}/env`);
    if (type === 'GeometryReader') return render(props.children({ size: { width, height }, safeAreaInsets: { top: 0, bottom: 34, leading: 0, trailing: 0 } }), `${at}/geometry`);
    // Deliberately visit declared presentation content, even when hidden. This
    // catches inactive rows that eagerly construct navigation/toolbar subtrees.
    function propViews(value, key) {
      if (!value || typeof value !== 'object') return [];
      if (value.type && value.props) return [render(value, key)];
      return Object.entries(value).flatMap(([k, v]) => propViews(v, `${key}/${k}`));
    }
    const extras = Object.entries(props).filter(([key]) => key !== 'children').flatMap(([key, value]) => propViews(value, `${at}/prop:${key}`));
    return { type, props, children: render(props.children, `${at}/children`), extras };
  }
  function settle(node, at = 'root') { for (let i = 0; i < 10; i++) { dirty = false; const tree = render(node, at); if (!dirty) return tree; } throw new Error('UI measurement updates did not settle'); }
  return { jsx, load, render: settle, presentations, mounted, dismiss: native.Navigation.useDismiss(), modal: () => currentModal, renderModal: () => currentModal && settle(currentModal.element, `modal:${currentModal.id}`) };
}
function nodes(tree) { if (!tree || typeof tree !== 'object') return []; if (Array.isArray(tree)) return tree.flatMap(nodes); return [tree, ...nodes(tree.children), ...nodes(tree.extras)]; }
function text(tree) { return nodes(tree).filter(n => n.type === 'Text').map(n => n.props.styledText?.content ?? n.props.children ?? '').join(' '); }
module.exports = { createTreeRuntime, nodes, text };
