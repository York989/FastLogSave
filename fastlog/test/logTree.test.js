const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function createHarness(context) {
  const watchers = [];
  const scans = [];
  const messages = [];
  const timers = new Map();
  let nextTimer = 0;
  let directory = 'A';

  context.mock.method(global, 'setTimeout', callback => {
    const id = ++nextTimer;
    timers.set(id, callback);
    return id;
  });
  context.mock.method(global, 'clearTimeout', id => timers.delete(id));

  class EventEmitter {
    constructor() {
      this.count = 0;
      this.event = () => {};
    }
    fire() { this.count++; }
    dispose() { this.disposed = true; }
  }
  class TreeItem {
    constructor(label) { this.label = label; }
  }
  const vscode = {
    EventEmitter,
    TreeItem,
    TreeItemCollapsibleState: { None: 0 },
    MarkdownString: class { constructor(value) { this.value = value; } },
    Uri: { file: value => value },
    RelativePattern: class { constructor(base, pattern) { this.base = base; this.pattern = pattern; } },
    window: { setStatusBarMessage: message => messages.push(message) },
    workspace: {
      createFileSystemWatcher(pattern, ignoreCreate, ignoreChange, ignoreDelete) {
        const watcher = {
          pattern, ignoreCreate, ignoreChange, ignoreDelete,
          onDidCreate(callback) { this.create = callback; },
          onDidDelete(callback) { this.delete = callback; },
          dispose() { this.disposed = true; }
        };
        watchers.push(watcher);
        return watcher;
      }
    }
  };
  const store = {
    listLogs(value, signal) {
      return new Promise((resolve, reject) => scans.push({ directory: value, signal, resolve, reject }));
    },
    formatLogId: value => value,
    relativeToWorkspace: value => value
  };
  const originalLoad = Module._load;
  const treePath = require.resolve('../dist/logTree');
  delete require.cache[treePath];
  Module._load = function (request, parent, isMain) {
    if (request === 'vscode') return vscode;
    if (request === './logStore' && parent?.filename === treePath) return store;
    return originalLoad.call(this, request, parent, isMain);
  };
  let LogTreeProvider;
  try {
    ({ LogTreeProvider } = require(treePath));
  } finally {
    Module._load = originalLoad;
    delete require.cache[treePath];
  }
  const provider = new LogTreeProvider(() => directory, () => 'workspace');
  const log = summary => ({ id: '', summary, filePath: `${summary}.log`, fileName: `${summary}.log` });
  return {
    provider, watchers, scans, messages, timers, log,
    setDirectory(value) { directory = value; },
    flushTimers() {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach(callback => callback());
    }
  };
}

test('refresh and watcher events retain displayed logs and serialize rescans', async context => {
  const harness = createHarness(context);
  const { provider, watchers, scans, log } = harness;
  const initial = provider.refresh();
  await Promise.resolve();
  scans[0].resolve([log('initial')]);
  await initial;

  const refresh = provider.refresh();
  await Promise.resolve();
  const repeated = provider.refresh();
  assert.equal(watchers[0].ignoreCreate, false);
  assert.equal(watchers[0].ignoreChange, true, 'appending to a log must not trigger a rescan');
  assert.equal(watchers[0].ignoreDelete, false);
  watchers[0].create();
  watchers[0].delete();
  assert.equal(harness.timers.size, 1);
  harness.flushTimers();
  assert.equal(scans.length, 2);
  assert.equal(provider.getChildren()[0].label, 'initial');
  assert.equal(watchers.length, 1);

  scans[1].resolve([log('intermediate')]);
  await Promise.resolve();
  assert.equal(scans.length, 3);
  assert.equal(provider.getChildren()[0].label, 'intermediate');
  scans[2].resolve([log('latest')]);
  await Promise.all([refresh, repeated]);
  assert.equal(provider.getChildren()[0].label, 'latest');
  assert.equal(watchers.length, 1);
  provider.dispose();
});

test('switching directories rejects stale results, including when switching back', async context => {
  const harness = createHarness(context);
  const { provider, watchers, scans, log } = harness;
  const first = provider.refresh();
  await Promise.resolve();
  harness.setDirectory('B');
  const second = provider.refresh();
  assert.equal(scans[0].signal.aborted, true);
  await Promise.resolve();
  assert.equal(watchers[0].disposed, true);
  scans[1].resolve([log('B')]);
  await second;
  assert.equal(provider.getChildren()[0].label, 'B');

  harness.setDirectory('A');
  const third = provider.refresh();
  assert.deepEqual(provider.getChildren(), []);
  assert.equal(scans.length, 2);
  scans[0].resolve([log('stale A')]);
  await Promise.resolve();
  assert.deepEqual(provider.getChildren(), []);
  assert.equal(scans.length, 3);
  scans[2].resolve([log('fresh A')]);
  await Promise.all([first, third]);
  assert.equal(provider.getChildren()[0].label, 'fresh A');
  watchers[0].create();
  assert.equal(harness.timers.size, 0);
  provider.dispose();
});

test('late results from an old directory cannot replace the current list', async context => {
  const harness = createHarness(context);
  const { provider, scans, log } = harness;
  const first = provider.refresh();
  await Promise.resolve();
  harness.setDirectory('B');
  const second = provider.refresh();
  await Promise.resolve();
  scans[1].resolve([log('current')]);
  await second;
  const events = provider._onDidChangeTreeData.count;
  scans[0].resolve([log('stale')]);
  await first;
  assert.equal(provider.getChildren()[0].label, 'current');
  assert.equal(provider._onDidChangeTreeData.count, events);
  harness.setDirectory(undefined);
  await provider.refresh();
  assert.deepEqual(provider.getChildren(), []);
  provider.dispose();
});

test('a successful scan cannot update a disposed provider', async context => {
  const harness = createHarness(context);
  const { provider, scans, log } = harness;
  const refresh = provider.refresh();
  await Promise.resolve();
  const events = provider._onDidChangeTreeData.count;
  provider.dispose();
  assert.equal(scans[0].signal.aborted, true);
  scans[0].resolve([log('late')]);
  await refresh;
  assert.deepEqual(provider.getChildren(), []);
  assert.equal(provider._onDidChangeTreeData.count, events);
});

test('disposed providers ignore pending results, errors, events and refreshes', async context => {
  const harness = createHarness(context);
  const { provider, watchers, scans, messages } = harness;
  const first = provider.refresh();
  await Promise.resolve();
  const events = provider._onDidChangeTreeData.count;
  provider.dispose();
  scans[0].reject(new Error('late error'));
  await first;
  watchers[0].delete();
  await provider.refresh();
  assert.equal(provider._onDidChangeTreeData.count, events);
  assert.deepEqual(provider.getChildren(), []);
  assert.deepEqual(messages, []);
  assert.equal(harness.timers.size, 0);
  assert.equal(scans.length, 1);
  assert.equal(watchers[0].disposed, true);
});

test('a local save and its watcher event schedule just one refresh of the visible directory', async context => {
  const harness = createHarness(context);
  const { provider, scans, watchers, timers, log } = harness;
  const initial = provider.refresh();
  await Promise.resolve();
  scans[0].resolve([]);
  await initial;
  provider.saved({ ...log('other'), filePath: 'B/other.log' });
  assert.equal(timers.size, 0);
  provider.saved({ ...log('current'), filePath: 'A/current.log' });
  assert.equal(timers.size, 1);
  watchers[0].create();
  assert.equal(timers.size, 1);
  harness.flushTimers();
  await Promise.resolve();
  scans[1].resolve([log('current')]);
  await Promise.resolve();
  assert.equal(provider.getChildren()[0].label, 'current');
  harness.setDirectory(undefined);
  await provider.refresh();
  provider.saved({ ...log('hidden'), filePath: 'A/hidden.log' });
  assert.equal(timers.size, 0);
  assert.equal(watchers[0].disposed, true);
  provider.dispose();
});
