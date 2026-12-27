# Gora for VS Code

在 VS Code 中编辑、运行和测试 `.gr` 文件。右键源码可以直接运行，也可以[选择一个输入文件，改完后在输入文件中右键重跑](#选择输入文件运行)。搭配 [Gora v2.9.0](https://github.com/goralang/Gora/releases/tag/v2.9.0)，试试[入库汇总](#入库汇总和构造字段提示)示例，按首次出现顺序汇总重复的货号，查看每个构造参数对应的字段。可在[测试视图](#在测试视图运行一个用例)单独运行用例并查看覆盖率。扩展使用本机的 `gorac`，不下载或捆绑编译器。

## 安装

1. 安装 VS Code 1.99 或更高版本和 [Gora SDK](https://github.com/goralang/Gora/releases/latest)。在终端运行 `gorac version`。运行程序、测试和开发服务还需 [Clang 与系统链接环境](https://github.com/goralang/Gora/blob/main/docs/guides/llvm.md)。
2. 从 [GitHub Releases](https://github.com/goralang/gora-vscode/releases/latest) 下载 `.vsix` 和 `SHA256SUMS`。核对 SHA-256 后，在扩展视图的“…”菜单选择“从 VSIX 安装”。也可以在下载目录运行以下命令。

```sh
code --install-extension ./gora-vscode-0.9.0.vsix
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
| 选择输入文件并运行 Gora… / Run Gora File with Input File… | 选择一个文件，执行 `gorac run <源码> -- <输入文件>` |
| 使用上次的输入文件运行 Gora / Run Gora File with Last Input | 复用此源码上次选中的文件路径，读取已保存的内容 |
| 用此输入文件重新运行 Gora / Rerun Gora with This Input | 从当前输入文件运行关联的源码。若有多份，先选一份 |
| 打开上次的输入文件 / Open Last Input File | 打开与所选源码关联的输入文件，保留未保存的修改 |
| 清除上次的输入文件记录 / Forget Last Input Selection | 在命令面板中清除当前源码的记录。磁盘文件不变 |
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

## 选择输入文件运行

在已保存的 `.gr` 文件上单击右键，点击**选择输入文件并运行 Gora…**。也可以从命令面板对当前程序执行这条命令。文件选择器从源码所在目录打开。程序收到一个参数，`args()[0]` 是输入文件的绝对路径。文件名里的空格和 `&` 保留原样。输入文件的内容由程序自行读取。

任务启动后，右键同一个 `.gr` 文件会多出**使用上次的输入文件运行 Gora**。修改输入文件并保存，再点这条命令即可重试。即使上一轮程序报告数据错误，仍然能复用路径。要换文件，再用一次“选择输入文件并运行 Gora…”。取消选择会保留原来的路径。

扩展按源码的完整路径分别记住选择，重新加载窗口后需重选。文件路径仍会显示在 VS Code 任务和终端中。在 VS Code 中移动、改名或删除相关文件会清除这项记录。若在编辑器外删除输入文件，下一次复用会停止并提示重选。请先保存源码和输入文件。普通的“运行 Gora 文件”始终不带输入参数。

要检查刚才传给程序的内容，在源码正文、标签页或资源管理器中右键选择**打开上次的输入文件**。已打开的输入文件会保留尚未保存的编辑。要取消关联，切回这份源码，在命令面板执行 **Gora: 清除上次的输入文件记录**。两项操作都不会运行程序、保存修改或删除文件，只在此源码有记录时显示。清除记录不会清除 VS Code 的任务或终端历史。

改好输入并保存后，在**当前输入文件的正文**右键选择**用此输入文件重新运行 Gora**，或在命令面板中执行同名命令。只有已关联的输入文件才显示该命令。若多份源码共用一份输入，按文件名和所在目录选择要运行的源码，取消选择不会启动任务。切换到其他输入、移动文件或清除记录后，请重新检查关联。扩展不会替你保存修改。

例如，将 Gora 2.6 SDK 的 [`examples/telemetry`](https://github.com/goralang/Gora/tree/v2.6.0/examples/telemetry) 复制到可写目录。把下列内容保存到 `读数 A.json`，右键该目录中的 `main.gr`，选择这份 JSON 文件。

```json
{"ids":[1,2,3],"labels":["A","B","C"],"celsius":[79.5,95,80],"enabled":[true,false,true]}
```

任务终端显示 `{"celsius":[80.0],"ids":[3],"labels":["C"]}`。将 `ids` 的第二项换成字符串 `"2"`，保存并重跑，会看到 `ids: at index 1: expected JSON integer`。详见[批量采样](https://github.com/goralang/Gora/blob/v2.6.0/docs/EXAMPLES.md#批量采样)。

右键运行都使用所选源码的目录，忽略 `gora.entry`。选择和复用输入文件适用于 Gora 2.2 及更高版本的命令行程序。

VS Code 会在任务参数中[替换变量](https://code.visualstudio.com/docs/reference/variables-reference)。如果路径本身含有 `${workspaceFolder}` 等 `${…}` 写法，扩展会停止启动任务，防止选错文件。请改名或在终端中直接运行 `gorac`。

## 入库汇总和构造字段提示

将 [Gora 2.9 SDK 的 `examples/receiving`](https://github.com/goralang/Gora/tree/v2.9.0/examples/receiving) 复制到可写目录，在 VS Code 中打开副本。

1. 右键 `main.gr`，点**选择输入文件并运行 Gora…**，选择 `sample.json`。程序以 1 退出。5 行中有 4 行合格，`issues` 指出下标 1 的 `quanity` 是未知字段。第一条合格的 `B` 数量为 0，排在 `A` 之后。
2. 右键 `main.gr`，点**打开上次的输入文件**。把 `"quanity"` 改成 `"quantity"` 并保存。留在 JSON 正文，右键点**用此输入文件重新运行 Gora**。这次 5 行全部合格，`issues` 为空，退出码为 0。`groups` 按首次合格的顺序列出 `泵😀`、`B`、`A`，总量依次为 5、4、1。可对照 `valid.json` 和[示例说明](https://github.com/goralang/Gora/blob/v2.9.0/docs/EXAMPLES.md#入库汇总)。
3. 打开 `library.gr`，查看 `Count(i, 0, 0)` 的 `first:`、`lines:` 和 `quantity:` 提示。把鼠标移到 `loop sku, total in counts` 的 `sku` 上，悬停显示 `loop sku: string`。按 F2 把这个循环变量改成 `code`，`Group(code, …)` 的首个参数旁会出现 `sku:`。可以先观察提示再撤销，无需保存。

[构造字段提示](https://github.com/goralang/Gora/blob/v2.9.0/docs/guides/lsp.md#构造字段提示)需要 Gora 2.9 或更高版本的原生语言服务。若看不到提示，检查状态栏和 `editor.inlayHints.enabled` 设置。与字段同名的参数会省略提示。CLI 模式可以运行程序，不提供字段提示。

在 `.gr` 文件中输入前缀并选中片段，按 Tab 切换占位符。这两个片段需要 Gora 2.9 或更高版本。

| 前缀 | 用法 |
| --- | --- |
| `grdict` | 在空文件中生成完整的计数程序。保留默认值并保存，右键运行，依次输出 `2`、`A 2` 和 `B 1`。`len(counts)` 是不同键的数量。[`dict.get_or`](https://github.com/goralang/Gora/blob/v2.9.0/docs/spec/03-api.md#字典的缺键与空值) 只在键缺失时返回默认值。 |
| `grpair` | 在已有字典的函数中插入 `loop key, value in counts`。可用它替换 `grdict` 最后的循环，按[字典插入顺序](https://github.com/goralang/Gora/blob/v2.9.0/docs/spec/01-language.md#遍历字典)打印键和值。 |

## 库存预检和局部变量

将 [Gora 2.8 SDK 的 `examples/inventory`](https://github.com/goralang/Gora/tree/v2.8.0/examples/inventory) 整个目录复制到可写位置。这个例子只校验数据，不写入库存。

1. 右键 `main.gr`，选择**选择输入文件并运行 Gora…**，打开 `sample.json`。第一次运行预期以 1 退出。`valid` 有两条合格记录，`issues` 有三个问题。`row` 是从 0 开始的数组下标。
2. 右键同一份 `main.gr`，选择**打开上次的输入文件**。把第二条记录的 `"quantity": -2, "active": null` 改成 `"quantity": 2`，把第四条记录的 `"label": "D4"` 改成 `"sku": "D4"` 并保存。
3. 在资源管理器右键 `main.gr`，选择**使用上次的输入文件运行 Gora**。应看到四条合格记录和空的 `issues`，退出码为 0。可对照原目录的 `valid.json`。`json.get_bool_or` 仅在缺少 `active` 时使用默认值，原有的 `false` 会保留。见[示例说明](https://github.com/goralang/Gora/blob/v2.8.0/docs/EXAMPLES.md#库存预检)。
4. 在 `library.gr` 中把光标放到 `Issue(i, ... )` 的 `i` 上。按 F12 跳到 `loop i, row in doc`，按 Shift+F12 查找引用。悬停显示 `loop i: int`，声明和读取分别高亮。按 F2 输入 `sourceIndex`，检查改名范围后可撤销。内层重新声明的同名变量不会跟着改名。

[局部变量导航](https://github.com/goralang/Gora/blob/v2.8.0/docs/guides/lsp.md#局部变量)需要 2.8 或更高版本的原生语言服务。支持参数、局部绑定、循环变量、匹配变量和路由请求参数，包括当前文件未保存的修改。先修复语法和重复声明错误，选择文件中尚未使用的标识符。CLI 模式不提供此功能。

在 `.gr` 文件中输入前缀并选中片段，或执行“插入代码片段”搜索 `Gora 2.8`。

| 前缀 | 位置 | 用法 |
| --- | --- | --- |
| `grloopi` | 函数体 | 依次修改下标名、元素名和要遍历的值。默认在 `main` 中输出 `0 10` 和 `1 20` |
| `grdefault` | 文件开头 | 生成 `readOr` 函数。选择 `int`、`string`、`float` 或 `bool` 后，默认值参数、结果类型和读取函数名同步更新。已有 `json` 导入时只保留一份 |

例如，新建一个空文件，插入 `grdefault` 并保留默认选项。接在片段后面写下面的程序。右键运行，输出依次为 `1`、`0` 和 `expected JSON integer`。显式 `null` 仍会触发类型错误。

```gora
main() => {
    json.decode("[{}, {\"quantity\":0}, {\"quantity\":null}]") ? {
        ok(rows) => {
            loop row in rows {
                readOr(row, 1) ? {
                    ok(n) => { print(n) }
                    err(e) => { print(e) }
                }
            }
        }
        err(e) => { print(e) }
    }
}
```

## 记录字段和按行采样

使用 Gora 2.7 或更高版本的[原生语言服务](https://github.com/goralang/Gora/blob/v2.7.0/docs/guides/lsp.md#记录字段)。将 SDK 中的 [`examples/readings`](https://github.com/goralang/Gora/tree/v2.7.0/examples/readings) 复制到可写目录。

1. 右键 `main.gr`，点“选择输入文件并运行 Gora…”，选同目录的 `sample.json`。示例读取 4 行，返回编号为 12 和 13 的两条告警。把第二行的 `"id": 11` 改为 `"id": "11"`，保存后右键 `main.gr`，点“使用上次的输入文件运行 Gora”。应看到 `row 1: id: expected JSON integer`。行号从 0 开始。恢复文件后可用同一命令再次运行。
2. 打开 `library.gr`，在 `above` 函数的 `row.enabled` 中把光标放在点后，按 Ctrl+Space 或执行“触发建议”。可以看到 `id`、`label`、`celsius` 和 `enabled`。悬停在 `row.celsius` 的字段上会显示 `Reading.celsius: float`。按 F12 跳到 `Reading` 中的声明。
3. 在 `json.get_float(row, "celsius")` 的逗号后触发参数提示，检查当前参数 `key` 和返回类型 `result[float, string]`。右键 `library_test.gr` 运行 7 个测试。

扩展为 `[Reading]`、`[rows.Reading]` 和 `result[[Reading], string]` 着色。字段建议由 SDK 提供，能识别已知类型的下标、循环变量、跨文件记录和未保存的修改。来源不明时不会猜测记录类型。CLI 模式只提供检查与格式化。

在空白 `.gr` 文件中输入下列前缀，选中片段后按 Tab。两个片段都导入 `std/json`，输入值由调用方先用 `json.decode` 解码。已有同名导入时保留一份即可。

| 前缀 | 展开结果 |
| --- | --- |
| `grrow` | 定义 `Reading` 和 `readRows(doc)`。首个占位符会联动修改类型声明、`result[[Reading], string]` 和构造调用 |
| `grfield` | 定义 `readField(row)`。第三个占位符选择 `int`、`string`、`float` 或 `bool`，同步改变返回类型和 `json.get_*`。第四个占位符填写键名 |

例如，在 `grrow` 后保留默认值，另起一行添加以下代码。保存后右键运行，应输出 `泵😀`。片段返回首个读取错误。需要行号、字段名和大小限制时，参考[完整采样库](https://github.com/goralang/Gora/blob/v2.7.0/examples/readings/library.gr)。

```gora
parse(raw: string): result[[Reading], string] => {
    let doc = json.decode(raw)?
    ret readRows(doc)
}

main() => {
    parse("[{\"id\":1,\"label\":\"泵😀\",\"celsius\":81.5,\"enabled\":true}]") ? {
        ok(rows) => { print(rows[0].label) }
        err(reason) => { print(reason) }
    }
}
```

## 参数提示和数组片段

使用 Gora 2.6 或更高版本的[原生语言服务](https://github.com/goralang/Gora/blob/v2.6.0/docs/guides/lsp.md#参数提示)。在调用处输入 `(` 或 `,`，或在命令面板执行“触发参数提示”（Trigger Parameter Hints）。例如，在 `examples/telemetry/library.gr` 里将光标放到 `Batch(ids, names,` 的第二个逗号后，可看到第三个参数 `celsius: [float]`。在 `json.as_floats(` 后可看到返回类型 `result[[float], string]`。函数和记录构造支持未保存的修改。

如果看不到提示，请检查语言状态和 `editor.parameterHints.enabled`。原地升级 SDK 后执行“Gora: 重启语言服务器”。2.5 及更早的原生服务和 CLI 模式不提供调用提示。外部服务的能力由服务器决定。

在 `.gr` 文件顶层插入下列片段，按 Tab 切换占位符。片段可在任何版本的编辑器语言服务下插入，编译这些声明需要 Gora 2.6 或更高版本。

| 前缀 | 展开结果 |
| --- | --- |
| `grbatch` | 声明带 `[int]`、`[string]`、`[float]` 和 `[bool]` 四列的 `Batch` 记录 |
| `grcolumn` | 导入 `std/json` 并定义读取一列数据的 `readColumn`。第三个占位符选择元素类型，例如选 `float` 会同时生成 `result[[float], string]` 和 `json.as_floats` |

`grcolumn` 默认读取对象的 `ids` 字段。如果文件已有 `json` 导入，请保留一份导入并放在文件开头。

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

`test:sdk` 需要 2.5 或更高版本。Linux、macOS 和 Windows 的 CI 按固定 SHA-256 校验并解压对应的 2.9.0 便携包。除测试报告、超时、覆盖率和诊断外，还会在临时目录运行按列采样、按行采样、库存预检和入库汇总，核对输入路径、错误下标、参数提示、字段补全、构造字段提示、悬停、定义和局部变量改名。扩展本身不进行这些下载。

`test:editor` 使用 VS Code 的文件选择器测试取消、同名文件隔离、打开和清除记录、重新选择、改名、未保存输入、从共用输入重跑和实际参数。2.5 起还会验证光标运行、覆盖率、取消和多文件夹工作区。2.6 起验证按列采样、参数提示和数组片段。2.7 起验证按行采样、跨文件未保存的记录字段、刚输入的点、记录数组和四种字段读取片段。2.8 起验证嵌套作用域、引用、高亮、重命名、新片段及修正后重新运行的完整流程。2.9 起验证字典片段、改名后实时更新的字段提示和从 JSON 正文重跑入库汇总。请使用包含对应示例的完整 SDK。

[变更记录](CHANGELOG.md) · [Apache-2.0](LICENSE) · [NOTICE](NOTICE)
