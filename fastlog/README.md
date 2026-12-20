# FastLog 快速日志

FastLog 是一个本地 VS Code 插件。它把剪贴板里的日志原样保存为 `.log` 文件，并生成 Agent 可以直接使用的日志引用。

## 直接使用

1. 在任意程序里复制完整日志。
2. 回到已经打开文件夹的 VS Code，点击底部状态栏的 `⚡ FastLog`。
3. 看一眼输入框中的目标目录和简介预览。直接按回车使用正文首个非空行命名，或输入自己的简介再按回车。按 `Esc` 不写文件，也不会改动剪贴板。

保存成功后，右下角通知提供“复制日志引用”和“打开日志”。也可使用命令面板 `FastLog: 保存日志`、编辑器标题栏的 `+`、左侧“快速日志”面板的 `+`，或 `Ctrl+Alt+L`（macOS 为 `Cmd+Alt+L`）。剪贴板没有文本时先复制日志，再使用任一入口。

例如输入简介“蓝牙重连失败”，文件会保存为：

```text
20261129-013025-蓝牙重连失败.log
```

时间戳采用本地时间，精确到秒。相同秒内再次保存会追加 `-2`、`-3` 等序号，不覆盖已有文件。日志内容按原样写入，不添加标题或元数据。

左侧“快速日志”按时间倒序展示日志，同一秒内序号大的排在前面。单击打开文件，行内按钮复制 `日志：logs/文件名.log` 或绝对路径，右键可复制时间戳 ID。持续向已有日志追加内容时，侧栏不会重复扫描目录。

## 选择保存目录

默认保存到当前工作区的 `logs/`。目录只需要设置一次，之后每次保存都会使用它。

在命令面板执行 `FastLog: 选择日志目录`，也可以点击左侧“快速日志”面板顶部的文件夹图标。选好后会写入当前工作区的 `.vscode/settings.json`：

```jsonc
{
  "fastlog.logDirectory": "logs"
}
```

也可以直接编辑该设置。支持工作区内的相对路径，以及本机绝对路径。目录不存在时会自动创建；日志面板会递归展示其中的 `.log` 文件，跳过 `.git`、`node_modules` 和 `.vscode-test` 子目录。设置修改后，面板自动刷新。

要清除当前文件夹的目录设置，执行 `FastLog: 恢复默认日志目录`；若其他设置层也未配置，则恢复为 `logs/`。

多根工作区下，先点目标文件夹中的编辑器再选目录。设置写入该根的 `.vscode/settings.json`，CLI 也会读取它；侧栏跟随活动根切换。未选择文件夹级目录时，VS Code 仍可使用已有的 `.code-workspace` 或用户设置，CLI 不读取这些层。

## 安装

要求 VS Code 1.96 或更新版本。安装包：`fastlog-workspace-0.2.0.vsix`。

先解压交付压缩包。解压后**不要再次解压 VSIX**，直接在下面的终端执行命令。

### Windows：默认 Profile

在 PowerShell 中进入交付包目录：

```powershell
cd "D:\FastLog-0.2.0"
code --install-extension ".\fastlog-workspace-0.2.0.vsix" --force
```

也可以使用界面安装：扩展面板 → 右上角 `...` → `Install from VSIX...` → 选择交付包里的 `.vsix`。

### Windows：指定 Profile

`--profile` 后面填写**已经在 VS Code 中创建的 Profile 名称**，例如 `new`、`clangd`、`new (clang)`。名称区分大小写；如果提示 `Profile not found`，先在 VS Code 中创建该 Profile。

```powershell
# 将 new 替换为实际 Profile 名称
code --profile "new" --install-extension ".\fastlog-workspace-0.2.0.vsix" --force
```

Profile 名称含空格或括号时必须加引号：

```powershell
code --profile "new (clang)" --install-extension ".\fastlog-workspace-0.2.0.vsix" --force
```

验证当前 Profile 的安装结果：

```powershell
code --profile "new" --list-extensions --show-versions
```

输出中应包含：

```text
local.fastlog-workspace@0.2.0
```

### WSL

用 Windows VS Code 连接 WSL 时，先切换到所用 Profile，再执行 `WSL: Connect to WSL` 或 `WSL: Reopen Folder in WSL` 打开 WSL 项目。在 WSL 窗口的扩展面板选择 **Install from VSIX...**，安装解压后的 VSIX，并检查扩展位于对应的 WSL 分组。也可以执行 `Developer: Show Running Extensions`，确认 FastLog 运行在远端扩展宿主中。

也可以在已连接该 WSL 工作区的 VS Code 集成终端中进入 VSIX 所在目录，使用远端 CLI 安装：

```bash
# 假设 VSIX 已复制到 WSL 中的 ~/fastlog/ 目录
cd ~/fastlog
code --install-extension "./fastlog-workspace-0.2.0.vsix" --force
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
node cli/fastlog.js find 20261129-013025-2 --workspace "D:\你的项目"
node cli/fastlog.js recent 20 --workspace "D:\你的项目"
```

- `find` 按 ID 或日期前缀查询时只检查时间戳，避免命中简介里提到的其他 ID。带 `.log` 的查询按完整文件名匹配，普通关键词可以匹配简介。
- 同一秒保存的日志共享时间戳。查询时追加 `-1` 可指定第一份，即使文件名里省略了这个序号。追加 `-2` 可指定第二份。唯一命中时只输出绝对路径，未找到或有多个候选时返回失败并显示原因或候选。
- `recent` 按时间和同秒序号倒序输出 JSON 数组，包含 `id`、`summary`、`path`、`reference`。建议 Agent 直接读取 `path`。
- 查询会读取该工作区 `.vscode/settings.json` 中的 `fastlog.logDirectory`。

Agent 使用说明见插件安装目录的 `skills/fastlog/SKILL.md`，或交付包的 `source/skills/fastlog/SKILL.md`。如果单独复制 Skill，还需让其中的 CLI 路径指向插件安装目录或已构建的源码目录。

## 交付包内容

- `fastlog-workspace-0.2.0.vsix`：可直接安装的插件。
- `README.md`：本说明。
- `LICENSE`：MIT 许可。
- `CHANGELOG.md`：版本变化。
- `source/`：完整 TypeScript 源码、CLI、Agent Skill 和测试。

## 发布到 VS Code 扩展市场

上架后，其他人在 VS Code 扩展面板搜索 “FastLog 快速日志” 即可安装。

### 首次准备

1. 用 Microsoft 账号登录 [Marketplace 发布者管理页](https://marketplace.visualstudio.com/manage)。
2. 左侧点 **Create publisher**，填写 **ID** 和 **Name**。ID 是唯一标识，创建后不能修改。
3. 把本目录 `package.json` 中的 `"publisher": "local"` 改成你创建的 publisher ID。
4. 扩展 ID 随之变为 `<publisher ID>.fastlog-workspace`。之前用 VSIX 本地安装的旧 ID 版本不会自动升级，需要在扩展面板卸载旧版，避免两个版本同时启用。

### 方式一：网页上传（无需令牌）

```bash
npm ci
npm run package
```

在管理页选择 publisher，点 **New extension** → **Visual Studio Code**，上传生成的 `.vsix`。之后每次发新版把 `package.json` 的 `version` 加一，再打包上传。

### 方式二：GitHub Actions 自动发布（推荐，无需保存令牌）

1. 在管理页打开 publisher，选 **Trusted Publishing** → **Create**，填写：
   - Repository owner：`York989`
   - Repository：`FastLogSave`
   - Workflow：`publish-marketplace.yml`
   - Environment：留空
2. 在 GitHub 仓库的 Actions 页面手动运行 **Publish FastLog to Marketplace**。

该流程会先跑编译检查、单测和 CLI 冒烟测试，再打包并发布，凭据由 Marketplace 短期签发，GitHub 里不需要保存任何 PAT。

工作流里固定使用 `@vscode/vsce@4.1.1`（`--oidc` 从 4.x 起提供，仓库开发依赖中的 3.9.2 不支持该参数）。

## 开发验证

需要 Node.js 22 或更新版本。在 `source/` 目录执行：

```bash
npm ci
npm run check
npm test
npm run test:integration
```

默认集成测试在临时工作区启动真实 VS Code Extension Host，验证带参保存、文件内容、打开日志、自定义目录和多根工作区切换，不读写个人剪贴板。要验证状态栏点击、真实剪贴板、回车保存与 Esc 取消，请参阅源码中的 `test/integration/README.md`，在独立 Xvfb 显示环境中测试最终 VSIX。
