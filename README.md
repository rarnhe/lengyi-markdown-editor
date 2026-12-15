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
- **预览表格列选择**：按住 `Alt+Shift` 点击表头选整列（含表头），横拖表头选多列，或在正文拖选矩形区域。方向键调整范围，`Ctrl+C` / `⌘C` 复制到 Excel 等表格软件，`Esc` 或在其他位置单击退出。也可先点击预览空白处，再按下并松开 `Alt+Shift` 后选择。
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


