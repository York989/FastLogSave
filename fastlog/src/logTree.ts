import * as vscode from 'vscode';
import * as path from 'node:path';
import { formatLogId, listLogs, LogEntry, relativeToWorkspace } from './logStore';

export class LogTreeProvider implements vscode.TreeDataProvider<LogTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<LogTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private logs: LogTreeItem[] = [];
  private watcher: vscode.FileSystemWatcher | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private directory: string | undefined;
  private generation = 0;
  private disposed = false;
  private scanController: AbortController | undefined;
  private scans = new Map<string, { dirty: boolean; promise: Promise<void> }>();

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
    if (this.disposed) {
      return;
    }
    clearTimeout(this.refreshTimer);
    const directory = this.getDirectory();

    if (directory !== this.directory) {
      this.scanController?.abort();
      this.generation++;
      this.directory = directory;
      this.disposeWatcher();
      this.logs = [];
      this._onDidChangeTreeData.fire(undefined);

      if (directory) {
        const generation = this.generation;
        const relativePattern = new vscode.RelativePattern(vscode.Uri.file(directory), '**/*.[lL][oO][gG]');
        // 列表只展示文件名和路径。串口持续追加正文时无需反复扫描目录。
        this.watcher = vscode.workspace.createFileSystemWatcher(relativePattern, false, true, false);
        const onChange = () => {
          if (!this.disposed && generation === this.generation) {
            this.scheduleRefresh();
          }
        };
        this.watcher.onDidCreate(onChange);
        this.watcher.onDidDelete(onChange);
      }
    }

    if (!directory) {
      return;
    }

    const existing = this.scans.get(directory);
    if (existing) {
      existing.dirty = true;
      return existing.promise;
    }

    const scan = { dirty: false, promise: Promise.resolve() };
    this.scans.set(directory, scan);
    scan.promise = Promise.resolve().then(async () => {
      try {
        do {
          scan.dirty = false;
          if (this.disposed || this.directory !== directory) {
            break;
          }
          const generation = this.generation;
          const workspaceFolder = this.getWorkspace();
          const controller = new AbortController();
          this.scanController = controller;
          try {
            const logs = await listLogs(directory, controller.signal);
            if (this.isCurrent(directory, generation)) {
              this.logs = logs.map(log => new LogTreeItem(log, workspaceFolder));
              this._onDidChangeTreeData.fire(undefined);
            }
          } catch (error) {
            if (this.isCurrent(directory, generation)) {
              vscode.window.setStatusBarMessage(`FastLog 读取失败：${(error as Error).message}`, 5000);
            }
          } finally {
            if (this.scanController === controller) {
              this.scanController = undefined;
            }
          }
        } while (scan.dirty && !this.disposed && this.directory === directory);
      } finally {
        this.scans.delete(directory);
      }
    });
    return scan.promise;
  };

  private isCurrent(directory: string, generation: number): boolean {
    return !this.disposed && this.directory === directory
      && this.getDirectory() === directory && this.generation === generation;
  }

  saved(log: LogEntry): void {
    if (path.dirname(log.filePath) === this.directory) {
      this.scheduleRefresh();
    }
  }

  private scheduleRefresh = (): void => {
    if (this.disposed) {
      return;
    }
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => { void this.refresh(); }, 100);
  };

  dispose(): void {
    this.disposed = true;
    this.scanController?.abort();
    this.generation++;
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
    readonly workspaceFolder: string | undefined
  ) {
    super(log.summary || log.fileName, vscode.TreeItemCollapsibleState.None);

    this.contextValue = 'fastlogLog';
    this.description = log.id ? formatLogId(log.id) : '手动放入';
    this.tooltip = new vscode.MarkdownString(
      `**${log.summary || log.fileName}**\n\n${log.id ? '日志 ID：`' + log.id + '`' : ''}\n\n\`\`\`\n${relativeToWorkspace(log.filePath, workspaceFolder)}\n\`\`\``
    );
    this.command = { command: 'fastlog.open', title: '打开日志', arguments: [this] };
  }
}
