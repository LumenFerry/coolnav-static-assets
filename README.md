# coolnav-static-assets

酷客导航前端固定静态资源托管仓库。

- 内容：CSS / JS / WebP 插图 / SVG 图标
- 排除：后台上传图片（public/uploads、public/api/uploads、public/gallery/uploads）、数据表、IPDB、发行包
- 目录结构保持与程序 `public/` 一致，便于 CDN 直接映射

托管地址：`https://cdn.jsdelivr.net/gh/LumenFerry/coolnav-static-assets@master/<path>`
（`<path>` 为 `public/` 下的相对路径，例如 `public/static/uikit/css/uikit.min.css`）
