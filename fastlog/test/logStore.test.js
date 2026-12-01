const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  createLogId,
  formatLogId,
  sanitizeSummary,
  saveLog,
  listLogs,
  referenceFor,
  parseLogReference,
  resolveLogDirectory,
  findLog
} = require('../dist/logStore');

async function createTempWorkspace() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'fastlog-test-'));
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
    '20261129-230405-first.log',
    '20261129-230405-2-second.log'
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

