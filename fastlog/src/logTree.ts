import * as vscode from 'vscode';
import { listLogs, LogEntry, relativeToWorkspace } from './logStore';

export class LogTreeProvider implements vscode.TreeDataProvider<LogTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<LogTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private logs: LogTreeItem[] = [];
  private watcher: vscode.FileSystemWatcher | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly getDirectory: () => string | undefined,
    private readonly getWorkspace: () => string | undefined
  ) {}

  getTreeItem(element: LogTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): LogTreeItem[] {
    return this.logs;
  }

  getParent(): undefined {
    return undefined;
  }

  refresh = async (): Promise<void> => {
    clearTimeout(this.refreshTimer);
    this.disposeWatcher();
    this.logs = [];
    const directory = this.getDirectory();

    if (!directory) {
      this._onDidChangeTreeData.fire(undefined);
      return;
    }

    const relativePattern = new vscode.RelativePattern(vscode.Uri.file(directory), '**/*.log');
    this.watcher = vscode.workspace.createFileSystemWatcher(relativePattern);
    this.watcher.onDidChange(this.scheduleRefresh);
    this.watcher.onDidCreate(this.scheduleRefresh);
    this.watcher.onDidDelete(this.scheduleRefresh);

    try {
      const workspaceFolder = this.getWorkspace();
      this.logs = (await listLogs(directory)).map(log => new LogTreeItem(log, workspaceFolder));
    } catch (error) {
      vscode.window.setStatusBarMessage(`FastLog 读取失败：${(error as Error).message}`, 5000);
    }
    this._onDidChangeTreeData.fire(undefined);
  };

  private scheduleRefresh = (): void => {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => { void this.refresh(); }, 100);
  };

  dispose(): void {
    clearTimeout(this.refreshTimer);
    this.disposeWatcher();
    this._onDidChangeTreeData.dispose();
  }

  private disposeWatcher(): void {
    this.watcher?.dispose();
    this.watcher = undefined;
  }
}

export class LogTreeItem extends vscode.TreeItem {
  constructor(
    readonly log: LogEntry,
    workspaceFolder: string | undefined
  ) {
    super(log.summary || log.fileName, vscode.TreeItemCollapsibleState.None);

    const clock = log.id.slice(0, 4) + '-' + log.id.slice(4, 6) + '-' + log.id.slice(6, 8) + ' '
      + log.id.slice(9, 11) + ':' + log.id.slice(12, 14) + ':' + log.id.slice(15, 17);
    this.contextValue = 'fastlogLog';
    this.description = log.id ? clock : '手动放入';
    this.tooltip = new vscode.MarkdownString(
      `**${log.summary || log.fileName}**\n\n${log.id ? '日志 ID：`' + log.id + '`' : ''}\n\n\`\`\`\n${relativeToWorkspace(log.filePath, workspaceFolder)}\n\`\`\``
    );
    this.command = { command: 'fastlog.open', title: '打开日志', arguments: [this] };
  }
}
