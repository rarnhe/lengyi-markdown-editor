<div align="center">

# Markdown 编辑器

一款在浏览器中即开即用的 Markdown 写作工具。

**无需安装、无需账号、无需订阅；文档默认保存在本地。**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![纯前端](https://img.shields.io/badge/Architecture-Pure%20Frontend-success)](./markdown-editor.html)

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

直接在浏览器中打开项目根目录的 `markdown-editor.html`。也可以在项目目录启动本地服务器：

```bash
python -m http.server 8080
```

然后访问 http://localhost:8080/markdown-editor.html。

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


