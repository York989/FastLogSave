import * as vscode from 'vscode';
import {
  listLogs,
  LogEntry,
  formatLogId,
  referenceFor,
  relativeToWorkspace,
  resolveLogDirectory,
  saveLog,
  summaryFromContent
} from './logStore';
import { LogTreeItem, LogTreeProvider } from './logTree';

export function activate(context: vscode.ExtensionContext): void {
  const register = (command: string, callback: Parameters<typeof vscode.commands.registerCommand>[1]) =>
    context.subscriptions.push(vscode.commands.registerCommand(command, callback));
  let visible = false;
  let viewedFolder: string | undefined;
  let interactiveSave: Promise<LogEntry | undefined> | undefined;
  const tree = new LogTreeProvider(
    () => visible ? getLogDirectoryFor(activeWorkspaceFolder()) : undefined,
    () => activeWorkspaceFolder()?.fsPath
  );
  const view = vscode.window.createTreeView('fastlog.logs', { treeDataProvider: tree });
  const afterSave = (log: LogEntry | undefined) => {
    if (log && view.visible) {
      tree.saved(log);
    }
    return log;
  };
  const syncView = () => {
    visible = view.visible;
    viewedFolder = activeWorkspaceFolder()?.toString();
    return tree.refresh();
  };
  context.subscriptions.push(tree, view, view.onDidChangeVisibility(syncView),
    vscode.workspace.onDidChangeWorkspaceFolders(syncView),
    vscode.window.onDidChangeActiveTextEditor(() => {
      if (view.visible && activeWorkspaceFolder()?.toString() !== viewedFolder) {
        void syncView();
      }
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (view.visible && event.affectsConfiguration('fastlog.logDirectory', activeWorkspaceFolder())) {
        void syncView();
      }
    }));
  void syncView();

  register('fastlog.open', async (item?: LogTreeItem | vscode.Uri) => {
    if (item instanceof vscode.Uri) {
      await vscode.window.showTextDocument(item, { preview: false });
      return;
    }

    if (item instanceof LogTreeItem) {
      await vscode.window.showTextDocument(vscode.Uri.file(item.log.filePath), { preview: false });
    }
  });

  register('fastlog.refresh', syncView);
  register('fastlog.chooseDirectory', async () => {
    const target = activeWorkspaceFolder();
    const chosen = await chooseLogDirectory(target);
    if (chosen) {
      void vscode.window.setStatusBarMessage(
        `FastLog：日志目录已设为 ${relativeToWorkspace(chosen, target?.fsPath)}`,
        4000
      );
    }
  });
  register('fastlog.resetDirectory', async () => {
    const workspaceFolder = activeWorkspaceFolder();
    if (!workspaceFolder) {
      void vscode.window.showErrorMessage('请先打开一个文件夹。');
      return;
    }

    try {
      await vscode.workspace.getConfiguration('fastlog', workspaceFolder).update(
        'logDirectory', undefined, directorySettingTarget()
      );
      const current = getLogDirectoryFor(workspaceFolder)!;
      void vscode.window.setStatusBarMessage(`FastLog：当前日志目录 ${relativeToWorkspace(current, workspaceFolder.fsPath)}`, 4000);
    } catch (error) {
      void vscode.window.showErrorMessage(`FastLog 无法重置目录：${(error as Error).message}`);
    }
  });
  register('fastlog.save', async (summary?: string, content?: string, workspace?: vscode.Uri) => {
    const target = workspace ?? activeWorkspaceFolder();
    const directory = getLogDirectoryFor(target);
    if (!target || !directory) {
      void vscode.window.showErrorMessage('请先打开一个文件夹，再保存日志。');
      return undefined;
    }

    if (summary === undefined || content === undefined) {
      interactiveSave ??= collectAndSave(directory, target).then(afterSave).finally(() => { interactiveSave = undefined; });
      return interactiveSave;
    }

    return saveAndNotify(directory, summary, content, target).then(afterSave);
  });

  register('fastlog.copyReference', async (item?: LogTreeItem | LogEntry) => {
    const workspace = item instanceof LogTreeItem ? item.workspaceFolder : activeWorkspaceFolder()?.fsPath;
    return copyForItem(item, log => referenceFor(log.filePath, workspace));
  });

  register('fastlog.copyPath', async (item?: LogTreeItem | LogEntry) => {
    return copyForItem(item, log => log.filePath);
  });

  register('fastlog.copyId', async (item?: LogTreeItem | LogEntry) => {
    return copyForItem(item, log => log.id);
  });

  register('fastlog.saveDirect', (directory: string, summary: string, content: string) => {
    if (!directory || typeof summary !== 'string' || typeof content !== 'string') {
      return undefined;
    }
    return saveAndNotify(directory, summary, content, activeWorkspaceFolder()).then(afterSave);
  });

  const statusBarItem = vscode.window.createStatusBarItem();
  statusBarItem.text = '$(zap) FastLog';
  statusBarItem.tooltip = new vscode.MarkdownString(
    '**FastLog 快速日志**\n\n点击或按 `Ctrl+Alt+L` 保存日志\n\n- 默认保存到 `logs/`，可用命令 `FastLog: 选择日志目录` 修改\n- 复制 `日志：...` 给 Agent\n- 左侧活动栏可查看全部日志'
  );
  statusBarItem.command = 'fastlog.save';
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);
  register('fastlog.help', () => showHelp(context.extensionUri));
}

function activeWorkspaceFolder(): vscode.Uri | undefined {
  const activeEditor = vscode.window.activeTextEditor?.document.uri;
  return (activeEditor && vscode.workspace.getWorkspaceFolder(activeEditor)?.uri)
    ?? vscode.workspace.workspaceFolders?.[0]?.uri;
}

function showHelp(extensionUri: vscode.Uri): void {
  void vscode.window.showInformationMessage(
    'FastLog：先复制日志，再点击状态栏 FastLog 或按 Ctrl+Alt+L，填写简介并保存。左侧活动栏“快速日志”可查看、打开和复制日志引用。',
    '打开 README'
  ).then(async action => {
    if (action === '打开 README') {
      try {
        const files = await vscode.workspace.fs.readDirectory(extensionUri);
        const readme = files.find(([name]) => name.toLowerCase() === 'readme.md');
        if (readme) {
          await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.joinPath(extensionUri, readme[0]));
        }
      } catch (error) {
        void vscode.window.showErrorMessage(`FastLog 无法打开使用说明：${(error as Error).message}`);
      }
    }
  });
}

function getLogDirectoryFor(workspaceFolder?: vscode.Uri): string | undefined {
  if (!workspaceFolder) {
    return undefined;
  }
  const configured = vscode.workspace.getConfiguration('fastlog', workspaceFolder).get<string>('logDirectory') || 'logs';
  return resolveLogDirectory(workspaceFolder.fsPath, configured);
}

async function saveAndNotify(directory: string, summary: string, content: string, workspace?: vscode.Uri): Promise<LogEntry | undefined> {
  try {
    const log = await saveLog(directory, summary, content);
    const reference = referenceFor(log.filePath, workspace?.fsPath);
    void vscode.window.showInformationMessage(
      `已保存：${log.fileName}`,
      '复制日志引用',
      '打开日志'
    ).then(action => {
      if (action === '复制日志引用') {
        void copyText(reference);
      } else if (action === '打开日志') {
        void vscode.window.showTextDocument(vscode.Uri.file(log.filePath), { preview: false });
      }
    });
    return log;
  } catch (error) {
    void vscode.window.showErrorMessage(`FastLog 无法写入 ${directory}：${(error as Error).message}。可通过“FastLog: 选择日志目录”更改位置。`);
    return undefined;
  }
}

async function collectAndSave(directory: string, workspace: vscode.Uri): Promise<LogEntry | undefined> {
  let clipboard: string;
  try {
    clipboard = await vscode.env.clipboard.readText();
  } catch (error) {
    void vscode.window.showErrorMessage(`FastLog 无法读取剪贴板：${(error as Error).message}`);
    return undefined;
  }
  if (!/\S/u.test(clipboard)) {
    void vscode.window.showWarningMessage('剪贴板是空的。请先复制日志，再点击 FastLog。');
    return undefined;
  }

  const summary = await vscode.window.showInputBox({
    title: `FastLog：保存到 ${relativeToWorkspace(directory, workspace.fsPath)}`,
    prompt: '输入简介，或直接回车使用正文首个非空行。Esc 取消。',
    placeHolder: summaryFromContent(clipboard),
    ignoreFocusOut: true
  });
  if (summary === undefined) {
    return undefined;
  }

  return saveAndNotify(directory, summary, clipboard, workspace);
}

async function copyForItem(item: LogTreeItem | LogEntry | undefined, getText: (log: LogEntry) => string): Promise<string> {
  try {
    const log = (item instanceof LogTreeItem ? item.log : item) ?? (await pickLog())?.log;
    if (!log) {
      return '';
    }
    const text = getText(log);
    if (!text) {
      void vscode.window.showInformationMessage('这份日志没有时间戳 ID，可复制日志引用或完整路径。');
      return '';
    }
    return copyText(text);
  } catch (error) {
    void vscode.window.showErrorMessage(`FastLog 无法选择日志：${(error as Error).message}`);
    return '';
  }
}

async function copyText(text: string): Promise<string> {
  try {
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
      description: formatLogId(log.id),
      detail: relativeToWorkspace(log.filePath, target?.fsPath),
      log
    })),
    { placeHolder: '选择要复制的日志', matchOnDescription: true, matchOnDetail: true }
  );
}

async function chooseLogDirectory(workspaceFolder?: vscode.Uri): Promise<string | undefined> {
  if (!workspaceFolder) {
    void vscode.window.showInformationMessage('请先打开要保存日志的工作区文件夹。');
    return undefined;
  }
  const configuration = vscode.workspace.getConfiguration('fastlog', workspaceFolder);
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
  const persisted = relativeToWorkspace(chosen, workspaceFolder.fsPath);

  try {
    await configuration.update('logDirectory', persisted, directorySettingTarget());
  } catch (error) {
    void vscode.window.showErrorMessage(`FastLog 无法保存目录设置：${(error as Error).message}`);
    return undefined;
  }

  return chosen;
}

function directorySettingTarget(): vscode.ConfigurationTarget {
  return vscode.workspace.workspaceFile || (vscode.workspace.workspaceFolders?.length ?? 0) > 1
    ? vscode.ConfigurationTarget.WorkspaceFolder
    : vscode.ConfigurationTarget.Workspace;
}

