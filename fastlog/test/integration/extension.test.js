const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');
const manifest = require('../../package.json');

function comparablePath(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function deadline(promise, description, timeoutMs = 8000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out: ${description}`)), timeoutMs);
    })
  ]).finally(() => clearTimeout(timer));
}

async function saveThroughInput(content, cancel = false) {
  await vscode.env.clipboard.writeText(content);
  assert.equal(await vscode.env.clipboard.readText(), content, 'clipboard must preserve the fixture');
  let settled = false;
  const saving = vscode.commands.executeCommand('fastlog.save');
  saving.then(() => { settled = true; }, () => { settled = true; });
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.equal(settled, false, 'save should be waiting for the input box');
  await vscode.commands.executeCommand(cancel
    ? 'workbench.action.closeQuickOpen'
    : 'workbench.action.acceptSelectedQuickOpenItem');
  return deadline(saving, cancel ? 'cancel input' : 'accept input');
}

async function runMultiRoot() {
  const roots = [process.env.FASTLOG_TEST_FIRST_ROOT, process.env.FASTLOG_TEST_SECOND_ROOT];
  assert.ok(roots.every(Boolean), 'runner must provide both workspace roots');
  assert.deepEqual(vscode.workspace.workspaceFolders?.map(folder => comparablePath(folder.uri.fsPath)),
    roots.map(comparablePath));

  const configFor = index => vscode.workspace.getConfiguration('fastlog', vscode.Uri.file(roots[index]));
  const configuredDirectories = () => roots.map((_, index) => configFor(index).get('logDirectory'));
  await configFor(0).update('logDirectory', 'first-logs', vscode.ConfigurationTarget.WorkspaceFolder);
  await configFor(1).update('logDirectory', 'second-logs', vscode.ConfigurationTarget.WorkspaceFolder);
  assert.deepEqual(configuredDirectories(), ['first-logs', 'second-logs']);

  const editors = await Promise.all(roots.map(async root => {
    const file = path.join(root, 'fixture.txt');
    await fs.writeFile(file, 'editor fixture\n');
    return vscode.workspace.openTextDocument(file);
  }));
  async function saveIn(index, directory, content) {
    await vscode.window.showTextDocument(editors[index], { preview: false });
    assert.equal(comparablePath(vscode.window.activeTextEditor.document.uri.fsPath),
      comparablePath(editors[index].uri.fsPath));
    const log = await vscode.commands.executeCommand('fastlog.save', `root ${index + 1}`, content);
    assert.ok(log, 'save should produce a log');
    assert.equal(comparablePath(path.dirname(log.filePath)), comparablePath(path.join(roots[index], directory)));
    assert.deepEqual(await fs.readFile(log.filePath), Buffer.from(content, 'utf8'));
  }

  await saveIn(0, 'first-logs', 'first root content\n');
  await saveIn(1, 'second-logs', 'second root content\n');
  await vscode.commands.executeCommand('fastlog.resetDirectory');
  assert.deepEqual(configuredDirectories(), ['first-logs', 'logs']);
  await saveIn(1, 'logs', 'second root after reset\n');
  await saveIn(0, 'first-logs', 'first root after second reset\n');
  console.log('Integration passed: multi-root editor selection, folder settings, reset and file bytes.');
}

exports.run = async function run() {
  const extension = vscode.extensions.getExtension(`${manifest.publisher}.${manifest.name}`);
  assert.ok(extension, 'extension should be registered');
  const nativeClipboard = process.env.FASTLOG_TEST_ISOLATED_DISPLAY === '1';
  await extension.activate();
  if (process.env.FASTLOG_TEST_SCENARIO === 'multi') {
    await runMultiRoot();
    return;
  }
  console.log(nativeClipboard
    ? 'Clipboard mode: native clipboard on caller-provided isolated DISPLAY.'
    : 'Clipboard mode: disabled; testing parameterized public commands.');

  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(workspace, 'runner must open the temporary workspace at startup');
  assert.equal(vscode.workspace.workspaceFolders.length, 1);
  assert.equal(comparablePath(workspace), comparablePath(process.env.FASTLOG_TEST_WORKSPACE));

  const content = '\r\n  \r\nfirst line\r\n中文 second line\nlast line\r\n';
  const log = nativeClipboard
    ? await saveThroughInput(content)
    : await vscode.commands.executeCommand('fastlog.save', 'integration summary', content);
  assert.ok(log, 'saving should produce a log');
  assert.equal(log.summary, nativeClipboard ? 'first line' : 'integration summary');
  assert.deepEqual(await fs.readFile(log.filePath), Buffer.from(content, 'utf8'));
  assert.deepEqual(await fs.readdir(path.join(workspace, 'logs')), [log.fileName]);

  await vscode.commands.executeCommand('fastlog.open', vscode.Uri.file(log.filePath));
  assert.equal(comparablePath(vscode.window.activeTextEditor?.document.uri.fsPath), comparablePath(log.filePath));

  if (nativeClipboard) {
    const reference = await vscode.commands.executeCommand('fastlog.copyReference', log);
    assert.equal(reference, `日志：logs/${log.fileName}`);
    assert.equal(await vscode.env.clipboard.readText(), reference);
    const copiedPath = await vscode.commands.executeCommand('fastlog.copyPath', log);
    assert.equal(copiedPath, log.filePath);
    assert.equal(await vscode.env.clipboard.readText(), log.filePath);

    const emptySummaryLog = await saveThroughInput('\n  \nempty summary\n');
    assert.ok(emptySummaryLog, 'empty summary should be accepted');
    assert.equal(emptySummaryLog.summary, 'empty summary');
    assert.deepEqual(await fs.readFile(emptySummaryLog.filePath), Buffer.from('\n  \nempty summary\n'));

    const beforeCancel = (await fs.readdir(path.join(workspace, 'logs'))).sort();
    const cancelled = await saveThroughInput('cancelled content\n', true);
    assert.equal(cancelled, undefined);
    assert.deepEqual((await fs.readdir(path.join(workspace, 'logs'))).sort(), beforeCancel);
  }

  const uri = vscode.Uri.file(workspace);
  const config = vscode.workspace.getConfiguration('fastlog', uri);
  await config.update('logDirectory', 'device-logs/ble', vscode.ConfigurationTarget.Workspace);
  const customContent = 'custom directory line\n';
  const customLog = nativeClipboard
    ? await saveThroughInput(customContent)
    : await vscode.commands.executeCommand('fastlog.save', 'custom directory', customContent);
  assert.ok(customLog, 'saving into the configured directory should produce a log');
  assert.equal(comparablePath(path.dirname(customLog.filePath)), comparablePath(path.join(workspace, 'device-logs', 'ble')));
  assert.deepEqual(await fs.readFile(customLog.filePath), Buffer.from(customContent));
  await config.update('logDirectory', undefined, vscode.ConfigurationTarget.Workspace);
  assert.equal(vscode.workspace.getConfiguration('fastlog', uri).get('logDirectory'), 'logs');

  console.log(nativeClipboard
    ? 'Integration passed: save input, cancellation, bytes, copies, open and custom directory.'
    : 'Integration passed: parameterized save, bytes, open and custom directory; UI and clipboard not tested.');
};
