---
name: fastlog
description: 当用户提供日志 ID、日志引用（日志：<路径>）或要求查找 FastLog 保存的日志时使用。通过 CLI 按 ID 定位日志文件，避免全仓库盲扫。
---

# FastLog 日志查询

FastLog 是 VS Code 插件，把粘贴的日志保存为 `<时间戳ID>-<简介>.log`，默认放在工作区 `logs/`，可在 `.vscode/settings.json` 的 `fastlog.logDirectory` 中修改。日志 ID 形如 `20261129-013025`（本地时间，精确到秒）。

## 使用顺序

1. **用户已给出 `日志：<路径>`**：直接读取该文件。相对路径基于工作区根目录，不要重新搜索。
2. **用户只给 ID 或简介**：先用 CLI 查出绝对路径，再读取。
3. **用户要最近的日志**：用 `recent` 列出，直接读取结果中的 `path`。同秒日志可能共享 ID。

## CLI

CLI 位于本 Skill 所在插件的 `cli/fastlog.js`（相对本文件为 `../../cli/fastlog.js`）。已安装的 VSIX 包含构建产物；从源码运行时需先在插件目录执行 `npm ci` 和 `npm run build` 生成 `dist/`。如果单独复制本 Skill，请使用插件安装目录或已构建源码目录中的 CLI。

```bash
# 在插件目录执行，替换示例路径为实际工作区
# 唯一匹配：stdout 只输出绝对路径
node cli/fastlog.js find 20261129-013025 --workspace "/path/to/project"
node cli/fastlog.js find 20261129-013025-2 --workspace "/path/to/project"
node cli/fastlog.js find "20261129-013025-蓝牙连接失败.log" --workspace "/path/to/project"
node cli/fastlog.js find "日志：logs/20261129-013025-蓝牙连接失败.log" --workspace "/path/to/project"
node cli/fastlog.js find 20261129-01302 --workspace "/path/to/project"

# 最近 10 条，stdout 输出 JSON：id / summary / path / reference
node cli/fastlog.js recent 10 --workspace "/path/to/project"

# Windows 工作区示例
node cli/fastlog.js find 20261129 --workspace "D:/proj"
```

- 退出码 `0` 表示成功；`1` 表示无匹配、多匹配或日志目录不存在，候选列表输出到 stderr。
- ID 可只写前缀（如 `20261129`）。时间戳相同的日志可加序号区分，`-1` 表示首条，即使文件名省略了序号。带 `.log` 时匹配完整文件名。
- ID 未命中时，说明该目录中没有对应的时间戳或序号。简介中出现相同数字的日志可能属于其他时间。

## 规则

- 不要用 `grep`/`find` 全仓库盲扫，也不要凭猜测拼路径。
- 多匹配时把候选路径发给用户确认，或改用更完整的 ID / 文件名。
- 拿到绝对路径后直接读文件；除非用户要求，不要把整份日志贴进对话。
