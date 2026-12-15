// Keyboard shortcuts: the browser reports the command, the worker forwards it
// to the active tab, and the page runs the same action as the visible button.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
const contentSrc = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const readmeEn = fs.readFileSync(path.join(root, 'README.en.md'), 'utf8');
const readmeAr = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

let pass = 0;
function ok(cond, name) {
  if (cond) { pass++; } else { console.log('FAIL:', name); process.exitCode = 1; }
}

const nop = () => {};
let onCommand = null;
const sent = [];

const chromeStub = {
  runtime: {
    onMessage: { addListener: nop },
    onStartup: { addListener: nop },
    onInstalled: { addListener: nop },
    sendMessage: () => Promise.resolve({}),
    getContexts: () => Promise.resolve([]),
    lastError: null,
  },
  tabs: {
    onUpdated: { addListener: nop },
    onRemoved: { addListener: nop },
    query: async () => [{ id: 7 }],
    sendMessage: async (tabId, message) => { sent.push({ tabId, message }); },
  },
  storage: {
    local: {
      get: () => Promise.resolve({}),
      set: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    },
  },
  commands: { onCommand: { addListener: (fn) => { onCommand = fn; } } },
  scripting: { executeScript: () => Promise.resolve() },
  action: { openPopup: () => Promise.resolve() },
  offscreen: { createDocument: () => Promise.resolve() },
  downloads: {},
};

vm.runInContext(source, vm.createContext({
  chrome: chromeStub, console, Promise, setTimeout, clearTimeout, URL, URLSearchParams,
  fetch: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) }),
  Error, TypeError, RegExp, JSON, Object, Array, Map, Set, Number, String, Boolean,
  Date, Math, Intl, TextEncoder, TextDecoder, AbortController, queueMicrotask,
  Headers, Request, Response,
}), { filename: 'background.js' });

(async () => {
  // 1. The two commands exist with the documented keys.
  const commands = manifest.commands || {};
  ok(commands['toggle-playback']
     && commands['toggle-playback'].suggested_key.default === 'Alt+Shift+P',
     'play/pause is Alt+Shift+P');
  ok(commands['toggle-savezone']
     && commands['toggle-savezone'].suggested_key.default === 'Alt+Shift+M',
     'on/off is Alt+Shift+M');

  // 2. The worker listens and forwards to the active tab.
  ok(typeof onCommand === 'function', 'background.js listens for commands');
  await onCommand('toggle-playback');
  ok(sent.length === 1
     && sent[0].tabId === 7
     && sent[0].message.type === 'SHORTCUT'
     && sent[0].message.command === 'toggle-playback',
     'the play command reaches the active tab');

  sent.length = 0;
  await onCommand('toggle-savezone');
  ok(sent.length === 1 && sent[0].message.command === 'toggle-savezone',
     'the on/off command reaches the active tab');

  // 3. With no active tab, nothing is sent and nothing throws.
  chromeStub.tabs.query = async () => [];
  sent.length = 0;
  await onCommand('toggle-playback');
  ok(sent.length === 0, 'no active tab means no message');

  // 4. The page runs the same actions as the buttons.
  ok(/message\.type === 'SHORTCUT'/.test(contentSrc), 'content.js handles SHORTCUT');
  ok(/toggle-playback/.test(contentSrc) && /toggle-savezone/.test(contentSrc),
     'both commands have a branch');
  ok(/ytap-native-toggle/.test(contentSrc), 'the on/off shortcut uses the page toggle');

  // 5. Both READMEs name the keys.
  ok(/Alt\+Shift\+P/.test(readmeEn) && /Alt\+Shift\+M/.test(readmeEn),
     'the English README lists the shortcuts');
  ok(/Alt\+Shift\+P/.test(readmeAr) && /Alt\+Shift\+M/.test(readmeAr),
     'the Arabic README lists the shortcuts');

  if (process.exitCode) console.log('FAILED');
  else console.log(`ok ${pass} checks`);
})();
