const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

async function waitFor(predicate, timeoutMs, description) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) {
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

exports.run = async function run() {
  const extension = vscode.extensions.getExtension('local.fastlog-workspace');
  assert.ok(extension, 'extension should be registered');
  await extension.activate();

  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'fastlog-integration-'));
  const uri = vscode.Uri.file(workspace);
  const existingCount = vscode.workspace.workspaceFolders?.length ?? 0;
  assert.ok(await vscode.workspace.updateWorkspaceFolders(0, existingCount, { uri }));
  await waitFor(
    () => vscode.workspace.workspaceFolders?.length === 1,
    3000,
    'test workspace to become the only folder'
  );

  const expectedContent = 'clipboard line 1\nclipboard line 2';
  await vscode.env.clipboard.writeText(expectedContent);
  const log = await vscode.commands.executeCommand('fastlog._saveClipboard', '剪贴板集成测试');
  assert.ok(log, 'save command should resolve with the saved log');
  assert.equal(await fs.readFile(log.filePath, 'utf8'), expectedContent);

  const files = await fs.readdir(path.join(workspace, 'logs'));
  assert.deepEqual(files, [log.fileName], 'one save must write exactly one log file');

  const reference = await vscode.commands.executeCommand('fastlog.copyReference', log);
  assert.match(reference, /^日志：logs\/\d{8}-\d{6}.*\.log$/);

  await vscode.commands.executeCommand('fastlog.open', vscode.Uri.file(log.filePath));
  assert.equal(
    vscode.window.activeTextEditor?.document.uri.fsPath.toLowerCase(),
    log.filePath.toLowerCase()
  );

  console.log(`integration passed: ${log.fileName}`);
};
