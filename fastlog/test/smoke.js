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
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'fastlog-cli-'));
  await saveLog(path.join(workspace, 'logs'), '蓝牙重连失败', '2026-11-29 line\r\nraw tail');
  const recent = JSON.parse((await execute('node', [path.join(__dirname, '..', 'cli', 'fastlog.js'), 'recent', '10', '--workspace', workspace])).stdout);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].summary, '蓝牙重连失败');
  assert.equal(recent[0].reference, '日志：logs/' + recent[0].id + '-蓝牙重连失败.log');
  const content = await fs.readFile(recent[0].path, 'utf8');
  assert.equal(content, '2026-11-29 line\r\nraw tail');
  const found = await execute('node', [path.join(__dirname, '..', 'cli', 'fastlog.js'), 'find', recent[0].reference, '--workspace', workspace]);
  assert.equal(found.stdout.trim(), recent[0].path);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
