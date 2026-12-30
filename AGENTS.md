# 前端开发

- 使用 Node.js 24 和 npm，运行 `npm ci` 安装锁定依赖。Rspack 文档索引：https://rspack.rs/llms.txt 。
- `npm run dev` 使用 `127.0.0.1:4173`。修改 `index.html` 和 `partials/workbench.html` 后同步提交生成的 `dev.html`，禁止直接编辑生成页面。
- 保留相对路径、普通脚本加载顺序和独立的 `content/ekf-content.js`，三个页面均须支持离线打开。玩家入口禁止暴露开发调试接口。
- `npm run verify` 检查源码、构建到 `dist/` 并运行 Python unittest 和 Playwright 测试。测试环境见 README。
