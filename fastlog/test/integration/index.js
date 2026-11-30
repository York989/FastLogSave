const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { runTests } = require('@vscode/test-electron');

async function main() {
  const extensionDevelopmentPath = path.resolve(__dirname, '..', '..');
  const extensionTestsPath = path.resolve(__dirname, 'extension.test.js');
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fastlog-vscode-test-'));

  await runTests({
    extensionDevelopmentPath,
    extensionTestsPath,
    launchArgs: [extensionDevelopmentPath, '--disable-extensions', '--user-data-dir', userDataDir]
  });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
