// Behaviour tests for the inline script in index.html, using a minimal
// DOM stub. No dependencies and no browser needed:
//   node tests/test-index.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const match = html.match(/<script>([\s\S]*?)<\/script>/);
assert(match, 'no inline <script> found in index.html');
const js = match[1];

// --- minimal DOM stub ---
const documentStub = {
  activeElement: null,
  listeners: {},
  getElementById: (id) => els[id],
  addEventListener(type, fn) { this.listeners[type] = fn; },
};

function makeEl(id) {
  return {
    id,
    textContent: '',
    hidden: false,
    inert: false,
    listeners: {},
    focus() { documentStub.activeElement = this; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    click(target) {
      if (this.listeners.click) this.listeners.click({ target: target || this });
    },
  };
}

const ids = ['gameTitle', 'scoreValue', 'timeValue', 'messageText', 'menuOverlay',
  'menuButton', 'resumeButton', 'restartButton', 'menuRestartButton', 'gameContainer'];
const els = {};
ids.forEach((id) => { els[id] = makeEl(id); });
// Initial page state, as in the HTML markup.
els.gameTitle.textContent = 'GAME OVER';
els.scoreValue.textContent = '9,250';
els.timeValue.textContent = '2:45';
els.menuOverlay.hidden = true;

let intervalCb = null;
let intervalMs = null;
let nextTimerId = 0;
const cleared = [];

const sandbox = {
  document: documentStub,
  setInterval: (cb, ms) => { intervalCb = cb; intervalMs = ms; return ++nextTimerId; },
  clearInterval: (id) => { cleared.push(id); intervalCb = null; },
  Math,
  String,
  console,
};
vm.createContext(sandbox);
vm.runInContext(js, sandbox);

function keydown(event) {
  documentStub.listeners.keydown(Object.assign({ preventDefault() {} }, event));
}

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
  console.log('ok -', name);
}

check('initial state untouched before any click', () => {
  assert.strictEqual(els.gameTitle.textContent, 'GAME OVER');
  assert.strictEqual(els.menuOverlay.hidden, true);
  assert.strictEqual(intervalCb, null);
});

check('menu before any run: closing it does not start a timer', () => {
  els.menuButton.click();
  assert.strictEqual(els.menuOverlay.hidden, false);
  assert.strictEqual(documentStub.activeElement, els.resumeButton);
  els.resumeButton.click();
  assert.strictEqual(els.menuOverlay.hidden, true);
  assert.strictEqual(intervalCb, null, 'no run was live, so nothing to resume');
});

check('restart resets stats, starts the timer, updates title + message', () => {
  els.restartButton.click();
  assert.strictEqual(els.gameTitle.textContent, 'NEW RUN');
  assert.strictEqual(els.scoreValue.textContent, '0');
  assert.strictEqual(els.timeValue.textContent, '0:00');
  assert.ok(els.messageText.textContent.includes('New run started'));
  assert.strictEqual(intervalMs, 1000);
  assert.ok(intervalCb, 'interval callback registered');
});

check('ticks advance time and score', () => {
  intervalCb();
  assert.strictEqual(els.timeValue.textContent, '0:01');
  assert.ok(parseInt(els.scoreValue.textContent.replace(/,/g, ''), 10) >= 5);
  for (let i = 0; i < 59; i++) intervalCb();
  assert.strictEqual(els.timeValue.textContent, '1:00');
});

check('opening the menu pauses the run', () => {
  els.menuButton.click();
  assert.strictEqual(els.menuOverlay.hidden, false);
  assert.strictEqual(intervalCb, null, 'timer cleared while menu is open');
  assert.strictEqual(els.gameContainer.inert, true, 'background is inert');
  assert.strictEqual(els.timeValue.textContent, '1:00', 'time frozen at pause');
});

check('Tab is trapped inside the menu (both directions)', () => {
  assert.strictEqual(documentStub.activeElement, els.resumeButton);
  keydown({ key: 'Tab' });
  assert.strictEqual(documentStub.activeElement, els.menuRestartButton);
  keydown({ key: 'Tab' });
  assert.strictEqual(documentStub.activeElement, els.resumeButton, 'wraps to first');
  keydown({ key: 'Tab', shiftKey: true });
  assert.strictEqual(documentStub.activeElement, els.menuRestartButton, 'shift wraps to last');
});

check('Resume closes the menu and resumes the same run', () => {
  els.resumeButton.click();
  assert.strictEqual(els.menuOverlay.hidden, true);
  assert.strictEqual(els.gameContainer.inert, false);
  assert.strictEqual(documentStub.activeElement, els.menuButton);
  assert.ok(intervalCb, 'timer restarted on resume');
  intervalCb();
  assert.strictEqual(els.timeValue.textContent, '1:01', 'continues, not reset');
});

check('Esc closes the menu and resumes the run', () => {
  els.menuButton.click();
  assert.strictEqual(intervalCb, null);
  keydown({ key: 'Escape' });
  assert.strictEqual(els.menuOverlay.hidden, true);
  assert.ok(intervalCb, 'timer restarted after Esc');
});

check('Esc with the menu already closed is a no-op', () => {
  keydown({ key: 'Escape' });
  assert.strictEqual(els.menuOverlay.hidden, true);
  assert.ok(intervalCb, 'run keeps going');
});

check('backdrop click closes + resumes; panel click does not', () => {
  els.menuButton.click();
  els.menuOverlay.click(els.resumeButton); // click bubbling from inside panel
  assert.strictEqual(els.menuOverlay.hidden, false, 'panel click keeps menu open');
  els.menuOverlay.click(els.menuOverlay); // the dimmed backdrop itself
  assert.strictEqual(els.menuOverlay.hidden, true);
  assert.ok(intervalCb, 'timer restarted after backdrop close');
});

check('Restart Run from the menu starts fresh, exactly one timer', () => {
  els.menuButton.click();
  assert.strictEqual(intervalCb, null, 'paused in menu');
  els.menuRestartButton.click();
  assert.strictEqual(els.menuOverlay.hidden, true);
  assert.strictEqual(els.gameContainer.inert, false);
  assert.strictEqual(els.scoreValue.textContent, '0');
  assert.strictEqual(els.timeValue.textContent, '0:00');
  assert.ok(intervalCb, 'new timer running');
  intervalCb();
  assert.strictEqual(els.timeValue.textContent, '0:01', 'single timer, no double tick');
});

check('restarting mid-run clears the old timer first', () => {
  const before = cleared.length;
  els.restartButton.click();
  assert.strictEqual(cleared.length, before + 1, 'old interval cleared');
  assert.strictEqual(els.timeValue.textContent, '0:00');
  for (let i = 0; i < 61; i++) intervalCb();
  assert.strictEqual(els.timeValue.textContent, '1:01');
});

console.log(`\nAll ${checks} behaviour checks passed.`);
