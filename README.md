# 海龟汤

在浏览器里玩的「海龟汤」：挑一道题，向主持人提问，把汤底还原出来。

- 纯静态：HTML + CSS + 三个普通脚本，没有构建、没有依赖、不发网络请求。
- 8 道内置题（清汤 6 / 红汤 1 / 黑汤 1），每题一张封面。
- 主持人按「是 / 不是 / 无关 / 是又不是」回答；命中的关键线索会记进「已确认」清单；四条集齐后可以写下自己的推理，和汤底并排对照。

## 本地打开

直接双击 `index.html`，或者 `python -m http.server` 后访问 8000 端口。

## 部署

这是一个纯静态站点，把仓库根目录发布成 GitHub Pages 即可（Settings → Pages → Deploy from a branch → `main` / `(root)`）。

## 改题

题目在 `js/data.js`，每题一段 JSON：`title`、`difficulty`、`tags`、`cover`、`surface`（汤面）、`bottom`（汤底）、`world`、`negatives`、`clues`（每条含 `text`、`keywords`、`near`）。封面是 `assets/covers/` 下的图片。
