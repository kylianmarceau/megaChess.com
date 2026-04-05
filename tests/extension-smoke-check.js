ObjC.import('Foundation');

function readText(path) {
  const data = $.NSData.dataWithContentsOfFile($(path));
  if (!data) {
    throw new Error('Unable to read file: ' + path);
  }

  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  return ObjC.unwrap(text);
}

function run() {
  const root = ObjC.unwrap($.NSFileManager.defaultManager.currentDirectoryPath);
  const board = {
    classList: { contains() { return false; } },
    getAttribute() { return null; },
    getBoundingClientRect() {
      return {
        left: 0,
        top: 0,
        right: 800,
        bottom: 800,
        width: 800,
        height: 800,
      };
    },
    shadowRoot: null,
  };

  const toggle = {
    checked: false,
    addEventListener() {},
  };
  const status = {
    textContent: '',
    className: '',
  };

  const fakeSvgNode = {
    setAttribute() {},
    appendChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    remove() {},
    style: {},
  };

  globalThis.console = {
    debug() {},
    warn() {},
  };
  globalThis.location = { href: 'https://www.chess.com/play/online' };
  globalThis.window = globalThis;
  globalThis.document = {
    body: {
      contains() { return false; },
      appendChild() {},
    },
    documentElement: {},
    querySelector(selector) {
      if (selector === 'chess-board' || selector === 'wc-chess-board') {
        return board;
      }

      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElementNS() {
      return Object.assign({}, fakeSvgNode);
    },
    getElementById(id) {
      if (id === 'toggle') return toggle;
      if (id === 'status') return status;
      return null;
    },
  };
  globalThis.chrome = {
    storage: {
      local: {
        get(_key, callback) { callback({ enabled: false }); },
        set() {},
      },
    },
    runtime: {
      getURL(path) { return path; },
      onInstalled: { addListener() {} },
      onMessage: { addListener() {} },
    },
    tabs: {
      query(_query, callback) { callback([]); },
      sendMessage() {},
    },
  };
  globalThis.Worker = function Worker() {
    this.postMessage = function () {};
    this.onmessage = null;
    this.onerror = null;
  };
  globalThis.URL = {
    createObjectURL() { return 'blob:stockfish'; },
  };
  globalThis.Blob = function Blob() {};
  globalThis.MutationObserver = function MutationObserver() {
    this.observe = function () {};
    this.disconnect = function () {};
  };
  globalThis.ResizeObserver = function ResizeObserver() {
    this.observe = function () {};
    this.disconnect = function () {};
  };
  globalThis.setTimeout = function () { return 1; };
  globalThis.clearTimeout = function () {};
  globalThis.addEventListener = function () {};

  eval(readText(root + '/extension/board-logic.js'));
  eval(readText(root + '/extension/background.js'));
  eval(readText(root + '/extension/popup.js'));
  eval(readText(root + '/extension/content.js'));

  return 'extension smoke checks passed';
}
