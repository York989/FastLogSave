const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { downloadAndUnzipVSCode, runTests } = require('@vscode/test-electron');

async function main() {
  if (process.env.FASTLOG_TEST_ISOLATED_DISPLAY === '1'
      && (process.platform !== 'linux' || !process.env.DISPLAY)) {
    throw new Error('Native clipboard testing requires Linux and an isolated DISPLAY.');
  }
  const executable = process.env.VSCODE_EXECUTABLE_PATH || await downloadAndUnzipVSCode('1.96.4');
  if (!path.isAbsolute(executable)) {
    throw new Error('VSCODE_EXECUTABLE_PATH must be an absolute path.');
  }
  await fs.access(executable);

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fastlog-integration-'));
  try {
    const workspace = path.join(root, 'workspace');
    await fs.mkdir(workspace);
    const timeout = setTimeout(() => {
      console.error('Integration runner timed out; stopping VS Code.');
      process.emit('SIGINT');
      setTimeout(() => process.emit('SIGINT'), 5000).unref();
    }, 120000);
    try {
      await runTests({
        vscodeExecutablePath: executable,
        extensionDevelopmentPath: path.resolve(__dirname, '..', '..'),
        extensionTestsPath: path.join(__dirname, 'extension.test.js'),
        extensionTestsEnv: { FASTLOG_TEST_WORKSPACE: workspace },
        launchArgs: [
          workspace,
          '--disable-extensions',
          `--user-data-dir=${path.join(root, 'profile')}`,
          `--extensions-dir=${path.join(root, 'extensions')}`
        ]
      });
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    const resolvedRoot = path.resolve(root);
    if (path.dirname(resolvedRoot) !== path.resolve(os.tmpdir())
        || !path.basename(resolvedRoot).startsWith('fastlog-integration-')) {
      throw new Error(`Refusing to remove unexpected temporary directory: ${resolvedRoot}`);
    }
    await fs.rm(resolvedRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
