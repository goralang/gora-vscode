# Gora for VS Code

在 VS Code 中编辑、运行和测试 `.gr` 文件。扩展把语言分析和项目操作交给本机的 `gorac`，不下载或捆绑编译器。使用 [Gora v2.2.0](https://github.com/goralang/Gora/releases/tag/v2.2.0) 时，打开文件即可启用原生语言服务，无需 Python。

## 安装

1. 安装 VS Code 1.99 或更高版本和 [Gora SDK](https://github.com/goralang/Gora/releases/latest)。在终端运行 `gorac version`。运行程序、测试和开发服务还需 [Clang 与系统链接环境](https://github.com/goralang/Gora/blob/main/docs/guides/llvm.md)。
2. 从 [GitHub Releases](https://github.com/goralang/gora-vscode/releases/latest) 下载 `.vsix` 和 `SHA256SUMS`。核对 SHA-256 后，在扩展视图的“…”菜单选择“从 VSIX 安装”。也可以在下载目录运行以下命令。

```sh
code --install-extension ./gora-vscode-0.2.0.vsix
```

3. 打开可信文件夹中的 `.gr` 文件。使用 SSH、WSL 或开发容器时，请在工作区所在环境安装扩展和 SDK。扩展不会在不受信任的工作区启动工具。

如果 VS Code 找不到命令，先[设置 PATH](https://github.com/goralang/Gora/blob/main/docs/guides/llvm.md#设置环境变量) 并重启编辑器，或在用户设置 JSON 中指定可执行文件的绝对路径。Windows 默认安装位置形如 `C:/Users/用户名/AppData/Local/Programs/Gora/gorac.exe`。路径里可包含空格，不要附加命令参数。

```json
{
  "gora.compilerPath": "/opt/gora/gorac"
}
```

## 第一次运行

将下面的程序保存为 `main.gr`。点击编辑器右上角的运行按钮，终端应输出 `42`。把 `21` 改成 `bad`，原生语言服务会在保存前报告 E011。恢复后在 `twice` 调用处按 F12 跳转到定义。

```gora
twice(n) => n + n

main() => {
    print(twice(21))
}
```

查看状态栏中的语言状态，确认正在使用原生服务、外部服务或 CLI。在命令面板搜索 `Gora`。命令和设置支持简体中文与英文。

| 操作 | 交给工具链的工作 |
| --- | --- |
| 运行 / Run | `gorac run` |
| 启动开发服务器 / Start Development Server | `gorac dev`，用 Ctrl+C 或终止任务停服 |
| 测试项目 / Test Project | 在最近的 `gora.toml` 所在目录执行 `gorac test` |
| 测试项目并统计覆盖率 / Test Project with Coverage | `gorac test --cover`，在任务终端查看行和分支覆盖率 |
| 检查工作区 / Check Workspace | 在最近的 `gora.work` 所在目录执行 `gorac work check` |
| 测试工作区 / Test Workspace | `gorac work test`，由工具链选择成员和并行度 |
| 重启语言服务器 / Restart Language Server | 重新读取设置和 SDK 版本，恢复语言服务 |
| 检查 / Check | 仅 CLI 模式可用，执行 `gorac check` 并在问题面板显示源码位置和附注 |
| 格式化文档 / Format Document | 使用语言服务，或由 CLI 对临时副本执行 `gorac fmt`，保留撤销记录 |

## 项目与工作区

使用 Gora 2.2 或更高版本，在新目录创建两个项目并建立工作区。

```sh
gorac init api
gorac init client
gorac work init api client
code .
```

打开 `api/src/lib.gr`，选择“测试项目”只测试 `api`，选择“测试工作区”会测试两个成员。扩展从当前文件向上查找清单，止于所在的 VS Code 文件夹。要使用上层的 `gora.work`，请打开包含它的目录。扩展不会自动下载依赖，首次使用请按[项目指南](https://github.com/goralang/Gora/blob/main/docs/guides/projects.md)自行执行 `gorac install`。

运行和开发服务优先使用 `gora.entry` 指定的文件，工作目录为 VS Code 文件夹。留空时使用最近的项目根目录，由 `gorac` 选择默认入口。没有项目时使用当前文件。任务读取磁盘内容，执行前请保存改动。

## 语言服务与格式化

`gora.languageServer` 默认为 `auto`。显式配置的 `gora.serverPath` 优先。未指定时，扩展通过 `gorac version` 识别 2.2 及以上版本，启动 `gorac lsp --stdio`。旧版、无法识别版本或启动失败时使用 CLI。切换模式、编译器、服务器路径或参数后自动重新连接。原地升级 SDK 后可执行“重启语言服务器”。

原生服务支持未保存诊断、补全、悬停、定义、格式化及[有限范围的重命名](https://github.com/goralang/Gora/blob/main/docs/guides/lsp.md)。工作区内的 `.gr`、`gora.toml`、`gora.lock` 和 `gora.work` 变化会通知原生服务。打开以下可选设置可启用类型警告和保存时格式化。

```json
{
  "gora.warnTypes": true,
  "[gora]": {
    "editor.defaultFormatter": "goralang.gora-vscode",
    "editor.formatOnSave": true
  }
}
```

- **原生服务**　`gora.warnTypes` 默认关闭。开启后传入 `--warn-types`，同一窗口共用该设置。升级到 2.2 后可删除旧的 `gora.serverPath` 和 `gora.serverArgs`，只保留 `gora.compilerPath`。
- **外部服务**　将 `gora.serverPath` 设为绝对路径，`gora.serverArgs` 逐项传参。扩展不追加参数。若手动接入 Gora 2.1.1 的服务，需要 Python 3.10+，参数为 `["lsp", "--stdio"]`。
- **CLI**　要禁用语言服务，在用户设置中指定 `"gora.languageServer": "cli"`。默认手动检查当前文件。在工作区设置中指定 `"gora.entry": "src/main.gr"` 后，保存本文件夹中的 Gora 文件会自动检查该入口。`gora.warnTypes` 控制 CLI 检查的可选警告。

## 开发与验证

使用 Node.js 24 和 npm。`npm run package` 将扩展打包为 `gora-vscode.vsix`。扩展宿主测试使用独立的临时配置，需要 VS Code、Gora 2.2+ 和本机编译环境。可用 `VSCODE_EXECUTABLE` 指定 VS Code 可执行文件。

```sh
npm ci
npm test
GORAC=/absolute/path/to/gorac npm run test:editor
npm run package
```

[变更记录](CHANGELOG.md) · [Apache-2.0](LICENSE) · [NOTICE](NOTICE)
