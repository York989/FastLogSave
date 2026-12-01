# FastLog 快速日志

FastLog 是一个本地 VS Code 插件。它把剪贴板里的日志原样保存为 `.log` 文件，并生成 Agent 可以直接使用的日志引用。

## 直接使用

1. 在任意程序里复制完整日志。
2. 回到已经打开文件夹的 VS Code，按 `Ctrl+Shift+P`。
3. 输入并选择 `FastLog: 保存日志`。
4. 输入一句简介（也可留空），按回车。

保存成功后，右下角通知提供“复制日志引用”和“打开日志”。状态栏 `⚡ FastLog`、编辑器标题栏的 `+`、左侧活动栏“快速日志”面板的 `+` 也可启动保存；快捷键为 `Ctrl+Alt+L`（macOS 为 `Cmd+Alt+L`）。

例如输入简介“蓝牙重连失败”，文件会保存为：

```text
20261129-013025-蓝牙重连失败.log
```

时间戳采用本地时间，精确到秒。相同秒内再次保存会追加 `-2`、`-3` 等序号，不覆盖已有文件。日志内容按原样写入，不添加标题或元数据。

左侧“快速日志”按时间倒序展示日志。单击打开文件；行内按钮复制 `日志：logs/文件名.log` 或绝对路径；右键可复制纯日志 ID。

## 选择保存目录

默认保存到当前工作区的 `logs/`。目录只需要设置一次，之后每次保存都会使用它。

在命令面板执行 `FastLog: 选择日志目录`，也可以点击左侧“快速日志”面板顶部的文件夹图标。选好后会写入当前工作区的 `.vscode/settings.json`：

```jsonc
{
  "fastlog.logDirectory": "logs"
}
```

也可以直接编辑该设置。支持工作区内的相对路径，以及本机绝对路径。目录不存在时会自动创建；日志面板会递归展示其中的 `.log` 文件。设置修改后，面板自动刷新。

要清除工作区层的目录设置，执行 `FastLog: 恢复默认日志目录`；如果其他设置层没有配置该项，则恢复为 `logs/`。

多根工作区下，目录选择写入整个工作区设置，可能保存在 `.code-workspace` 文件中，也可能被文件夹级设置覆盖。CLI 只读取目标文件夹的 `.vscode/settings.json`；需要插件与 CLI 使用相同目录时，请在该文件中设置 `fastlog.logDirectory`。

## 安装

要求 VS Code 1.96 或更新版本。安装包：`fastlog-workspace-0.1.8.vsix`。

先解压交付压缩包。解压后**不要再次解压 VSIX**，直接在下面的终端执行命令。

### Windows：默认 Profile

在 PowerShell 中进入交付包目录：

```powershell
cd "D:\FastLog-0.1.8"
code --install-extension ".\fastlog-workspace-0.1.8.vsix" --force
```

也可以使用界面安装：扩展面板 → 右上角 `...` → `Install from VSIX...` → 选择交付包里的 `.vsix`。

### Windows：指定 Profile

`--profile` 后面填写**已经在 VS Code 中创建的 Profile 名称**，例如 `new`、`clangd`、`new (clang)`。名称区分大小写；如果提示 `Profile not found`，先在 VS Code 中创建该 Profile。

```powershell
# 将 new 替换为实际 Profile 名称
code --profile "new" --install-extension ".\fastlog-workspace-0.1.8.vsix" --force
```

Profile 名称含空格或括号时必须加引号：

```powershell
code --profile "new (clang)" --install-extension ".\fastlog-workspace-0.1.8.vsix" --force
```

验证当前 Profile 的安装结果：

```powershell
code --profile "new" --list-extensions --show-versions
```

输出中应包含：

```text
local.fastlog-workspace@0.1.8
```

### WSL

用 Windows VS Code 连接 WSL 时，先切换到所用 Profile，再执行 `WSL: Connect to WSL` 或 `WSL: Reopen Folder in WSL` 打开 WSL 项目。在 WSL 窗口的扩展面板选择 **Install from VSIX...**，安装解压后的 VSIX，并检查扩展位于对应的 WSL 分组。也可以执行 `Developer: Show Running Extensions`，确认 FastLog 运行在远端扩展宿主中。

在 Windows PowerShell 中进入交付包目录，然后执行：

```powershell
code --profile "new" --install-extension ".\fastlog-workspace-0.1.8.vsix" --force
```

也可以在 WSL 终端中进入 VSIX 所在目录，使用 VS Code CLI 安装：

```bash
# 假设 VSIX 已复制到 WSL 中的 ~/fastlog/ 目录
cd ~/fastlog
code --profile "new" --install-extension "./fastlog-workspace-0.1.8.vsix" --force
```

安装后应在 WSL 窗口检查扩展的运行位置。日志写入**当前 VS Code 窗口所打开的工作区**；绝对目录应使用扩展宿主所在系统的路径。

### 安装后检查

重新加载 VS Code 窗口，打开一个文件夹，按 `Ctrl+Shift+P`，确认命令列表中存在 `FastLog: 保存日志`。更新后如果仍显示旧版，请确认当前 Profile 已安装新版；必要时完全退出 VS Code 后重新打开。

## Agent 接口

优先把插件复制出来的引用直接交给 Agent：

```text
日志：logs/20261129-013025-蓝牙重连失败.log
```

交付包还提供不依赖 VS Code 的 CLI，需要 Node.js 18 或更新版本。插件安装目录中可直接运行 `cli/fastlog.js`；交付包源码中的位置是 `source/cli/fastlog.js`，首次运行前需在 `source/` 执行 `npm ci` 和 `npm run build`。

在插件安装目录中执行：

```powershell
node cli/fastlog.js find 20261129-013025 --workspace "D:\你的项目"
node cli/fastlog.js recent 20 --workspace "D:\你的项目"
```

- `find` 唯一匹配时只输出日志绝对路径；无匹配或多个匹配时返回失败并显示原因/候选。
- `recent` 输出 JSON 数组，包含 `id`、`summary`、`path`、`reference`。
- 查询会读取该工作区 `.vscode/settings.json` 中的 `fastlog.logDirectory`。

Agent 使用说明见插件安装目录的 `skills/fastlog/SKILL.md`，或交付包的 `source/skills/fastlog/SKILL.md`。如果单独复制 Skill，还需让其中的 CLI 路径指向插件安装目录或已构建的源码目录。

## 交付包内容

- `fastlog-workspace-0.1.8.vsix`：可直接安装的插件。
- `README.md`：本说明。
- `LICENSE`：MIT 许可。
- `source/`：完整 TypeScript 源码、CLI、Agent Skill 和测试。

## 开发验证

需要 Node.js 22 或更新版本。在 `source/` 目录执行：

```bash
npm ci
npm run check
npm test
npm run test:integration
```

集成测试启动真实 VS Code Extension Host，验证扩展注册、剪贴板保存、日志文件内容、日志列表/打开和复制引用。
