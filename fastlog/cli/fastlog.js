#!/usr/bin/env node
'use strict';

/**
 * FastLog 日志查询 CLI。
 *
 * 面向 Agent 的无界面入口：不依赖 VS Code，只依赖 Node 内置模块和构建产物 dist/logStore.js。
 * 约定：find 成功时 stdout 只输出绝对路径（便于 shell 替换），诊断信息一律走 stderr。
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_LOG_DIRECTORY = 'logs';
const DEFAULT_RECENT_COUNT = 20;
const MAX_RECENT_COUNT = 1000;

const USAGE = [
  'FastLog 日志查询 CLI（Agent 可直接调用）',
  '',
  '用法：',
  '  node cli/fastlog.js find <ID|文件名|日志：路径> [--workspace <路径>]',
  '  node cli/fastlog.js recent [数量] [--workspace <路径>]',
  '',
  '示例：',
  '  node cli/fastlog.js find 20261129-013025',
  '  node cli/fastlog.js find "20261129-013025-蓝牙连接失败.log"',
  '  node cli/fastlog.js find "日志：logs/20261129-013025-蓝牙连接失败.log"',
  '  node cli/fastlog.js recent 10',
  '  node cli/fastlog.js find 20261129 --workspace "D:\\proj"',
  '',
  '说明：',
  '  --workspace   工作区根目录，默认当前目录。',
  '                日志目录取自 .vscode/settings.json 的 fastlog.logDirectory（缺省 logs）。',
  '  find          唯一匹配时 stdout 只输出绝对路径；无匹配或多匹配时退出码为 1，候选输出到 stderr。',
  '  recent        stdout 输出 JSON 数组，每项含 id、summary、path、reference。'
].join('\n');

class CliError extends Error {}

function toPosix(value) {
  return process.platform === 'win32' ? value.replace(/\\/g, '/') : value;
}

function showUsage(stream) {
  stream.write(USAGE + '\n');
}

/**
 * 去掉 JSON 中的 // 行注释、块注释，保留字符串内容原样。
 */
function stripJsonComments(text) {
  let output = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (inLineComment) {
      if (char === '\n') {
        inLineComment = false;
        output += char;
      }
      continue;
    }

    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        index += 1;
      }
      continue;
    }

    if (inString) {
      output += char;
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      output += char;
      continue;
    }

    if (char === '/' && next === '/') {
      inLineComment = true;
      continue;
    }

    if (char === '/' && next === '*') {
      inBlockComment = true;
      index += 1;
      continue;
    }

    output += char;
  }

  return output;
}

/**
 * 去掉对象/数组末尾多余的逗号（VS Code 设置允许尾逗号）。
 */
function stripTrailingCommas(text) {
  let output = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      output += char;
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      output += char;
      continue;
    }

    if (char === ',') {
      let cursor = index + 1;
      while (cursor < text.length && /\s/.test(text[cursor])) {
        cursor += 1;
      }
      if (text[cursor] === '}' || text[cursor] === ']') {
        continue;
      }
    }

    output += char;
  }

  return output;
}

function parseSettings(raw, settingsPath) {
  const text = raw.replace(/^\uFEFF/, '');

  try {
    return JSON.parse(text);
  } catch (error) {
    try {
      return JSON.parse(stripTrailingCommas(stripJsonComments(text)));
    } catch (stripError) {
      throw new CliError(
        `无法解析 ${toPosix(settingsPath)}：${error.message}；去掉注释后仍失败：${stripError.message}`
      );
    }
  }
}

/**
 * 读取 .vscode/settings.json 中的 fastlog.logDirectory，缺省 logs。
 */
function readConfiguredDirectory(workspaceFolder) {
  const settingsPath = path.join(workspaceFolder, '.vscode', 'settings.json');
  let raw;

  try {
    raw = fs.readFileSync(settingsPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return DEFAULT_LOG_DIRECTORY;
    }
    throw new CliError(`无法读取 ${toPosix(settingsPath)}：${error.message}`);
  }

  const settings = parseSettings(raw, settingsPath);
  const configured = settings && typeof settings === 'object'
    ? settings['fastlog.logDirectory']
    : undefined;

  if (configured === undefined || configured === null) {
    return DEFAULT_LOG_DIRECTORY;
  }

  if (typeof configured !== 'string') {
    throw new CliError(`${toPosix(settingsPath)} 中的 fastlog.logDirectory 必须是字符串。`);
  }

  return configured.trim() || DEFAULT_LOG_DIRECTORY;
}

function resolveWorkspaceFolder(value) {
  const target = value ? path.resolve(value) : process.cwd();
  let stat;

  try {
    stat = fs.statSync(target);
  } catch (error) {
    throw new CliError(`工作区目录不存在：${toPosix(target)}（${error.message}）`);
  }

  if (!stat.isDirectory()) {
    throw new CliError(`工作区路径不是目录：${toPosix(target)}`);
  }

  return target;
}

function loadStore() {
  try {
    return require('../dist/logStore');
  } catch (error) {
    if (error && error.code === 'MODULE_NOT_FOUND') {
      throw new CliError('找不到 dist/logStore.js，请先在插件目录运行 npm run build。');
    }
    throw error;
  }
}

function parseIdQuery(value) {
  const match = /^(\d{8}(?:-\d{1,6})?)(?:-(\d+))?$/.exec(value);
  if (!match) {
    return undefined;
  }

  return { prefix: match[1], serial: match[2] };
}

function parseArgs(argv) {
  const positional = [];
  let workspace;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--') {
      positional.push(...argv.slice(index + 1));
      break;
    }

    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--workspace' || arg === '-w') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new CliError('--workspace 缺少路径参数。');
      }
      workspace = value;
      index += 1;
    } else if (arg.startsWith('--workspace=')) {
      workspace = arg.slice('--workspace='.length);
    } else if (arg.startsWith('-') && arg !== '-') {
      throw new CliError(`未知参数：${arg}`);
    } else {
      positional.push(arg);
    }
  }

  return { positional, workspace, help };
}

async function resolveReference(store, workspaceFolder, reference) {
  const target = path.isAbsolute(reference)
    ? path.resolve(reference)
    : path.resolve(workspaceFolder, reference);
  const displayPath = toPosix(target);
  let stat;

  try {
    stat = await fsp.stat(target);
  } catch (error) {
    throw new CliError(`日志文件不存在：${displayPath}（${error.message}）`);
  }

  if (!stat.isFile()) {
    throw new CliError(`日志路径不是文件：${displayPath}`);
  }

  if (path.extname(target).toLowerCase() !== '.log') {
    throw new CliError(`日志文件必须以 .log 结尾：${displayPath}`);
  }

  return displayPath;
}

async function findCommand(store, workspaceFolder, logDirectory, query) {
  const reference = store.parseLogReference(query);

  if (reference) {
    process.stdout.write((await resolveReference(store, workspaceFolder, reference)) + '\n');
    return 0;
  }

  const logs = await store.listLogs(logDirectory);

  if (logs.length === 0) {
    throw new CliError(`日志目录中没有 .log 文件：${toPosix(logDirectory)}`);
  }

  const trimmed = query.trim();
  const normalized = trimmed.replace(/\.log$/i, '');
  const lowered = normalized.toLowerCase();
  const trimmedLowered = trimmed.toLowerCase();

  let matches = logs.filter(log => {
    const fileName = log.fileName.toLowerCase();
    return log.id.toLowerCase() === lowered
      || fileName === trimmedLowered
      || fileName === lowered + '.log';
  });

  if (matches.length === 0) {
    const idQuery = parseIdQuery(normalized);
    if (idQuery) {
      const idMatches = logs.filter(log => log.id.startsWith(idQuery.prefix));
      matches = idQuery.serial
        ? idMatches.filter(log => log.fileName.startsWith(`${log.id}-${idQuery.serial}-`))
        : idMatches;
    }
  }

  if (matches.length === 0) {
    matches = logs.filter(log => log.fileName.toLowerCase().includes(lowered));
  }

  if (matches.length === 1) {
    process.stdout.write(toPosix(path.resolve(matches[0].filePath)) + '\n');
    return 0;
  }

  if (matches.length > 1) {
    process.stderr.write(`找到 ${matches.length} 个匹配日志，请改用更完整的 ID 或文件名：\n`);
    for (const log of matches) {
      process.stderr.write(`  ${toPosix(path.resolve(log.filePath))}\n`);
    }
    return 1;
  }

  throw new CliError(`未找到日志：${trimmed}（目录：${toPosix(logDirectory)}）`);
}

async function recentCommand(store, workspaceFolder, logDirectory, countArgument) {
  let count = DEFAULT_RECENT_COUNT;

  if (countArgument !== undefined) {
    if (!/^\d+$/.test(countArgument)) {
      throw new CliError(`数量必须是不大于 ${MAX_RECENT_COUNT} 的正整数：${countArgument}`);
    }
    count = Number(countArgument);
    if (count < 1 || count > MAX_RECENT_COUNT) {
      throw new CliError(`数量必须是不大于 ${MAX_RECENT_COUNT} 的正整数：${countArgument}`);
    }
  }

  const logs = await store.listLogs(logDirectory);
  const items = logs.slice(0, count).map(log => ({
    id: log.id,
    summary: log.summary,
    path: toPosix(path.resolve(log.filePath)),
    reference: store.referenceFor(log.filePath, workspaceFolder)
  }));

  process.stdout.write(JSON.stringify(items, null, 2) + '\n');
  return 0;
}

async function main() {
  const { positional, workspace, help } = parseArgs(process.argv.slice(2));

  if (help) {
    showUsage(process.stdout);
    return 0;
  }

  const command = positional[0];
  if (!command) {
    showUsage(process.stderr);
    return 1;
  }

  if (command !== 'find' && command !== 'recent') {
    process.stderr.write(`未知命令：${command}\n\n`);
    showUsage(process.stderr);
    return 1;
  }

  const store = loadStore();
  const workspaceFolder = resolveWorkspaceFolder(workspace);
  const logDirectory = await store.resolveLogDirectory(
    workspaceFolder,
    readConfiguredDirectory(workspaceFolder)
  );

  if (!logDirectory) {
    throw new CliError('无法确定日志目录。');
  }

  if (command === 'find') {
    const query = positional[1];
    if (query === undefined || !query.trim()) {
      process.stderr.write('find 需要一个 ID、文件名或“日志：路径”参数。\n\n');
      showUsage(process.stderr);
      return 1;
    }
    return findCommand(store, workspaceFolder, logDirectory, query);
  }

  return recentCommand(store, workspaceFolder, logDirectory, positional[1]);
}

main().then(
  code => {
    process.exitCode = code;
  },
  error => {
    if (error instanceof CliError) {
      process.stderr.write(`错误：${error.message}\n`);
    } else {
      process.stderr.write(`错误：${error && error.stack ? error.stack : error}\n`);
    }
    process.exitCode = 1;
  }
);
