import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { LogEntry, relativeToWorkspace, resolveLogDirectory } from './logStore';

type SavePanelMessage =
  | { type: 'ready' }
  | { type: 'save'; summary: string; content: string }
  | { type: 'chooseDirectory' }
  | { type: 'cancel' };

export type SavePanelOutcome = LogEntry | undefined;

export class SavePanel {
  private panel: vscode.WebviewPanel | undefined;
  private nonce = '';
  private saving = false;
  private resolver: ((result: SavePanelOutcome) => void) | undefined;
  private selectedWorkspace: vscode.Uri | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly subscriptions: vscode.Disposable[],
    private readonly onChooseDirectory: (workspace?: vscode.Uri) => Promise<string | undefined>
  ) {}

  async show(selectedWorkspace?: vscode.Uri): Promise<SavePanelOutcome> {
    if (this.panel) {
      this.panel.reveal();
      return new Promise(resolve => { this.resolver = resolve; });
    }

    this.selectedWorkspace = selectedWorkspace;
    this.nonce = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(value => value.toString(16).padStart(2, '0')).join('');
    this.panel = vscode.window.createWebviewPanel(
      'fastlogSave',
      '保存日志',
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')]
      }
    );

    this.saving = false;

    this.panel.onDidDispose(() => {
      const resolve = this.resolver;
      this.resolver = undefined;
      this.panel = undefined;
      resolve?.(undefined);
    });

    const messageDisposable = this.panel.webview.onDidReceiveMessage(
      message => {
        console.log('FastLog webview message', JSON.stringify(message));
        return this.handleMessage(message as SavePanelMessage);
      }
    );
    this.subscriptions.push(messageDisposable);

    return new Promise(resolve => {
      this.resolver = resolve;
      void this.renderHtml()
        .then(html => {
          if (this.panel) {
            this.panel.webview.html = html;
          }
        })
        .catch(error => {
          const message = (error as Error).message;
          void vscode.window.showErrorMessage(`FastLog 无法打开保存窗口：${message}`);
          this.panel?.dispose();
        });
    });
  }

  private getWorkspaceFolder(): vscode.Uri | undefined {
    return this.selectedWorkspace ?? vscode.workspace.workspaceFolders?.[0]?.uri;
  }

  get isOpen(): boolean {
    return this.panel !== undefined;
  }

  async submitForTest(summary: string, content: string): Promise<void> {
    await this.handleMessage({ type: 'save', summary, content });
  }

  private getDisplayDirectory(): string {
    const workspaceFolder = this.getWorkspaceFolder();
    const configured = vscode.workspace.getConfiguration('fastlog', workspaceFolder).get<string>('logDirectory') || 'logs';
    return relativeToWorkspace(resolveLogDirectory(workspaceFolder?.fsPath, configured) ?? '', workspaceFolder?.fsPath);
  }

  private async handleMessage(message: SavePanelMessage): Promise<void> {
    if (message.type === 'ready') {
      console.log('FastLog webview ready');
      return;
    }

    if (message.type === 'cancel') {
      this.panel?.dispose();
      return;
    }

    if (message.type === 'chooseDirectory') {
      await this.onChooseDirectory(this.getWorkspaceFolder());
      await this.panel?.webview.postMessage({ type: 'directory', displayPath: this.getDisplayDirectory() });
      return;
    }

    if (message.type === 'save') {
      if (this.saving) {
        return;
      }
      this.saving = true;
      await this.panel?.webview.postMessage({ type: 'saving', saving: true });

      try {
        const workspaceFolder = this.getWorkspaceFolder();
        const configured = vscode.workspace.getConfiguration('fastlog', workspaceFolder).get<string>('logDirectory') || 'logs';
        const directory = resolveLogDirectory(workspaceFolder?.fsPath, configured);
        if (!directory) {
          throw new Error('无法确定日志保存目录。');
        }

        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        const saveTimeout = new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => reject(new Error('保存超时，请检查日志目录是否可写。')), 8000);
        });
        const result = await Promise.race([
          vscode.commands.executeCommand<LogEntry | undefined>(
            'fastlog.saveDirect',
            directory,
            message.summary,
            message.content
          ),
          saveTimeout
        ]);
        clearTimeout(timeoutHandle);
        const panel = this.panel;
        if (result) {
          this.panel = undefined;
          this.resolver?.(result);
          this.saving = false;
          panel?.dispose();
        } else {
          await panel?.webview.postMessage({ type: 'error', message: '无法保存日志，请检查目录和权限。' });
        }
      } catch (error) {
        await this.panel?.webview.postMessage({ type: 'error', message: (error as Error).message });
      } finally {
        this.saving = false;
        await this.panel?.webview.postMessage({ type: 'saving', saving: false });
      }
    }
  }

  private async renderHtml(): Promise<string> {
    const webview = this.panel!.webview;
    const template = await fs.readFile(path.join(this.extensionUri.fsPath, 'media', 'save.html'), 'utf8');
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'save.css')).toString();
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'save.js')).toString();

    return template
      .replaceAll('{{cspSource}}', webview.cspSource)
      .replaceAll('{{nonce}}', this.nonce)
      .replaceAll('{{styleUri}}', styleUri)
      .replaceAll('{{scriptUri}}', scriptUri);
  }
}
