<div align="center">

# Markdown 编辑器

一款在浏览器中即开即用的 Markdown 写作工具。

**无需安装、无需账号、无需订阅；文档默认保存在本地。**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![纯前端](https://img.shields.io/badge/Architecture-Pure%20Frontend-success)](./assets/index.html)

</div>

## 功能

- **单文件运行**：打开 `markdown-editor.html` 即可使用，支持离线编辑。
- **实时预览**：编辑区与 Markdown 预览同步显示，并提供文档大纲；编辑区和预览区支持独立滚动。
- **粘贴表格**：在左侧按 `Ctrl+V` 粘贴独立的 HTML 表格，或至少两行两列、每行列数相同的制表符分隔文本。第一行作为表头，空单元格保留，格内换行转为 `<br>`。预览区复制时同时提供 HTML 和纯文本，单列也能转回表格。用 `Ctrl+Shift+V` 粘贴原文，`Ctrl+Z` 一次撤销。代码块和列编辑模式保留原有行为。含合并单元格、图片、嵌套表格或混合正文的 HTML 不自动转换。
- **预览表格选择**：单击选中一个单元格，按住鼠标左键横向、纵向或斜向拖动可选择一行、一列或矩形区域。表头与正文操作相同。按住左键拖到预览区上、下边缘并停留，选区会随滚动持续扩展或收缩。越靠近边缘滚动越快，移回中间或松开左键即可停止。起点为白色，其余选区为灰色，外圈显示强调色细线。用 `Ctrl+C` / `⌘C` 复制，单击其他单元格重新选择，单击表格外清除选区。
- **列编辑**：在编辑区按 `Alt+Shift` 切换矩形列编辑模式；可通过鼠标拖动或方向键扩展选区。鼠标列定位按每行实际字体像素宽度寻找最近字符边界，不依赖统一字符数；短行不会限制向右拖动。
- **Markdown 编辑**：支持标题、文本样式、列表、引用、代码块、链接、图片、表格及查找替换。
- **多语言与主题**：支持 10 种语言以及深色／浅色主题。
- **本地保存**：自动备份到浏览器存储；支持通过 `Ctrl+S` / `Cmd+S` 保存 Markdown 文件。
- **图片处理**：支持拖放导入、剪贴板粘贴图片及 Base64 图片折叠显示。
- **多格式导出**：支持 Markdown、HTML、Word、PDF 和 PNG。

## 使用

直接在浏览器中打开项目中的 `assets/index.html`。也可以在项目目录启动本地服务器：

```bash
python -m http.server 8080
```

然后访问 http://localhost:8080/assets/index.html。

## 构建单文件 HTML

源码使用独立文件维护，构建脚本会将依赖、样式和多语言字典内嵌，生成可离线使用的单文件版本 `dist/markdown-editor.html`。

在仓库根目录执行：

```bash
set PATH=%PATH%;C:\Users\User\Projects\node-v26.15.0-win-x64
npm install --prefix .build-deps --no-save --no-package-lock --ignore-scripts marked@15.0.12 katex@0.16.9 mermaid@10.9.3 dom-to-image-more@3.5.0
node scripts/build-standalone.mjs .build-deps/node_modules
```

构建完成后，直接分发或打开 `dist/markdown-editor.html` 即可。依赖安装在 `.build-deps`，不会修改项目的 `package.json` 或锁文件。

## 测试

运行不需要第三方依赖的 JavaScript 测试：

```bash
node tests/run_tests.mjs
```

GitHub Actions 会运行同一套测试、构建单文件 HTML，并生成 `test_report.md` 测试报告。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。

欢迎提交 Issue 和 Pull Request。

---

 fork自https://github.com/woyin2024/lengyi-markdown-editor ，感谢开发者！



## 工作文件夹

双击本地 HTML 时，程序取最后一个扩展名前的文件名作为默认目录名。例如 `工作记录.v2.html` 对应 `Documents/工作记录.v2`。

首次使用时，在预览栏打开下拉菜单，点击「选择“文档”目录」，在 Chrome 或 Edge 的系统窗口中授权 Documents，或直接选择已有的同名文件夹。浏览器只能建议起始位置，请核对实际选中的目录。如果同名子目录不存在，程序会先询问是否创建。取消不会创建文件夹。只会递归扫描目标子目录。授权仍有效时，下次打开会恢复默认目录。未保存的草稿优先保留在原目录。通过 HTTP 访问时继续使用原有的手动选择模式。

下拉框按当前匹配的相对路径测量宽度，清空搜索后恢复。递归扫描期间下拉箭头旋转，完成后恢复。列表递归显示 .md 和 .markdown 的相对路径，支持搜索和方向键。右键点击列表中的任意文件，选择「重命名」。只修改主文件名，原目录及后缀保持不变。Enter 确认，Esc 取消。同名冲突不会覆盖。重命名窗口随文件名长度调整。右键选择「删除」后，请核对相对路径再确认。删除无法撤销。删除当前文档后打开相邻文件，没有其他文件时显示空白草稿。若浏览器不提供原地移动，则写入新文件，分块校验后再删除原文件。中途失败可能保留两份文件。单独导入的文件需先选择所在文件夹才能通过列表重命名。

删除全部正文时会弹出「新建文档」。取消后原文和选区保留。确认后先保存原文，再在当前文件所在目录新建空白 .md 文件。未选择文件夹时新文档为本地草稿，按 Ctrl+S 选择保存位置。

**切换会把修改写回原路径**，写入失败会留在当前文档。关闭页面前请按 Ctrl+S 确保写盘。浏览器通过 IndexedDB 保存包含完整 Base64 图片的 Markdown 草稿及目录句柄。恢复时若显示 ↻，请点击恢复授权。撤销记录仅在当前页面的近期文档缓存内保留。文件大小和修改时间用于检测外部变化，无法识别两者均未变化的外部修改。

目录索引只枚举文件名。空闲时最多预读相邻两份不超过 2 MiB 的文档，大文件按需读取并优先在 Worker 中折叠图片，预览按可见范围载入。仅打开可信目录。离线交付只需要一个 HTML 文件，无需 cscript。
