import * as vscode from 'vscode';
import * as path from 'node:path';
import {
  listLogs,
  LogEntry,
  referenceFor,
  relativeToWorkspace,
  resolveLogDirectory,
  saveLog,
  toPortablePath
} from './logStore';
import { LogTreeItem, LogTreeProvider } from './logTree';

let treeProvider: LogTreeProvider | undefined;
let statusBarItem: vscode.StatusBarItem | undefined;
let extensionUri: vscode.Uri | undefined;

export function activate(context: vscode.ExtensionContext): void {
  extensionUri = context.extensionUri;
  treeProvider = new LogTreeProvider(
    () => getLogDirectoryFor(activeWorkspaceFolder()),
    () => activeWorkspaceFolder()?.fsPath
  );
  vscode.window.registerTreeDataProvider('fastlog.logs', treeProvider);
  vscode.commands.registerCommand('fastlog.open', async (item?: LogTreeItem | vscode.Uri) => {
    if (item instanceof vscode.Uri) {
      await vscode.window.showTextDocument(item, { preview: false });
      return;
    }

    if (item instanceof LogTreeItem) {
      await vscode.window.showTextDocument(vscode.Uri.file(item.log.filePath), { preview: false });
    }
  });

  vscode.commands.registerCommand('fastlog.refresh', () => treeProvider?.refresh());
  vscode.commands.registerCommand('fastlog.chooseDirectory', async () => {
    const chosen = await chooseLogDirectory(activeWorkspaceFolder());
    if (chosen) {
      void vscode.window.setStatusBarMessage(
        `FastLog：日志目录已设为 ${relativeToWorkspace(chosen, activeWorkspaceFolder()?.fsPath)}`,
        4000
      );
    }
  });
  vscode.commands.registerCommand('fastlog.resetDirectory', async () => {
    const workspaceFolder = activeWorkspaceFolder();
    if (!workspaceFolder) {
      void vscode.window.showErrorMessage('请先打开一个文件夹。');
      return;
    }

    await vscode.workspace.getConfiguration('fastlog', workspaceFolder).update(
      'logDirectory',
      undefined,
      vscode.ConfigurationTarget.Workspace
    );
    await treeProvider?.refresh();
    void vscode.window.setStatusBarMessage('FastLog：已恢复默认日志目录 logs', 4000);
  });
  vscode.commands.registerCommand('fastlog.save', async (summary?: string, content?: string, workspace?: vscode.Uri) => {
    const target = workspace ?? activeWorkspaceFolder();
    if (!target) {
      void vscode.window.showErrorMessage('请先打开一个文件夹，再保存日志。');
      return undefined;
    }

    const directory = getLogDirectoryFor(target);
    if (!directory) {
      void vscode.window.showErrorMessage('请先打开一个文件夹，再保存日志。');
      return undefined;
    }

    if (summary === undefined || content === undefined) {
      return collectAndSave(directory);
    }

    return saveLogWithProgress(directory, summary, content);
  });

  vscode.commands.registerCommand('fastlog.copyReference', async (item?: LogTreeItem | LogEntry) => {
    return copyForItem(item, log => referenceFor(log.filePath, activeWorkspaceFolder()?.fsPath));
  });

  vscode.commands.registerCommand('fastlog.copyPath', async (item?: LogTreeItem | LogEntry) => {
    return copyForItem(item, log => log.filePath);
  });

  vscode.commands.registerCommand('fastlog.copyId', async (item?: LogTreeItem | LogEntry) => {
    return copyForItem(item, log => log.id);
  });

  vscode.commands.registerCommand('fastlog.saveDirect', async (directory: string, summary: string, content: string) =>
    saveLogWithProgress(directory, summary, content)
  );
  vscode.commands.registerCommand('fastlog._saveClipboard', async (summary: string) => {
    const target = activeWorkspaceFolder();
    const directory = target ? getLogDirectoryFor(target) : undefined;
    if (!directory) {
      throw new Error('无法确定日志目录');
    }
    return saveLogWithProgress(directory, summary, await vscode.env.clipboard.readText());
  });

  statusBarItem = vscode.window.createStatusBarItem();
  statusBarItem.text = '$(zap) FastLog';
  statusBarItem.tooltip = new vscode.MarkdownString(
    '**FastLog 快速日志**\n\n点击或按 `Ctrl+Alt+L` 保存日志\n\n- 默认保存到 `logs/`，可用命令 `FastLog: 选择日志目录` 修改\n- 复制 `日志：...` 给 Agent\n- 左侧活动栏可查看全部日志'
  );
  statusBarItem.command = 'fastlog.save';
  statusBarItem.show();

  vscode.commands.registerCommand('fastlog.help', showHelp);

  vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('fastlog.logDirectory', activeWorkspaceFolder())) {
      void treeProvider?.refresh();
    }
  });

  void treeProvider.refresh();
}

export function deactivate(): void {
  treeProvider?.dispose();
  statusBarItem?.dispose();
}

function activeWorkspaceFolder(): vscode.Uri | undefined {
  const activeEditor = vscode.window.activeTextEditor?.document.uri;
  return (activeEditor && vscode.workspace.getWorkspaceFolder(activeEditor)?.uri)
    ?? vscode.workspace.workspaceFolders?.[0]?.uri;
}

function showHelp(): void {
  void vscode.window.showInformationMessage(
    'FastLog：点击状态栏 FastLog 或按 Ctrl+Alt+L；粘贴日志并保存。左侧活动栏“快速日志”可查看、打开和复制日志引用。',
    '打开 README'
  ).then(action => {
    if (action === '打开 README') {
      if (extensionUri) {
        void vscode.window.showTextDocument(vscode.Uri.joinPath(extensionUri, 'README.md'));
      }
    }
  });
}

function getLogDirectoryFor(workspaceFolder?: vscode.Uri): string | undefined {
  const configured = vscode.workspace.getConfiguration('fastlog', workspaceFolder).get<string>('logDirectory') || 'logs';
  return resolveLogDirectory(workspaceFolder?.fsPath, configured);
}

async function saveLogWithProgress(directory: string, summary: string, content: string): Promise<LogEntry | undefined> {
  try {
    const log = await saveLog(directory, summary, content);
    const reference = referenceFor(log.filePath, activeWorkspaceFolder()?.fsPath);
    void vscode.window.showInformationMessage(
      `已保存：${log.fileName}`,
      '复制日志引用',
      '打开日志'
    ).then(action => {
      if (action === '复制日志引用') {
        void vscode.env.clipboard.writeText(reference);
        void vscode.window.setStatusBarMessage('FastLog：日志引用已复制', 2500);
      } else if (action === '打开日志') {
        void vscode.window.showTextDocument(vscode.Uri.file(log.filePath), { preview: false });
      }
    });
    return log;
  } catch (error) {
    void vscode.window.showErrorMessage(`FastLog 保存失败：${(error as Error).message}`);
    return undefined;
  }
  finally {
    void treeProvider?.refresh();
  }
}

async function collectAndSave(directory: string): Promise<LogEntry | undefined> {
  const clipboard = await vscode.env.clipboard.readText();
  if (!clipboard.trim()) {
    void vscode.window.showWarningMessage('剪贴板是空的。请先复制日志，再点击 FastLog。');
    return undefined;
  }

  const summary = await vscode.window.showInputBox({
    prompt: '日志简介（用于文件名，可留空）',
    placeHolder: '例如：蓝牙重连失败',
    ignoreFocusOut: true
  });
  if (summary === undefined) {
    return undefined;
  }

  return saveLogWithProgress(directory, summary, clipboard);
}

async function copyForItem(item: LogTreeItem | LogEntry | undefined, getText: (log: LogEntry) => string): Promise<string> {
  let log = item instanceof LogTreeItem ? item.log : item;

  if (!log) {
    const selection = await pickLog();
    if (!selection) {
      return '';
    }
    log = selection.log;
  }

  try {
    const text = getText(log);
    await vscode.env.clipboard.writeText(text);
    void vscode.window.setStatusBarMessage('FastLog：已复制', 2500);
    return text;
  } catch (error) {
    void vscode.window.showErrorMessage(`FastLog 复制失败：${(error as Error).message}`);
    return '';
  }
}

async function pickLog(): Promise<{ label: string; log: LogEntry } | undefined> {
  const target = activeWorkspaceFolder();
  const directory = getLogDirectoryFor(target);
  if (!directory) {
    return undefined;
  }

  const logs = await listLogs(directory);
  if (logs.length === 0) {
    void vscode.window.showInformationMessage('还没有日志，先保存一条吧。');
    return undefined;
  }

  return vscode.window.showQuickPick(
    logs.map(log => ({
      label: log.summary || log.fileName,
      description: formatLogTime(log),
      detail: relativeToWorkspace(log.filePath, target?.fsPath),
      log
    })),
    { placeHolder: '选择要复制的日志', matchOnDescription: true, matchOnDetail: true }
  );
}

function formatLogTime(log: LogEntry): string {
  if (!log.id) {
    return '';
  }

  return log.id.slice(0, 4) + '-' + log.id.slice(4, 6) + '-' + log.id.slice(6, 8) + ' '
    + log.id.slice(9, 11) + ':' + log.id.slice(12, 14) + ':' + log.id.slice(15, 17);
}

async function chooseLogDirectory(workspaceFolder?: vscode.Uri): Promise<string | undefined> {
  workspaceFolder ??= activeWorkspaceFolder();
  const configuration = workspaceFolder
    ? vscode.workspace.getConfiguration('fastlog', workspaceFolder)
    : vscode.workspace.getConfiguration('fastlog');
  const selection = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: '选择此目录',
    title: '选择 FastLog 日志保存目录',
    defaultUri: workspaceFolder
  });

  if (!selection?.[0]) {
    return undefined;
  }

  const chosen = selection[0].fsPath;
  const persisted = workspaceFolder && isInsideWorkspace(workspaceFolder.fsPath, chosen)
    ? toPortablePath(path.relative(workspaceFolder.fsPath, chosen)) || '.'
    : chosen;

  try {
    await configuration.update('logDirectory', persisted, vscode.ConfigurationTarget.Workspace);
  } catch (error) {
    void vscode.window.showErrorMessage(`FastLog 无法保存目录设置：${(error as Error).message}`);
    return undefined;
  }

  await treeProvider?.refresh();
  return chosen;
}

function isInsideWorkspace(workspaceFolder: string, target: string): boolean {
  const relative = path.relative(path.resolve(workspaceFolder), path.resolve(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

