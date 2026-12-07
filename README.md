# 宝可梦收藏卡

版本 0.2.0。基于本地 `100bcards-ten-pull` 页面改编，保留原版布局、3D 卡包、拖动撕包、稀有度动画、六维雷达、底部导航、图鉴、市场、升级宝箱和十连自动展示。内容替换为关都 151 只宝可梦。

在线游玩：https://crazyshimakaze.github.io/pokemon-100bcards/

静态网页支持桌面和手机浏览器，收藏和进度保存在当前浏览器本地。每次推送 `main` 分支后，GitHub Actions 自动部署到 Pages。

## 玩法与存档

- 单包点击或向右拖动封口，普通包十连消耗 10 个已有基础包，自动逐张展示并进入总览。
- 新存档沿用原版的 10 个初始基础包、升级概率、宝箱和市场补包机制。市场 2 级解锁，礼物 3 级解锁。
- 市场沿用原版每 5 分钟领取 5 个基础包的机制。属性主题包使用相应宝可梦池。
- 稀有度映射为 N、R、SR、SSR、UR。分级是本项目设定，六项能力值、身高、体重及图鉴描述来自 PokeAPI。
- 图鉴按物种编号收录，重复抽到同一只不会增加图鉴条目。收藏、分享与礼物沿用原版入口，分享图片使用宝可梦绘像。
- 本地存档键为 `pokemon-100bcards:v2`。首次加载会迁移 0.1.0 的收藏、余额和开包次数，旧存档保留。清除站点数据会丢失浏览器进度。

## 构建

数据和绘像已打包，本地运行不需要调用 PokeAPI。

```sh
python3 build_original_ui.py
```

默认底稿为相邻目录 `../100bcards-ten-pull/index.html`，可以用 `--source` 指定。构建脚本检查需要适配的结构，生成包含原版 CSS、字体、引擎及宝可梦适配逻辑的 `index.html`。适配源文件为 `pokemon-adapter.js`，刷新数据使用 `build_data.py`。

也可在目录启动静态服务，选择空闲端口。

```sh
python3 -m http.server 8095 --bind 0.0.0.0
```

## 验证

`verify.mjs` 对照原版页面检查桌面、手机下主卡包、卡包栏和底部导航的位置与尺寸，运行单抽、自动十连、总览详情、图鉴、市场、奖杯、存档迁移和预抽卡恢复。另有完整动画的 UR 展示、宝可梦分享领取和真实局域网页面的开包验证。截图及结果保存在 `verification/`。

测试依赖 Playwright 与 Chromium，支持 `CHROME_PATH`、`BASE_URL`、`PROJECT_ROOT`、`REFERENCE_HTML`。`Dockerfile.verify` 提供浏览器系统依赖，运行时挂载本项目到 `/project`、原版仓库到 `/reference`、Chromium 到指定路径。

手机验收使用 Chromium 模拟尺寸，实体 iPhone 尚未测试。来源与权利说明见 [NOTICE.md](NOTICE.md)。

## 更新

- 0.2.0：改用 100bcards 原版界面与动画，适配宝可梦卡片、市场、奖杯和分享领取，兼容上一版存档，支持 GitHub Pages 发布。
