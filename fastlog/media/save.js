(() => {
  'use strict';

  const vscode = typeof acquireVscodeApi === 'function' ? acquireVscodeApi() : undefined;

  const form = document.getElementById('saveForm');
  const summaryInput = document.getElementById('summary');
  const contentInput = document.getElementById('content');
  const directoryInput = document.getElementById('directoryPath');
  const chooseDirectoryButton = document.getElementById('chooseDirectory');
  const saveButton = document.getElementById('save');
  const cancelButton = document.getElementById('cancel');
  const statusElement = document.getElementById('status');
  const errorElement = document.getElementById('error');
  const shortcutHint = document.getElementById('shortcutHint');

  const DEFAULT_STATUS = '正文将原样保存为 .log 文件';
  let isSaving = false;

  function postMessage(message) {
    if (vscode) {
      vscode.postMessage(message);
    }
  }

  function showStatus(text) {
    errorElement.textContent = '';
    errorElement.hidden = true;
    statusElement.textContent = text;
    statusElement.hidden = false;
  }

  function showError(text) {
    statusElement.hidden = true;
    errorElement.textContent = text;
    errorElement.hidden = false;
  }

  function setSaving(saving) {
    isSaving = saving;
    saveButton.disabled = saving;
    cancelButton.disabled = saving;
    chooseDirectoryButton.disabled = saving;
    saveButton.textContent = saving ? '正在保存…' : '保存日志';
    form.setAttribute('aria-busy', saving ? 'true' : 'false');
    showStatus(saving ? '正在保存…' : DEFAULT_STATUS);
  }

  function save() {
    // 发出保存请求后立即锁定，避免按钮点击与 Enter 连触导致重复提交
    if (isSaving) {
      return;
    }
    if (contentInput.value.length === 0) {
      showError('日志内容不能为空，请先粘贴日志。');
      contentInput.focus();
      return;
    }
    setSaving(true);
    postMessage({
      type: 'save',
      summary: summaryInput.value.trim(),
      content: contentInput.value
    });
  }

  function cancel() {
    if (isSaving) {
      return;
    }
    postMessage({ type: 'cancel' });
  }

  function chooseDirectory() {
    if (isSaving) {
      return;
    }
    postMessage({ type: 'chooseDirectory' });
  }

  function init() {
    postMessage({ type: 'ready' });
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
    shortcutHint.textContent = isMac ? '⌘Enter 保存 · Esc 取消' : 'Ctrl+Enter 保存 · Esc 取消';

    // 简介框中按 Enter 只是跳到正文，不触发保存
    form.addEventListener('submit', (event) => event.preventDefault());
    saveButton.addEventListener('click', save);
    cancelButton.addEventListener('click', cancel);
    chooseDirectoryButton.addEventListener('click', chooseDirectory);

    directoryInput.addEventListener('focus', () => directoryInput.select());

    summaryInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        contentInput.focus();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        save();
      }
    });

    window.addEventListener('message', (event) => {
      const message = event.data;
      if (!message || typeof message.type !== 'string') {
        return;
      }
      switch (message.type) {
        case 'directory': {
          const displayPath = typeof message.displayPath === 'string' ? message.displayPath : '';
          directoryInput.value = displayPath || 'logs';
          directoryInput.title = displayPath;
          // 原生目录对话框返回后把焦点交还给正文，方便继续粘贴
          contentInput.focus();
          break;
        }
        case 'saving': {
          setSaving(message.saving === true);
          break;
        }
        case 'error': {
          setSaving(false);
          showError(typeof message.message === 'string' && message.message ? message.message : '保存失败，请重试。');
          contentInput.focus();
          break;
        }
        default:
          break;
      }
    });

    // 打开即聚焦正文，直接 Ctrl+V 粘贴
    contentInput.focus();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
