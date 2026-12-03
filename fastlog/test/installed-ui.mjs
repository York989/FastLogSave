import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  accessSync, closeSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, readSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const usage = 'Usage (Linux / Node 22+): node installed-ui.mjs <package.vsix> [code] [xvfb-run]\n'
  + 'Executables default to PATH, or set FASTLOG_CODE and FASTLOG_XVFB_RUN. Requires Xvfb and xauth.';
const [, script, vsixArg, codeArg = process.env.FASTLOG_CODE || 'code',
  xvfbArg = process.env.FASTLOG_XVFB_RUN || 'xvfb-run'] = process.argv;
if (vsixArg === '--help') {
  console.log(usage);
  process.exit(0);
}
assert(process.platform === 'linux' && typeof WebSocket === 'function' && vsixArg, usage);
const vsix = resolve(vsixArg);
const launcher = executable(codeArg);
const code = existsSync(join(dirname(launcher), 'resources/app/out/cli.js'))
  ? launcher : executable(join(dirname(dirname(launcher)), basename(launcher)));
const cliPath = join(dirname(code), 'resources/app/out/cli.js');
const xvfbRun = executable(xvfbArg);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

const prepared = process.env.FASTLOG_UI_RUN;
if (!prepared) {
  const header = Buffer.alloc(4);
  const codeFd = openSync(code, 'r');
  try { readSync(codeFd, header, 0, header.length, 0); }
  finally { closeSync(codeFd); }
  assert(header.equals(Buffer.from('\x7fELF')), 'Specify the native Linux VS Code executable, not Windows/Remote Code');
  accessSync(cliPath, constants.R_OK);
  accessSync(vsix, constants.R_OK);
  const evidence = mkdtempSync('/tmp/fastlog-ui-evidence-');
  const root = mkdtempSync('/tmp/fastlog-ui-run-');
  const transcript = join(evidence, 'result.txt');
  const reportFd = openSync(transcript, 'w');
  const env = {
    ...process.env,
    FASTLOG_UI_RUN: root,
    FASTLOG_UI_EVIDENCE: evidence,
    PATH: `${dirname(xvfbRun)}:/usr/local/bin:/usr/bin:/bin`,
    TMPDIR: root,
    HOME: join(root, 'home'),
    XDG_RUNTIME_DIR: join(root, 'runtime'),
  };
  for (const key of [
    'DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'WAYLAND_SOCKET', 'WSL_INTEROP',
    'DBUS_SESSION_BUS_ADDRESS', 'PULSE_SERVER', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_OZONE_PLATFORM_HINT',
    'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME',
    'VSCODE_IPC_HOOK_CLI', 'VSCODE_PORTABLE',
  ]) delete env[key];
  console.log(`Temporary run: ${root}`);
  console.log(`Retained report: ${evidence}`);
  let exitCode = 1;
  try {
    for (const folder of [env.HOME, env.XDG_RUNTIME_DIR]) mkdirSync(folder, { mode: 0o700 });
    const child = spawnSync(xvfbRun, [
      '-a', '-e', join(root, 'xvfb.log'), '-s', '-screen 0 1280x900x24 -nolisten tcp',
      process.execPath, resolve(script), vsix, code, xvfbRun,
    ], { cwd: root, env, stdio: ['ignore', reportFd, reportFd] });
    if (child.error) throw child.error;
    exitCode = child.status ?? 1;
  } finally {
    closeSync(reportFd);
    try {
      process.stdout.write(readFileSync(transcript));
      if (exitCode) for (const log of ['code.log', 'xvfb.log']) {
        const file = join(root, log);
        if (existsSync(file)) writeFileSync(join(evidence, log), readFileSync(file).subarray(-32768));
      }
    } finally {
      assert.equal(realpathSync(root), join(realpathSync('/tmp'), basename(root)));
      rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  process.exitCode = exitCode;
} else {
  assert(/^:\d+$/.test(process.env.DISPLAY ?? '') && !process.env.WAYLAND_DISPLAY
    && process.env.XAUTHORITY?.startsWith(`${prepared}/xvfb-run.`), 'Expected this run’s private Xvfb');
  await verify(prepared, process.env.FASTLOG_UI_EVIDENCE);
}

function executable(command) {
  const candidates = command.includes('/') ? [resolve(command)] :
    (process.env.PATH ?? '').split(':').filter(Boolean).map(folder => resolve(folder, command));
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return realpathSync(candidate);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  throw new Error(`Executable not found: ${command}`);
}

async function poll(probe, milliseconds = 15000) {
  const deadline = Date.now() + milliseconds;
  do {
    const result = await probe();
    if (result) return result;
    await delay(100);
  } while (Date.now() < deadline);
}

async function waitFor(label, probe, milliseconds) {
  const result = await poll(probe, milliseconds);
  assert(result, `Timed out: ${label}`);
  return result;
}

async function verify(root, evidence) {
  const workspace = join(root, 'workspace');
  const profile = join(root, 'profile');
  const logDir = join(workspace, 'logs');
  const codeLog = join(root, 'code.log');
  const savedVsix = join(root, basename(vsix));
  const payload = Buffer.from('FASTLOG_UI_BYTES\n\t第二行 🧪  \n\nlast line\n');
  mkdirSync(workspace);
  mkdirSync(join(profile, 'User'), { recursive: true });
  writeFileSync(join(workspace, 'clipboard.txt'), payload);
  writeFileSync(join(profile, 'User/settings.json'), JSON.stringify({
    'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoCheckUpdates': false,
    'extensions.autoUpdate': false, 'workbench.enableExperiments': false, 'workbench.startupEditor': 'none',
    'security.workspace.trust.enabled': false,
  }));
  copyFileSync(vsix, savedVsix);
  console.log(`VSIX ${basename(vsix)} SHA-256 ${hash(readFileSync(savedVsix))}; DISPLAY=${process.env.DISPLAY}`);
  const folders = ['--user-data-dir', profile, '--extensions-dir', join(root, 'extensions')];
  const cli = (...args) => execFileSync(code, [cliPath, ...folders, ...args],
    { encoding: 'utf8', timeout: 30000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).trim();
  const version = cli('--version').split(/\s+/)[0];
  assert.match(version, /^\d+\.\d+\.\d+(?:-insider)?$/);
  console.log(`VS Code ${version}`);
  console.log(cli('--install-extension', savedVsix));
  const installed = cli('--list-extensions', '--show-versions');
  assert.match(installed, /^[^\s@]+\.fastlog-workspace@\d+\.\d+\.\d+$/i);
  const packageVersion = basename(vsix).match(/-(\d+\.\d+\.\d+)\.vsix$/)?.[1];
  if (packageVersion) assert(installed.endsWith(`@${packageVersion}`), `Installed version mismatch: ${installed}`);
  console.log(`Installed ${installed}`);

  const logFd = openSync(codeLog, 'w');
  const app = spawn(code, [
    ...folders, '--new-window', '--skip-welcome', '--skip-release-notes', '--disable-gpu',
    '--ozone-platform=x11', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', workspace,
  ], { detached: true, stdio: ['ignore', logFd, logFd] });
  closeSync(logFd);
  let launchError;
  app.on('error', error => { launchError = error; });
  let ws, stage = 'launch workbench', nextId = 0;
  const cdp = (method, params = {}) => new Promise((accept, reject) => {
    const id = ++nextId;
    const finish = () => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
    };
    const onMessage = event => {
      const response = JSON.parse(event.data);
      if (response.id !== id) return;
      finish();
      if (response.error) reject(new Error(`${method}: ${response.error.message}`));
      else accept(response.result);
    };
    const timer = setTimeout(() => { finish(); reject(new Error(`CDP timed out: ${method}`)); }, 5000);
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ui = async (fn, ...args) => {
    const result = await cdp('Runtime.evaluate', {
      expression: `(${fn})(${args.map(value => JSON.stringify(value)).join(',')})`, returnByValue: true,
    });
    assert(!result.exceptionDetails, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const hit = (selector, text, exact = false) => ui((selector, text, exact) => {
    for (const element of document.querySelectorAll(selector)) {
      const visible = element.innerText?.trim();
      const label = [visible, element.getAttribute('aria-label'), element.title].filter(Boolean).join(' ');
      if (exact ? visible?.replace(/^⚡\s*/, '') !== text : !label.includes(text)) continue;
      const rect = element.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      if (rect.width && rect.height && element.contains(document.elementFromPoint(x, y))) {
        return { x, y, label: visible || label, selector };
      }
    }
    return null;
  }, selector, text, exact);
  const status = () => hit('.part.statusbar .statusbar-item', 'FastLog', true);
  const click = async ({ x, y, label, selector }, verifyTarget = true) => {
    if (verifyTarget) await ui(selector => {
      globalThis.fastlogUiClick = null;
      document.addEventListener('click', event => {
        globalThis.fastlogUiClick = {
          trusted: event.isTrusted, label: event.target.closest?.(selector)?.innerText.trim(),
        };
      }, { capture: true, once: true });
    }, selector);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
    if (verifyTarget) {
      const delivered = await ui(() => globalThis.fastlogUiClick);
      assert(delivered?.trusted && delivered.label === label,
        `No trusted click on ${JSON.stringify(label)} at (${x}, ${y}); received ${JSON.stringify(delivered)}`);
      console.log(`Trusted click (${x}, ${y}) ${JSON.stringify(label)}`);
    }
  };
  const key = async (key, code, keyCode, modifiers = 0) => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
    }
  };
  const enter = () => key('Enter', 'Enter', 13);
  const escape = () => key('Escape', 'Escape', 27);
  const type = text => cdp('Input.insertText', { text });
  const input = () => ui(() => {
    const widget = document.querySelector('.quick-input-widget');
    const field = widget?.querySelector('.quick-input-box input');
    if (!field?.getClientRects().length) return null;
    return {
      focused: field === document.activeElement, value: field.value,
      caption: [field.placeholder, field.getAttribute('aria-label'),
        widget.querySelector('.quick-input-message')?.innerText].filter(Boolean).join(' | '),
    };
  });
  const openFiles = async () => {
    await key('p', 'KeyP', 80, 2);
    await waitFor('focused VS Code Quick Open', async () => (await input())?.focused);
  };
  const seed = async () => {
    await click(await waitFor('clipboard fixture editor', () => hit('.monaco-editor .view-line', 'FASTLOG_UI_BYTES')), false);
    await key('a', 'KeyA', 65, 2);
    await key('c', 'KeyC', 67, 2);
  };
  const screenshot = async name => {
    const image = await cdp('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(evidence, `${name}.png`), Buffer.from(image.data, 'base64'));
  };
  const brief = async (text, evidence) => {
    await waitFor('Quick Input closed before the status click', async () => !(await input()));
    await click(await waitFor('rendered FastLog status item', status));
    const prompt = await waitFor('focused native summary input after FastLog status click', async () => {
      const rendered = await input();
      return rendered?.focused && /简介|summary/i.test(rendered.caption) && rendered;
    });
    console.log(`Native Quick Input: ${JSON.stringify(prompt.caption)}`);
    await type(text);
    await waitFor('summary text shown', async () => (await input())?.value === text);
    await screenshot(evidence);
  };
  const names = () => existsSync(logDir) ? readdirSync(logDir, { recursive: true }).sort() : [];

  try {
    const target = await waitFor('loopback CDP workbench target (see code.log)', async () => {
      if (launchError) throw launchError;
      assert(app.exitCode === null && app.signalCode === null, `VS Code exited: ${app.exitCode ?? app.signalCode}`);
      const port = readFileSync(codeLog, 'utf8').match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
      if (!port) return;
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) })
        .catch(() => null);
      if (response?.ok) return (await response.json()).find(page => /\/workbench\.html(?:[?#]|$)/.test(page.url));
    }, 25000);
    assert.equal(new URL(target.webSocketDebuggerUrl).hostname, '127.0.0.1');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
    await cdp('Page.bringToFront');
    await waitFor('rendered FastLog status item', status, 30000);

    stage = 'copy fixture text from the editor';
    await openFiles();
    await type('clipboard.txt');
    await waitFor('fixture in file picker', () => hit('.quick-input-list .monaco-list-row', 'clipboard.txt'));
    await enter();
    await seed();
    assert.deepEqual(names(), []);

    stage = 'accept native summary and compare bytes';
    await brief('验收-原样', '01-accept');
    await enter();
    const created = await waitFor('saved log on disk', () => names().length && names());
    assert.equal(created.length, 1);
    const [filename] = created;
    assert.match(filename, /^\d{8}-\d{6}-验收-原样\.log$/);
    const saved = join(logDir, filename);
    const bytes = await poll(() => {
      const content = readFileSync(saved);
      return content.length >= payload.length && content;
    }, 3000) ?? readFileSync(saved);
    writeFileSync(join(evidence, 'expected-fixture.txt'), payload);
    writeFileSync(join(evidence, filename), bytes);
    assert(bytes.equals(payload), `Expected ${payload.toString('hex')}, got ${bytes.toString('hex')}`);
    const timestamp = statSync(saved, { bigint: true }).mtimeNs;
    console.log(`PASS Enter: logs/${filename}, ${bytes.length} bytes, SHA-256 ${hash(bytes)}`);

    let copyError;
    stage = 'copy reference via notification';
    try {
      const copyButton = () => hit('.notifications-toasts .monaco-button', '复制日志引用');
      if (await poll(copyButton, 4000)) {
        await screenshot('02-copy-action');
        const settled = await waitFor('stationary copy button', async () => {
          const before = await copyButton();
          await delay(150);
          const after = await copyButton();
          return before && after?.x === before.x && after.y === before.y && after;
        }, 2000);
        await click(settled);
        await openFiles();
        const expected = `日志：logs/${filename}`;
        let pasted;
        await poll(async () => {
          await key('a', 'KeyA', 65, 2);
          await key('v', 'KeyV', 86, 2);
          await delay(100);
          pasted = (await input())?.value;
          return pasted === expected;
        }, 3000);
        assert.equal(pasted, expected);
        await screenshot('03-copied-reference');
        console.log(`PASS Copy Reference: ${pasted}`);
      } else {
        await screenshot('02-no-copy-action');
        throw new Error('No rendered notification copy button');
      }
    } catch (error) {
      copyError = error;
      await screenshot('02-copy-failure').catch(() => {});
      console.error(`FAIL Copy Reference: ${error.message}`);
    }
    if (await input()) await escape();

    stage = 'cancel native summary with Escape';
    await seed();
    await brief('应当取消', '04-before-escape');
    await escape();
    await waitFor('native summary hidden by Escape', async () => !(await input()));
    await delay(1200);
    assert.deepEqual(names(), created);
    assert(readFileSync(saved).equals(bytes));
    assert.equal(statSync(saved, { bigint: true }).mtimeNs, timestamp);
    await screenshot('05-after-escape');
    console.log('PASS Esc: prompt closed; no additional files or changes to the saved log after 1.2 s');
    if (copyError) process.exitCode = 1;
  } catch (error) {
    console.error(`FAIL ${stage}: ${error.message}`);
    if (ws?.readyState === WebSocket.OPEN) {
      await screenshot('failure').catch(() => {});
      console.error('Quick Input:', await input().catch(() => null));
    }
    process.exitCode = 1;
  } finally {
    ws?.close();
    if (app.pid) {
      try { process.kill(-app.pid, 'SIGTERM'); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }
}
