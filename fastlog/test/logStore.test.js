const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  createLogId,
  formatLogId,
  sanitizeSummary,
  parseLogFileName,
  saveLog,
  listLogs,
  referenceFor,
  parseLogReference,
  resolveLogDirectory,
  findLog
} = require('../dist/logStore');

async function createTempWorkspace() {
  const root = await fs.realpath(os.tmpdir());
  const workspace = await fs.mkdtemp(path.join(root, 'fastlog-test-'));
  test.after(async () => {
    if (path.dirname(await fs.realpath(workspace)) === root && path.basename(workspace).startsWith('fastlog-test-')) {
      await fs.rm(workspace, { recursive: true, force: true });
    }
  });
  return workspace;
}

function fixedDate() {
  return new Date(2026, 10, 29, 23, 4, 5);
}

test('createLogId formats a local date to yyyyMMdd-HHmmss', () => {
  assert.equal(createLogId(fixedDate()), '20261129-230405');
});

test('formatLogId displays hours, minutes, and seconds in order', () => {
  assert.equal(formatLogId('20261129-230405'), '2026-11-29 23:04:05');
  assert.equal(formatLogId(''), '');
});

test('sanitizeSummary keeps Chinese and makes file-safe summaries', () => {
  assert.equal(sanitizeSummary('  蓝牙   连接失败\t'), '蓝牙 连接失败');
  assert.equal(sanitizeSummary('a<b>:"/\\|?*\u0000b'), 'a-b---------b');
  assert.equal(sanitizeSummary('   '), '未命名日志');
});

test('sanitizeSummary avoids reserved Windows names and trailing periods', () => {
  assert.equal(sanitizeSummary('CON'), '日志-CON');
  assert.equal(sanitizeSummary('aux.'), '日志-aux');
  assert.equal(sanitizeSummary('com1 '), '日志-com1');
  assert.equal(sanitizeSummary('summary.'), 'summary');
});

test('saveLog writes content verbatim and creates nested directories', async () => {
  const workspace = await createTempWorkspace();
  const logDirectory = path.join(workspace, 'nested', 'logs');
  const content = 'first line\r\n  spaced line  \r\nlast line without final newline';

  const saved = await saveLog(logDirectory, '原始 内容', content, fixedDate());

  assert.deepEqual(saved, {
    id: '20261129-230405',
    summary: '原始 内容',
    filePath: path.join(logDirectory, '20261129-230405-原始 内容.log'),
    fileName: '20261129-230405-原始 内容.log'
  });
  assert.equal(await fs.readFile(saved.filePath, 'utf8'), content);
});

test('saveLog uses a suffix for same-second saves and keeps the first file unchanged', async () => {
  const workspace = await createTempWorkspace();
  const logDirectory = path.join(workspace, 'logs');
  const now = fixedDate();

  const first = await saveLog(logDirectory, 'first', 'first content', now);
  const second = await saveLog(logDirectory, 'second', 'second content', now);

  assert.equal(first.fileName, '20261129-230405-first.log');
  assert.equal(second.fileName, '20261129-230405-2-second.log');
  assert.equal(first.id, second.id);
  assert.equal(await fs.readFile(first.filePath, 'utf8'), 'first content');
  assert.equal(await fs.readFile(second.filePath, 'utf8'), 'second content');
});

test('saving at the workspace root never reads descendants, even when they contain logs', async context => {
  const workspace = await createTempWorkspace();
  const historicalDirectory = path.join(workspace, 'history');
  await fs.mkdir(historicalDirectory);
  await fs.writeFile(path.join(historicalDirectory, '20261129-230405-archived.log'), 'old');
  const readDirectory = fs.readdir.bind(fs);
  const visited = [];
  context.mock.method(fs, 'readdir', async (directory, options) => {
    visited.push(directory);
    assert.equal(directory, workspace, 'saving should not crawl the workspace');
    return readDirectory(directory, options);
  });
  const saved = await saveLog(workspace, 'now', 'new', fixedDate());
  assert.equal(saved.fileName, '20261129-230405-now.log');
  assert.ok(visited.length <= 1);
});

test('an empty summary uses the first nonblank line without changing clipboard bytes', async () => {
  const workspace = await createTempWorkspace();
  const body = '\r\n \t \r\n  404-error  \r\n' + '设备断开，是预期吗？\r\n'.repeat(20000);
  const saved = await saveLog(workspace, ' \t', body, fixedDate());
  assert.equal(saved.summary, '404-error');
  assert.equal(parseLogFileName(saved.fileName).summary, saved.summary);
  assert.deepEqual(await fs.readFile(saved.filePath), Buffer.from(body));
});

test('a long Unicode summary fits a portable file name and preserves complete code points', async () => {
  const workspace = await createTempWorkspace();
  const summary = '日志'.repeat(38) + '🐝'.repeat(20);
  const saved = await saveLog(workspace, summary, 'payload', fixedDate());
  assert.ok(Buffer.byteLength(saved.fileName, 'utf8') <= 255);
  assert.ok(summary.startsWith(saved.summary));
  assert.equal(Buffer.from(saved.summary).toString('utf8'), saved.summary);
  assert.equal(parseLogFileName(saved.fileName).summary, saved.summary);
});

test('concurrent writes in the same second get separate slots and skip occupied suffixes', async () => {
  const workspace = await createTempWorkspace();
  await fs.writeFile(path.join(workspace, '20261129-230405-existing.log'), 'kept');
  await fs.writeFile(path.join(workspace, '20261129-230405-3-previous.log'), 'also kept');
  const entries = await Promise.all(['first', 'second', 'third'].map(summary =>
    saveLog(workspace, summary, summary, fixedDate())));
  const slots = entries.map(log => Number(log.fileName.split('-')[2]));
  assert.deepEqual([...slots].sort((left, right) => left - right), [2, 4, 5]);
  for (const entry of entries) {
    assert.equal(await fs.readFile(entry.filePath, 'utf8'), entry.summary);
  }
  assert.equal(await fs.readFile(path.join(workspace, '20261129-230405-existing.log'), 'utf8'), 'kept');
});

test('an incomplete write does not leave a log or block the next save', async context => {
  const workspace = await createTempWorkspace();
  const open = fs.open.bind(fs);
  const stub = context.mock.method(fs, 'open', async (...args) => {
    const handle = await open(...args);
    const write = handle.writeFile.bind(handle);
    handle.writeFile = async () => {
      await write('partial');
      throw new Error('disk full');
    };
    return handle;
  });
  await assert.rejects(saveLog(workspace, 'retry', 'first', fixedDate()), /disk full/);
  stub.mock.restore();
  assert.deepEqual(await fs.readdir(workspace), []);
  const saved = await saveLog(workspace, 'retry', 'second', fixedDate());
  assert.equal(saved.fileName, '20261129-230405-retry.log');
  assert.equal(await fs.readFile(saved.filePath, 'utf8'), 'second');
});

test('listLogs recursively lists logs, ignores other files, and sorts newest first', async () => {
  const workspace = await createTempWorkspace();
  const logDirectory = path.join(workspace, 'logs');
  await fs.mkdir(path.join(logDirectory, 'old', 'deep'), { recursive: true });
  await fs.writeFile(path.join(logDirectory, '20261129-230402-old.log'), 'old');
  await fs.writeFile(path.join(logDirectory, 'notes.txt'), 'ignored');
  await fs.writeFile(path.join(logDirectory, '20261129-230405-new.log'), 'new');
  await fs.writeFile(path.join(logDirectory, 'old', 'deep', '20261129-230403-deep.log'), 'deep');
  await fs.writeFile(path.join(logDirectory, 'bad-name.log'), 'invalid');

  const logs = await listLogs(logDirectory);

  assert.deepEqual(logs.map(log => log.fileName), [
    '20261129-230405-new.log',
    '20261129-230403-deep.log',
    '20261129-230402-old.log',
    'bad-name.log'
  ]);
  const invalidLog = logs.find(log => log.fileName === 'bad-name.log');
  assert.equal(invalidLog.id, '');
  assert.equal(invalidLog.summary, 'bad-name.log');
});

test('listLogs returns no logs when the directory does not exist', async () => {
  const workspace = await createTempWorkspace();

  assert.deepEqual(await listLogs(path.join(workspace, 'missing')), []);
});

test('listLogs orders timestamps and numeric same-second serials newest first', async () => {
  const workspace = await createTempWorkspace();
  const names = [
    '20261129-230404-99-older.log',
    '20261129-230405-first.log',
    '20261129-230405-2-second.log',
    '20261129-230405-3-third.log',
    '20261129-230405-10-tenth.log',
    '20261129-230406-1-404-error.log',
    'manual.log'
  ];
  await Promise.all(names.map(name => fs.writeFile(path.join(workspace, name), 'log')));
  const logs = await listLogs(workspace);
  assert.deepEqual(logs.map(log => log.fileName), [names[5], names[4], names[3], names[2], names[1], names[0], names[6]]);
  assert.equal(logs[0].summary, '404-error');
});

test('same-second lookup treats implicit and explicit first serials consistently', async () => {
  const workspace = await createTempWorkspace();
  await fs.writeFile(path.join(workspace, '20261129-230405-1-404-error.LOG'), 'first');
  const second = await saveLog(workspace, 'next', 'second', fixedDate());
  assert.equal(second.fileName, '20261129-230405-2-next.log');
  const logs = await listLogs(workspace);
  assert.deepEqual(findLog(logs, '20261129-230405-1').map(log => log.summary), ['404-error']);
  assert.deepEqual(findLog(logs, '20261129-230405-2'), [second]);
});

test('ID, file name and path queries do not match unrelated summaries or partial paths', async () => {
  const workspace = await createTempWorkspace();
  const saved = await saveLog(path.join(workspace, 'otherlogs'), 'replay-20261127-080000', 'data', fixedDate());
  const logs = await listLogs(workspace);
  for (const query of ['20261127', '20261127-080000', 'replay-20261127-080000.log', '日志：logs/' + saved.fileName]) {
    assert.deepEqual(findLog(logs, query), [], query);
  }
  for (const query of ['20261129-230405-1', '20261129-2304', 'REPLAY', saved.fileName, '日志：otherlogs/' + saved.fileName]) {
    assert.deepEqual(findLog(logs, query), [saved], query);
  }
});

test('indexing skips tooling directories unless one is explicitly selected as the root', async () => {
  const workspace = await createTempWorkspace();
  for (const name of ['.git', 'node_modules', '.vscode-test', 'service']) {
    const directory = path.join(workspace, name);
    await fs.mkdir(directory);
    await fs.writeFile(path.join(directory, name + '.log'), 'text');
  }
  assert.deepEqual((await listLogs(workspace)).map(log => log.fileName), ['service.log']);
  const selected = await listLogs(path.join(workspace, 'node_modules'));
  assert.deepEqual(selected.map(log => log.fileName), ['node_modules.log']);
});

test('a cancelled index stops before opening the next directory', async context => {
  const workspace = await createTempWorkspace();
  await fs.mkdir(path.join(workspace, 'later'));
  const controller = new AbortController();
  const original = fs.readdir.bind(fs);
  const reads = [];
  context.mock.method(fs, 'readdir', async (...args) => {
    reads.push(args[0]);
    const result = await original(...args);
    controller.abort();
    return result;
  });
  await assert.rejects(listLogs(workspace, controller.signal), { name: 'AbortError' });
  assert.deepEqual(reads, [workspace]);
});

test('referenceFor uses a workspace-relative portable path or an absolute portable path', async () => {
  const workspace = await createTempWorkspace();
  const workspaceLog = path.join(workspace, 'logs', '20261129-230405-log.log');
  const externalWorkspace = await createTempWorkspace();
  const externalLog = path.join(externalWorkspace, '20261129-230405-external.log');

  assert.equal(referenceFor(workspaceLog, workspace), `日志：logs/20261129-230405-log.log`);
  assert.equal(
    referenceFor(externalLog, workspace),
    `日志：${toPortable(externalLog)}`
  );
});

function toPortable(filePath) {
  return filePath.split(path.sep).join('/');
}

test('parseLogReference accepts Chinese and English colons', () => {
  assert.equal(parseLogReference('日志：logs/a.log'), 'logs/a.log');
  assert.equal(parseLogReference('日志: logs/a.log'), 'logs/a.log');
  assert.equal(parseLogReference('日志：'), undefined);
});

test('resolveLogDirectory resolves defaults, relative paths, and absolute paths', () => {
  const workspace = path.resolve('workspace', 'project');
  const absoluteDirectory = path.resolve('external', 'logs');

  assert.equal(resolveLogDirectory(workspace), path.resolve(workspace, 'logs'));
  assert.equal(resolveLogDirectory(workspace, 'reports/2026'), path.resolve(workspace, 'reports/2026'));
  assert.equal(resolveLogDirectory(workspace, absoluteDirectory), absoluteDirectory);
  if (process.platform === 'win32') {
    assert.equal(resolveLogDirectory(workspace, 'D:\\external\\logs'), path.normalize('D:\\external\\logs'));
  }
  assert.equal(resolveLogDirectory(workspace, '.'), path.resolve(workspace));
  assert.equal(resolveLogDirectory(undefined), undefined);
});

test('saveLog writes into a configured nested directory and listLogs finds it', async () => {
  const workspace = await createTempWorkspace();
  const logDirectory = resolveLogDirectory(workspace, 'device-logs/ble');

  const saved = await saveLog(logDirectory, '自定义目录', 'nested content', fixedDate());
  const logs = await listLogs(logDirectory);

  assert.equal(saved.filePath, path.join(workspace, 'device-logs', 'ble', saved.fileName));
  assert.deepEqual(logs.map(log => log.fileName), [saved.fileName]);
  assert.equal(await fs.readFile(saved.filePath, 'utf8'), 'nested content');
});

test('findLog returns an exact unique ID match', async () => {
  const workspace = await createTempWorkspace();
  const logDirectory = path.join(workspace, 'logs');
  await saveLog(logDirectory, 'unique', 'content', fixedDate());
  const logs = await listLogs(logDirectory);

  assert.deepEqual(findLog(logs, '20261129-230405').map(log => log.fileName), [
    '20261129-230405-unique.log'
  ]);
});

test('findLog returns every log saved in the same second', async () => {
  const workspace = await createTempWorkspace();
  const logDirectory = path.join(workspace, 'logs');
  await saveLog(logDirectory, 'first', 'first', fixedDate());
  await saveLog(logDirectory, 'second', 'second', fixedDate());
  const logs = await listLogs(logDirectory);

  assert.deepEqual(findLog(logs, '20261129-230405').map(log => log.fileName), [
    '20261129-230405-2-second.log',
    '20261129-230405-first.log'
  ]);
});

test('findLog matches file names, ID with serial, and log references', async () => {
  const workspace = await createTempWorkspace();
  const logDirectory = path.join(workspace, 'logs');
  await saveLog(logDirectory, 'first', 'first', fixedDate());
  await saveLog(logDirectory, 'second', 'second', fixedDate());
  const logs = await listLogs(logDirectory);

  assert.equal(findLog(logs, '20261129-230405-2-second.log').length, 1);
  assert.equal(findLog(logs, '日志：logs/20261129-230405-2-second.log').length, 1);
  assert.equal(findLog(logs, `日志：${toPortable(logDirectory)}/20261129-230405-first.log`).length, 1);
  assert.deepEqual(findLog(logs, 'no-such-log'), []);
});

