# FastLog 快速日志

FastLog 是一个 VS Code 扩展：把剪贴板中的日志保存为本地 `.log` 文件，再把日志引用交给人或 Agent。日志默认保存在当前工作区的 `logs/`，无需先搭建日志服务。

- **快速保存**：复制日志后，通过命令、快捷键或侧边栏保存；内容原样写入，简介用于生成文件名。
- **浏览和分享**：在“快速日志”侧边栏打开日志，或复制日志引用、完整路径和日志 ID。
- **自定义目录**：按工作区选择日志目录，支持相对路径和绝对路径。
- **Agent 查询**：通过引用直接读取，或用 CLI 按 ID、文件名查询和列出最近的日志。

[下载 0.2.0 交付包](dist/FastLog-0.2.0.zip) · [更新记录](fastlog/CHANGELOG.md) · [扩展使用说明](fastlog/README.md) · [Agent Skill](fastlog/skills/fastlog/SKILL.md) · [贡献指南](CONTRIBUTING.md)

## 安装

需要 VS Code 1.96 或更新版本。从上面的链接下载 ZIP 并解压，然后安装其中的 `fastlog-workspace-0.2.0.vsix`。VSIX 是扩展安装文件，不需要再次解压。

### Windows 默认 Profile

在 VS Code 中打开扩展视图，点击右上角 `...`，选择 **Install from VSIX...（从 VSIX 安装）**，然后选中解压后的 VSIX。请先确认当前窗口使用的是要安装的 Profile。

也可以在 Windows PowerShell 中安装。下面假设 ZIP 已下载到当前目录，且交付包保持现有的顶层目录结构：

```powershell
Expand-Archive -LiteralPath .\FastLog-0.2.0.zip -DestinationPath .
code --install-extension ".\FastLog-0.2.0\fastlog-workspace-0.2.0.vsix" --force
```

如果终端找不到 `code`，可使用上面的图形界面安装方式。

### Windows 指定 Profile

先在 VS Code 的“管理”（齿轮）→“配置文件”中创建目标 Profile，并切换到该 Profile；如果已经创建，直接切换到现有 Profile。指定 Profile 安装扩展的命令要求该 Profile 已存在。

随后使用 **Install from VSIX...**；或者在解压 ZIP 的目录运行：

```powershell
code --profile "new (clang)" --install-extension ".\FastLog-0.2.0\fastlog-workspace-0.2.0.vsix" --force
code --profile "new (clang)" --list-extensions --show-versions
```

将 `new (clang)` 换成 VS Code 中实际显示的 Profile 名称。名称含空格或括号时保留引号；安装成功后，列表中应包含 `local.fastlog-workspace@0.2.0`。

### WSL 工作区

1. 在 Windows VS Code 中安装微软的 [WSL 扩展](https://code.visualstudio.com/docs/remote/wsl)，并切换到要使用的 Profile。
2. 执行 `WSL: Connect to WSL` 或 `WSL: Reopen Folder in WSL`，在 WSL 窗口中打开项目文件夹。
3. 在该 WSL 窗口的扩展视图中选择 **Install from VSIX...**，选中解压后的 FastLog VSIX。若文件选择器显示 WSL 文件系统，可通过实际挂载路径访问 Windows 上的安装包，例如 `/mnt/c/...`。
4. 检查扩展视图中 FastLog 位于对应的 **WSL** 分组，按提示重新加载窗口；也可执行 `Developer: Show Running Extensions`，确认 FastLog 运行在远端扩展宿主中。

FastLog 直接读写工作区文件。在 WSL 工作区中，请确保它在 WSL 扩展宿主运行；仅确认 Windows 本地 Profile 中安装成功，不能代替远端检查。远端窗口中的绝对日志目录应使用 WSL 路径。

安装后打开一个文件夹，在命令面板确认能找到 `FastLog: 保存日志`。升级后如果命令或版本没有更新，关闭所有 VS Code 窗口再重新打开。

## 快速上手

1. 在任意程序中复制日志文本。
2. 在已打开文件夹的 VS Code 中点击底部状态栏 `⚡ FastLog`。输入框标题显示保存目录，占位文字预览默认简介。
3. 直接按回车，使用正文首个非空行作简介；也可改填一句简介。按 `Esc` 不写文件。保存成功后，可在通知中选择“复制日志引用”或“打开日志”。

也可用 `Ctrl+Alt+L`（macOS 为 `Cmd+Alt+L`）、命令面板的 `FastLog: 保存日志` 或“快速日志”视图的 `+`。保存不会改写剪贴板；要把路径发给 Agent 时再点“复制日志引用”。

例如，简介为“蓝牙重连失败”时，文件名可能为 `20261129-013025-蓝牙重连失败.log`。时间戳使用本地时间，精确到秒；同一秒内再次保存会使用 `20261129-013025-2-蓝牙重连失败.log` 等文件名，避免覆盖。侧边栏会递归列出目录中的 `.log` 文件，也能打开手动放入的日志。

## 日志目录

运行 `FastLog: 选择日志目录`，或点击“快速日志”视图顶部的文件夹按钮。单文件夹工作区中，选择结果保存在工作区的 `.vscode/settings.json`；也可以直接编辑：

```json
{
  "fastlog.logDirectory": "device-logs/ble"
}
```

相对路径以工作区根目录为基准；也支持该扩展宿主所在系统的绝对路径。目录不存在时，保存日志会自动创建。运行 `FastLog: 恢复默认日志目录` 可清除工作区层的设置；若其他设置层仍配置了该项，VS Code 会按设置优先级取值。

多根工作区中，先点目标文件夹中的编辑器再选择目录。选择结果写入该文件夹的 `.vscode/settings.json`，不会更改其他根；没有活动工作区文件时使用第一个根。侧栏会跟随活动根切换。以前写入 `.code-workspace` 的目录仍按 VS Code 的设置优先级生效；需要 CLI 使用相同位置时，为对应文件夹选择一次目录。

## 给 Agent 使用

保存后复制引用并交给 Agent，例如：

```text
日志：logs/20261129-013025-蓝牙重连失败.log
```

工作区内的日志使用相对路径，工作区外的日志使用绝对路径；相对路径以对应工作区根目录为基准。也可以参考 [Agent Skill](fastlog/skills/fastlog/SKILL.md) 按 ID 查询。

CLI 需要 Node.js 和已编译的 `dist/logStore.js`。从源码使用时，在仓库的 `fastlog/` 目录执行：

```powershell
npm ci
npm run build
node cli/fastlog.js find 20261129-013025 --workspace "D:\你的项目"
node cli/fastlog.js find 20261129-013025-2 --workspace "D:\你的项目"
node cli/fastlog.js recent 20 --workspace "D:\你的项目"
```

将示例工作区替换为实际路径。在 WSL 运行 CLI 时，使用 WSL 可访问的 CLI 和工作区路径。

- `find` 按 ID 或日期前缀查询时只检查日志的时间戳。带 `.log` 的查询按完整文件名匹配，普通关键词可以匹配简介。唯一命中时输出绝对路径，未找到或有多个候选时返回非零状态，候选输出到标准错误。
- 同一秒保存的日志共享时间戳。可用 `20261129-013025-1` 查第一份，`20261129-013025-2` 查第二份。跨目录仍有多个候选时，使用复制的完整引用。
- `recent` 按时间和同秒序号倒序输出 JSON 数组，包含 `id`、`summary`、`path` 和 `reference`。Agent 可直接读取返回的 `path`。

CLI 的目录设置只读取目标文件夹中的 `.vscode/settings.json`，不会读取用户、Profile 或 `.code-workspace` 中的设置；未配置时使用 `logs/`。已经拿到 `日志：路径` 时，也可以直接读取该文件。

## 从源码开发

源码位于 [`fastlog/`](fastlog/)。准备 Node.js 22 或更新版本、npm 和 VS Code 后：

```bash
git clone https://github.com/York989/FastLogSave.git
cd FastLogSave/fastlog
npm ci
npm run check
npm test
```

调试扩展、运行 CLI 冒烟测试和 VS Code 集成测试的步骤见[贡献指南](CONTRIBUTING.md)。

## 许可证与贡献

本项目采用 [MIT 许可证](LICENSE)。欢迎阅读[贡献指南](CONTRIBUTING.md)，或通过 [GitHub Issues](https://github.com/York989/FastLogSave/issues) 反馈问题。
