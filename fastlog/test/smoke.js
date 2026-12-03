'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { saveLog } = require('../dist/logStore');

const execute = promisify(execFile);

async function main() {
  const root = await fs.realpath(os.tmpdir());
  const workspace = await fs.mkdtemp(path.join(root, 'fastlog-cli-'));
  try {
    await verify(workspace);
  } finally {
    const resolved = await fs.realpath(workspace);
    if (path.dirname(resolved) === root && path.basename(resolved).startsWith('fastlog-cli-')) {
      await fs.rm(resolved, { recursive: true, force: true });
    }
  }
}

async function verify(workspace) {
  const run = (...args) => execute(process.execPath, [path.join(__dirname, '..', 'cli', 'fastlog.js'), ...args, '--workspace', workspace]);
  await saveLog(path.join(workspace, 'logs'), '蓝牙重连失败', '2026-11-29 line\r\nraw tail');
  const recent = JSON.parse((await run('recent', '10')).stdout);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].summary, '蓝牙重连失败');
  assert.equal(recent[0].reference, '日志：logs/' + recent[0].id + '-蓝牙重连失败.log');
  const content = await fs.readFile(recent[0].path, 'utf8');
  assert.equal(content, '2026-11-29 line\r\nraw tail');
  const found = await run('find', recent[0].reference);
  assert.equal(found.stdout.trim(), recent[0].path);
  await fs.mkdir(path.join(workspace, '.vscode'));
  await fs.writeFile(path.join(workspace, '.vscode', 'settings.json'), '{');
  const direct = await run('find', recent[0].reference);
  assert.equal(direct.stdout.trim(), recent[0].path, 'an exact reference must not require readable directory settings');
  await assert.rejects(
    run('recent'),
    error => error.code === 1 && error.stderr.includes('settings.json')
  );
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
