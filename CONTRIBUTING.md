# 贡献指南

感谢帮助改进 FastLog。扩展源码、CLI 和测试位于仓库的 `fastlog/` 目录。提交改动前，请先阅读 [README](README.md)，并在相关范围内运行下面的检查。

## 准备环境

- Git、Node.js 22 或更新版本，以及 npm。Node.js 22 满足当前锁定的开发依赖要求。
- VS Code 1.96 或更新版本；扩展主机集成测试需要可用的图形桌面。
- 首次安装依赖需要访问 npm 配置的包仓库；首次运行集成测试可能需要联网下载测试用 VS Code。

克隆仓库并安装依赖：

```bash
git clone https://github.com/York989/FastLogSave.git
cd FastLogSave/fastlog
npm ci
```

以下命令均在 `fastlog/` 目录运行。

## 构建与验证

```bash
npm run check
npm test
node test/smoke.js
npm run test:integration
```

- `npm run check` 编译 TypeScript，并检查 `cli/fastlog.js` 的 JavaScript 语法。
- `npm test` 重新编译并运行单元测试，覆盖保存、命名和日志列表等行为。
- `node test/smoke.js` 验证 CLI 查询与日志内容；它依赖前面命令生成的 `dist/`。
- `npm run test:integration` 编译并分别启动单根、双根工作区的 VS Code Extension Host，检查扩展注册、带参保存、落盘内容、打开日志、切换活动根和按根重置目录。

集成测试使用临时工作区和独立的 VS Code 用户数据目录，默认不读写系统剪贴板。要检查真实剪贴板、回车保存或取消操作，请使用[隔离图形环境及 VSIX 实测说明](fastlog/test/integration/README.md)。若图形环境或下载条件不可用，请在提交说明中注明未运行的检查及原因。

只需编译时可运行 `npm run build`；开发时可运行 `npm run watch` 持续编译。

检查安装包和交付压缩包需要 PowerShell 7：

```powershell
npm run package
npm run test:delivery
```

`test:delivery` 从 Git 跟踪的源码构建隔离测试目录，验证交付包、版本和校验和，检查工作区设置未被打包，并用 VSIX 内的 CLI 重跑查询测试。生成正式交付压缩包可在 `fastlog/` 执行 `./build-delivery.ps1`。

## 调试扩展

1. 用 VS Code **直接打开 `fastlog/` 文件夹**，以便使用其中的 `.vscode/launch.json` 和任务配置。
2. 安装依赖后按 `F5`，或在“运行和调试”中选择 `运行 FastLog 插件`。启动任务会先执行 `FastLog: 编译`。
3. 在新打开的 Extension Development Host 窗口中打开一个测试文件夹，复制一些日志，运行 `FastLog: 保存日志`，检查保存结果和侧边栏。
4. 在原窗口的 `src/` 中设置断点，或在开发宿主中通过 `Developer: Show Running Extensions` 和 `Developer: Toggle Developer Tools` 排查问题。

验证自定义目录时，可以在测试文件夹的 `.vscode/settings.json` 中设置 `fastlog.logDirectory`，然后检查文件保存位置和 CLI 查询结果。涉及多根工作区或 WSL 的改动，也请分别在对应环境中验证。

## 提交 Issue 或改动

提交前先查看 [Issues](https://github.com/York989/FastLogSave/issues)，避免重复；新问题可从 [New issue](https://github.com/York989/FastLogSave/issues/new) 提交。请尽量提供：

- FastLog 和 VS Code 版本、操作系统；涉及远端时说明 WSL 发行版、Profile 和扩展的运行位置。
- 可复现的操作步骤、期望结果和实际结果；目录问题请说明 `fastlog.logDirectory` 的配置位置和路径类型。
- 相关错误信息或经过脱敏的最小日志，并移除账号、令牌、个人路径等敏感信息。

提交 Pull Request 时，请说明改动目的、验证命令及结果；行为变化尽量附上可复现的测试或手动验证步骤。
