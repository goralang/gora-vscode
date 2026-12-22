# Gora for VS Code

在 VS Code 中编辑 `.gr` 文件。扩展负责把编辑器操作交给本机工具，检查、格式化和运行使用项目所选的 `gorac`。从 Gora v2.1.1 起，可接入 SDK 自带的 [语言服务](#接入语言服务器)，在未保存时获得诊断、补全、悬停与定义跳转。

## 安装

1. 安装 VS Code 1.99 或更高版本和 [Gora SDK](https://github.com/goralang/Gora/releases/latest)。运行程序和启动开发服务器还需要 [Clang 与系统链接环境](https://github.com/goralang/Gora/blob/main/docs/guides/llvm.md)。
2. 用 **Extensions: Install from VSIX…** 选择 `gora-vscode.vsix`，或运行 `code --install-extension ./gora-vscode.vsix`。从源码打包见下文。
3. 打开可信工作区中的 `.gr` 文件。如果当前环境的 PATH 中没有 `gorac`，在 VS Code 用户设置中指定可执行文件的绝对路径。Windows 请使用 `gorac.exe`。

```json
{
  "gora.compilerPath": "/opt/gora/gorac"
}
```

## 使用编译器

将以下内容保存为 `main.gr`，用命令面板执行 **Gora: Check**，再执行 **Gora: Run**，终端应输出 `42`。

```gora
main() => {
    print(42)
}
```

| 编辑器操作 | 转发目标 |
| --- | --- |
| Format Document | `gorac fmt` 处理当前缓冲区的临时副本，返回可撤销的编辑，支持保存时格式化 |
| Gora: Check | `gorac check` 检查磁盘上的入口，问题面板显示错误码、文件、位置和附注 |
| Gora: Run | 在 VS Code 任务终端运行 `gorac run` |
| Gora: Start Development Server | 用 `gorac dev` 启动本地 HTTP 开发服务。按 Ctrl+C 或执行 Tasks: Terminate Task 停止 |

单文件默认使用当前文件，手动检查。多模块项目请在工作区的 `.vscode/settings.json` 指定相对入口，避免将库文件单独当作程序检查。设置后，每次保存该文件夹中的 Gora 文件都会重新检查入口。运行和开发命令也使用该入口，工作目录为工作区文件夹。请先保存相关依赖。

```json
{
  "gora.entry": "src/main.gr",
  "gora.warnTypes": true,
  "[gora]": {
    "editor.defaultFormatter": "goralang.gora-vscode",
    "editor.formatOnSave": true
  }
}
```

`gora.warnTypes` 默认关闭，开启后使用 Gora 2.1 起提供的 `check --warn-types`。检查只显示编译器返回的首个问题。源码位置按 Unicode 码点转换为 VS Code 的 UTF-16 列。扩展提供基础词法着色、行注释和括号配对，不维护类型规则或标准库列表。

## 接入语言服务器

默认使用 CLI。要启用 [Gora v2.1.1 的实验性语言服务](https://github.com/goralang/Gora/blob/main/docs/guides/lsp.md)，先准备 Python 3.10+，再在**用户设置**中填写以下内容。两处路径都换成 SDK 中的 `gorac` 绝对路径，Windows 下使用 `gorac.exe`。

```json
{
  "gora.compilerPath": "/opt/gora/gorac",
  "gora.serverPath": "/opt/gora/gorac",
  "gora.serverArgs": ["--lang=zh", "lsp", "--stdio", "--warn-types"]
}
```

执行 **Developer: Reload Window** 后生效。打开 SDK 中的 `examples/modules.gr`，在 `twice` 上按 F12 应跳转到定义。将 `21` 改成 `bad`，应在保存前看到 E011。移除参数中的 `--warn-types` 可关闭可选警告。

也可以将路径和参数换成兼容的外部语言服务器。客户端通过标准输入输出传输 LSP，参数逐项原样传递。服务器接管诊断和格式化，扩展停止注册对应的编译器功能。悬停、补全、跳转等取决于服务器。运行与开发服务仍使用 `gorac`。清空 `gora.serverPath` 后重新加载即可切回。

兼容现有 CLI 或 LSP 协议的语言更新通常只需升级工具链并重新加载窗口。新增编辑器命令、协议不兼容变化或基础着色调整仍可能需要升级扩展。扩展不下载或捆绑编译器，不在不受信任的工作区启动工具。

## 开发与测试

使用 Node.js 24 与 npm，运行以下命令。

```sh
npm ci
npm test
npm run package
```

扩展宿主测试使用本机 VS Code 和独立临时配置，分别验证 CLI、测试用外部服务和真实的 `gorac lsp`。准备 Python 3.10+，将 `GORAC` 设为 2.1.1 或以上版本编译器的绝对路径。默认通过 `code` 启动，可用 `VSCODE_EXECUTABLE` 指定编辑器可执行文件。

```sh
GORAC=/absolute/path/to/gorac npm run test:editor
```

许可证与 Gora 相同，采用 [Apache-2.0](LICENSE)。参见 [NOTICE](NOTICE)。
