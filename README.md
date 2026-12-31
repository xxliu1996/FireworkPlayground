# 烟花游乐场 FireworkPlayground

在北方过年小院里亲手放烟花的 3D 网页小游戏。

**在线玩：<https://xxliu1996.github.io/FireworkPlayground/>**（目前适配电脑浏览器，建议戴耳机）

> 画面含闪光和爆炸声，对闪光敏感的话请先打开"减少闪光"。

## 怎么玩

| 烟花 | 操作 |
|---|---|
| 仙女棒 | 按住鼠标挥舞，可以在空中写字 |
| 摔炮 | 点地面扔出，按久一点扔得更远 |
| 窜天猴 | 点雪地插上，滚轮调角度 |
| 银色喷泉 / 组合礼花 | 点地面放下 |
| 大地红 | 点右边竹竿挂上 |
| 小蜜蜂 / 地转蜜蜂 | 点地面放一把，前者转够了会飞，后者满地乱窜 |
| 七彩祥云 / 动感足球 | 点地面放下，前者抬头看天，后者有五个花样 |
| 母鸡下蛋 / 小狗拉屎 | 点地面放下，看它们的屁股 |

拖动鼠标或按 WASD 转视角（拿着仙女棒和摔炮时用右键拖动）。`1`–`8` 切换下方的烟花，`B` 打开烟花库，`F` 全部点燃，`C` 扫地。
在设置里关掉"放下就点火"，可以先摆好一排再连锁点燃。

下方可以放 8 样，点“烟花库”随时更换，会自动记住。鼠标停在菜单上可以看 3D 模型，拖动旋转、滚轮放大。

## 开发

```bash
npm install
npm run dev
npm test              # 单元测试
npm run build && npm run preview
npm run smoke         # 另开终端，用本机 Chrome 逐个燃放并截图
npm run smoke -- --perf
```

three.js + TypeScript + Vite。建筑、烟花和声音由代码生成；积雪、青砖、灰泥、木板、树皮的材质和扫帚、木桶、竹筐、木凳、长凳来自 [Poly Haven](https://polyhaven.com)（CC0），用 `node tools/fetch-assets.mjs` 可重新下载。设计思路见 [plan.md](plan.md)。
推送到 `main` 会自动测试并部署到 GitHub Pages。
