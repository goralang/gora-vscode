# Gora for VS Code

在 VS Code 中编辑、运行和测试 `.gr` 文件。在资源管理器、编辑器或文件标签页中右键选择“运行 Gora 文件”，即可在任务终端查看输出。扩展把语言分析和项目操作交给本机的 `gorac`，不下载或捆绑编译器。搭配 [Gora v2.5.0](https://github.com/goralang/Gora/releases/tag/v2.5.0)，还可在[测试视图](#在测试视图运行一个用例)单独运行函数、查看耗时和覆盖率。

## 安装

1. 安装 VS Code 1.99 或更高版本和 [Gora SDK](https://github.com/goralang/Gora/releases/latest)。在终端运行 `gorac version`。运行程序、测试和开发服务还需 [Clang 与系统链接环境](https://github.com/goralang/Gora/blob/main/docs/guides/llvm.md)。
2. 从 [GitHub Releases](https://github.com/goralang/gora-vscode/releases/latest) 下载 `.vsix` 和 `SHA256SUMS`。核对 SHA-256 后，在扩展视图的“…”菜单选择“从 VSIX 安装”。也可以在下载目录运行以下命令。

```sh
code --install-extension ./gora-vscode-0.5.0.vsix
```

3. 打开可信文件夹中的 `.gr` 文件。使用 SSH、WSL 或开发容器时，请在工作区所在环境安装扩展和 SDK。扩展不会在不受信任的工作区启动工具。

如果 VS Code 找不到命令，先[设置 PATH](https://github.com/goralang/Gora/blob/main/docs/guides/llvm.md#设置环境变量) 并重启编辑器，或在用户设置 JSON 中指定可执行文件的绝对路径。Windows 默认安装位置形如 `C:/Users/用户名/AppData/Local/Programs/Gora/gorac.exe`。路径里可包含空格，不要附加命令参数。

```json
{
  "gora.compilerPath": "/opt/gora/gorac"
}
```

## 第一次运行

将下面的程序保存为 `main.gr`。在编辑器正文、标签页或左侧资源管理器中右键单击这个文件，选择**运行 Gora 文件**（Run Gora File）。终端应输出 `42`。把 `21` 改成 `bad`，原生语言服务会在保存前报告 E011。恢复后在 `twice` 调用处按 F12 跳转到定义。

```gora
twice(n) => n + n

main() => {
    print(twice(21))
}
```

右键运行以所选文件的目录为工作目录。即使没有打开文件，也可以在资源管理器中单选一个已保存的 `.gr` 文件运行。若选中的是库文件，请用编辑器右上角的运行按钮启动项目入口。若看不到菜单，请检查文件扩展名和工作区信任状态，更新扩展后可执行“重新加载窗口”。

查看状态栏中的语言状态，确认正在使用原生服务、外部服务或 CLI。在命令面板搜索 `Gora`。命令和设置支持简体中文与英文。

| 操作 | 交给工具链的工作 |
| --- | --- |
| 运行 Gora 文件 / Run Gora File | `gorac run <文件>`，直接运行右键所选文件。命令面板中使用当前文件 |
| 运行 / Run | 编辑器右上角的按钮。依次选择 `gora.entry`、最近的项目入口或当前文件 |
| 启动开发服务器 / Start Development Server | `gorac dev`，用 Ctrl+C 或终止任务停服 |
| 运行文件中的测试 / Run Gora Tests in File | 在 `*_test.gr` 上右键，运行所选文件的全部测试 |
| 刷新 Gora 测试 / Refresh Gora Tests | 使用 2.5 或更高版本重新扫描工作区，更新测试视图 |
| 测试项目 / Test Project | 在最近的 `gora.toml` 所在目录执行 `gorac test` |
| 测试项目并统计覆盖率 / Test Project with Coverage | `gorac test --cover`，在任务终端查看行和分支覆盖率 |
| 检查工作区 / Check Workspace | 在最近的 `gora.work` 所在目录执行 `gorac work check` |
| 测试工作区 / Test Workspace | `gorac work test`，由工具链选择成员和并行度 |
| 重启语言服务器 / Restart Language Server | 重新读取设置和 SDK 版本，恢复语言服务 |
| 检查 / Check | 仅 CLI 模式可用，执行 `gorac check` 并在问题面板显示源码位置和附注 |
| 格式化文档 / Format Document | 使用语言服务，或由 CLI 对临时副本执行 `gorac fmt`，保留撤销记录 |

## 在测试视图运行一个用例

使用 [Gora v2.5.0](https://github.com/goralang/Gora/releases/tag/v2.5.0) 或更高版本。在终端运行 `gorac init demo`，用 VS Code 打开 `demo` 文件夹。将下面的代码保存为 `tests/score_test.gr`。

```gora
import t "std/test"

test_score() => t.equal(40 + 2, 42)

test_score_empty() => t.assert(false, "empty scores")
```

1. 打开左侧“测试”视图，展开 `score_test.gr`，或直接点 `test_score` 行号旁的运行按钮。只有这一例会运行，结果为通过。
2. 右键单击文件，选择**运行文件中的测试**。第一例通过，第二例故意失败。单独运行第二例可以在结果中看到 `empty scores`。把 `false` 改成 `true`，保存并重新运行。
3. 要看覆盖率，在测试视图中对 `gorac init` 生成的 `main_test.gr` 选择“运行测试并显示覆盖率”。打开 `src/lib.gr` 查看命中行。项目中的多个文件若测试同一份库代码，行和分支按命中并集统计。

**发现范围。** 扩展在可信的 VS Code 工作区中递归查找已保存的 `*_test.gr`，跳过隐藏项、符号链接、`vendor`、`dist` 和 `node_modules`。用 `gorac test <文件> --list --json` 解析声明，不执行测试，也不检查导入。保存会更新列表。若文件尚未出现，用“Gora: 刷新 Gora 测试”。测试视图按文件发现，范围可能比命令行自动发现更广。需要严格遵循项目或 `gora.work` 成员范围时，用下文的项目或工作区任务。

**执行与诊断。** 运行时从最近的 `gora.toml` 所在目录启动编译器，没有清单则使用测试文件所在目录。选择部分用例时同时传文件路径和 `--exact`，按声明顺序运行。测试代码以当前用户权限执行，请先保存项目改动。扩展从[结构化报告](https://github.com/goralang/Gora/blob/v2.5.0/docs/spec/02-compiler.md#结构化报告)区分失败、超时和构建错误，程序的输出仅作为日志。单个文件的日志最多显示前 128 Ki 个 UTF-16 代码单元。点击停止可取消本次运行。

| 设置 | 默认值 | 作用 |
| --- | --- | --- |
| `gora.testExplorer` | `true` | 启用测试视图和行号旁的测试操作。设为 `false` 后仍可用任务终端测试 |
| `gora.testTimeout` | `0` | 测试视图的单例时限，单位为毫秒。0 表示不限时。例如 5000 会在 5 秒后终止超时用例，继续下一例 |

Gora 2.2 至 2.4 可继续使用语言服务和原有任务。“运行文件中的测试”会在任务终端执行 `gorac test <文件>`。关闭测试视图集成或选择工作区扫描范围外的测试文件时也使用任务终端。升级 SDK 后，请执行“Gora: 重启语言服务器”以重新识别版本。

## 项目与工作区

使用 Gora 2.2 或更高版本，在新目录创建两个项目并建立工作区。

```sh
gorac init api
gorac init client
gorac work init api client
code .
```

打开 `api/src/lib.gr`，选择“测试项目”只测试 `api`，选择“测试工作区”会测试两个成员。扩展从当前文件向上查找清单，止于所在的 VS Code 文件夹。要使用上层的 `gora.work`，请打开包含它的目录。扩展不会自动下载依赖，首次使用请按[项目指南](https://github.com/goralang/Gora/blob/main/docs/guides/projects.md)自行执行 `gorac install`。

“运行”和“启动开发服务器”优先使用 `gora.entry` 指定的文件，工作目录为 VS Code 文件夹。留空时使用最近的项目根目录，由 `gorac` 选择默认入口。没有项目时使用当前文件。“运行 Gora 文件”始终使用选中的源码，跳过 `gora.entry` 和项目入口。任务读取磁盘内容，执行前请保存改动。

## Gora 2.4 数组标注

扩展支持函数参数和返回值中的 `[int]` 和 `[string]` 着色。搭配 2.4 SDK，原生语言服务会在悬停和补全中显示[数组签名](https://github.com/goralang/Gora/blob/v2.4.0/docs/spec/01-language.md#一维数组标注)。将下面的程序另存为 `scores.gr`，右键运行可输出 `90`。

```gora
second(scores: [int]): int => scores[1]

main() => {
    print(second([80, 90, 100]))
}
```

## Gora 2.3 代码片段与符号搜索

在 `.gr` 文件中输入前缀并选中补全项，按 Tab 切换占位符。也可用“插入代码片段”命令查找 `Gora 2.3`。片段需要 2.3 或更高版本的 SDK，使用 2.2 时仍可编辑、运行和测试原有项目。

| 前缀 | 插入位置 | 默认示例 |
| --- | --- | --- |
| `grfn` | 文件顶层 | `twice(n: int): int => n + n`，在 `main` 中调用 `print(twice(21))` 输出 `42` |
| `grloop` | 函数体 | 遍历 `[-1, 1, 0]`，跳过负数，遇零退出，输出 `1` |
| `grjson` | 文件开头 | 导入 `std/json` 并定义 `readPort`，严格读取整数字段，返回 `result[int, string]`。已有同名导入时只保留一份 |

扩展为小数、科学计数法、函数类型标注和独立的 `break`、`continue` 语句着色。使用 2.3 原生服务时，在可信工作区打开任意 `.gr` 文件，执行“转到工作区中的符号”，即可查找未打开源码中的函数、类型和路由。搜索优先使用未保存的内容。取消搜索后可立即发起新查询。

2.2 原生服务仅搜索打开的文档。2.3 会按需读取工作区目录，跳过隐藏项、符号链接、`vendor`、`node_modules` 和 `dist`，每次最多返回 256 项。详见[搜索范围与资源限制](https://github.com/goralang/Gora/blob/v2.3.0/docs/guides/lsp.md#工作区符号搜索)。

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
- **CLI**　要禁用语言服务，在用户设置中指定 `"gora.languageServer": "cli"`。默认手动检查当前文件。在工作区设置中指定 `"gora.entry": "src/main.gr"` 后，保存本文件夹中的 Gora 文件会自动检查该入口。`gora.warnTypes` 控制 CLI 检查的可选警告。2.5 起使用 `gorac check --json` 的 UTF-16 位置，旧版沿用文本诊断。

## 开发与验证

使用 Node.js 24 和 npm。`npm run package` 将扩展打包为 `gora-vscode.vsix`。扩展宿主测试使用独立的临时配置，需要 VS Code、Gora 2.2+ 和本机编译环境。可用 `VSCODE_EXECUTABLE` 指定 VS Code 可执行文件。

```sh
npm ci
npm test
GORAC=/absolute/path/to/gorac npm run test:editor
GORAC=/absolute/path/to/gorac npm run test:sdk
npm run package
```

单元测试使用 TextMate 和 Oniguruma 验证实际着色。宿主测试覆盖无活动编辑器、其他文件处于活动状态、文件名含中文和空格、未保存修改等运行场景。传入 2.3 或更高版本 SDK 时，还会在临时工作区查找磁盘和未保存的符号、通过标准输入输出验证请求取消与后续查询、插入并运行三个片段。

`test:sdk` 需要 2.5 或更高版本。三平台 CI 按固定 SHA-256 校验并解压对应的 2.5.0 便携包，在临时目录验证 SDK 报告、错误分流、超时、覆盖率和诊断。扩展本身不进行这些下载。搭配 2.5 运行 `test:editor` 时，宿主测试还会通过真实的光标运行、覆盖率、取消和多文件夹命令验证选择与保存后的自动刷新。

[变更记录](CHANGELOG.md) · [Apache-2.0](LICENSE) · [NOTICE](NOTICE)
