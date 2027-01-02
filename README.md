# 烟花游乐场 FireworkPlayground

在北方过年小院里亲手放烟花的 3D 网页小游戏。

**在线玩：<https://xxliu1996.github.io/FireworkPlayground/>**（电脑、手机都能玩，手机请竖着拿，建议戴耳机）

> 画面含闪光和爆炸声，对闪光敏感的话请先打开"减少闪光"。

## 怎么玩

| 烟花 | 操作 |
|---|---|
| 仙女棒 | 按住挥舞，可以在空中写字 |
| 摔炮 | 点地面扔出，按久一点扔得更远 |
| 窜天猴 | 点雪地插上，滚轮或拖“角度”滑块调方向 |
| 银色喷泉 / 组合礼花 | 点地面放下 |
| 大地红 | 点右边竹竿挂上 |
| 小蜜蜂 / 地转蜜蜂 | 点地面放一把，前者转够了会飞，后者满地乱窜 |
| 七彩祥云 / 动感足球 | 点地面放下，前者抬头看天，后者有五个花样 |
| 流星 / 水母 / 七彩黄金树 / 楼兰三色 | 点地面放下，然后抬头看天 |
| Z型特效彩花束 / 春天芭蕾 | 点地面放下，看扇面左右来回扫 |
| 风车 | 点地面立起来，越转越快连成一个银盘 |
| 母鸡下蛋 / 小狗拉屎 | 点地面放下，看它们的屁股 |

拖动鼠标或方向键转视角（拿着仙女棒和摔炮时用右键拖动），WASD 走动，滚轮走近或退后（插窜天猴时滚轮调角度）。点一下放好的烟花或按 `V` 凑近看，再按一次站回去。`1`–`8` 切换下方的烟花，`B` 打开烟花库，`F` 全部点燃，`C` 扫地，`P` 拍照，`M` 静音，`U` 藏起界面，`H` 打开指南。

手机上：点一下放，按住烟花点火，单指拖动转视角，双指张开走近、捏合退后；拿着仙女棒和摔炮时用双指拖动转视角。
**点火**：烟花放下后不会自己着。按住它，人会走过去拿香凑近引线，"滋"地着了就松手，自动往回跑；偶尔会哑火，再点一次就行；窜天猴偶尔会乱飞。嫌麻烦可以在设置里勾上"放下就点火"。

**院子**：放完的空壳、纸屑和焦痕过几秒自己消失；摔炮能把雪人一点点砸散（扫地或等一会儿会重新堆好）；点引线时狗会站起来看，大响就趴下，点它一下会叫一声再表演握手、打滚、装死；墙头的小姑娘看完会喊"再来一个"。

第一次进院子会一步步教点火；右上角“指南”里有点火步骤、各种玩法和按键表，和“设置”“关于”在同一个面板里。

点右上角“祝福”写一份祝福，复制链接发出去：对方点开会自动放一场踩着音乐的烟花，你写的字在天上炸开，最后亮出贺卡。链接 24 小时内有效。内容都在链接里，不经过服务器。

背景音乐在“音乐”里换，也可以用自己的音频文件（只在本机播放）：

- [Shenyang](https://incompetech.com/)，Kevin MacLeod（incompetech.com），[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，有压缩
- [Also sprach Zarathustra](https://www.youtube.com/watch?v=9K3GQdD30F0)，理查·施特劳斯作曲，Philip Milman 指挥，Lud and Schlatt's Musical Emporium 发布，[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)，有裁剪和压缩

下方可以放 8 样，点“烟花库”随时更换，会自动记住。鼠标停在菜单上可以看 3D 模型，拖动旋转、滚轮放大。放过的烟花会在烟花库里盖个章。

## 开发

```bash
npm install
npm run dev
npm test              # 单元测试
npm run build && npm run preview
npm run smoke         # 另开终端，用本机 Chrome 逐个燃放并截图
npm run smoke -- --perf
```

three.js + TypeScript + Vite。建筑、烟花和大部分声音由代码生成；积雪、青砖、灰泥、木板、树皮的材质和扫帚、木桶、竹筐、木凳、长凳来自 [Poly Haven](https://polyhaven.com)（CC0），用 `node tools/fetch-assets.mjs` 可重新下载。设计思路见 [plan.md](plan.md)。
推送到 `main` 会自动测试并部署到 GitHub Pages。

院子里的活物用了下面这些作品，都做过压缩，雪人和小姑娘有改动（雪球重堆、拆件，加棉袄和围巾）：

- 狗：[Animated Dog, Shiba Inu](https://sketchfab.com/3d-models/animated-dog-shiba-inu-9abfce885a834399b2c3ccaed51cd474)，作者 quander，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 小姑娘：[Toon Girl Character](https://sketchfab.com/3d-models/toon-girl-character-972a7385a44f40179868adcad7055165)，作者 silentsheri，CC BY 4.0
- 雪人：[Snowman](https://sketchfab.com/3d-models/snowman-fbd3d69cdc8244aa9c6400ed77cbe1b5)，作者 Kaden Campbell，CC BY 4.0
- 狗叫：[dog barking mono](https://opengameart.org/content/dog-barking-mono)，作者 Brandon Morris，CC0
