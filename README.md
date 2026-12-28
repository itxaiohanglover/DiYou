# DiYou

> **DIY your flower, DIY your life.**
> 亲手束花，亦是亲手打理生活。
>
> 在线体验：https://itxaiohanglover.github.io/DiYou/

**DiYou** 是一个零构建、纯前端的数字花艺与音乐创作应用——把视觉的花艺与听觉的旋律融为一体：

- **花谱**：花为琴键，心作乐谱。花开有期，心事成歌。
  - **8 种核心花材 = `do re mi fa sol la si do'`**（绣球、向日葵、玫瑰、郁金香、百合、康乃馨、雏菊、满天星），插得高是高八度，播放时点击花朵还能随手即兴合奏。
  - **4 只花瓶 = 4 种真实乐器**（奶油壶·大钢琴、陶土瓶·木吉他、蓝纹瓶·木琴、玻璃瓶·八音盒），内置基于 Web Audio API 的真实采样与混响。
  - **花色 = 心意**：10 种温柔花色自由搭配。
- **化境**：目之所见，耳之所闻，皆可绽放成花。
  - **哼唱 / 外放提取主旋律**：内置纯前端离线 DSP（220 Hz 高通滤波 + 2048 点 FFT + Viterbi 顶声部追踪），抗伴奏干扰，支持最长 25 秒录制，并附带点选横滑简谱输入法微调。
  - **上传文件（音频 / 视频 / 图片）**：不仅能解析 `mp3 / m4a / wav / mp4`，也能把一幅画或照片的明暗起伏与主色调，直接转化成专属旋律与画作配色花束。
- **包装与分享**：三层手绘油画棒风格包装纸 + 蝴蝶结动画，写下祝福即可生成纯前端分享链接，收花人打开即可看到包装好的花束并聆听它的旋律。

---

## 快速开始（零构建）

无需安装任何依赖，使用任意静态服务器即可本地运行：

```bash
git clone https://github.com/itxaiohanglover/DiYou.git
cd DiYou
python3 -m http.server 4180
```

浏览器打开 `http://127.0.0.1:4180` 即可体验（麦克风录音需在 `localhost` / `127.0.0.1` 或 `https://` 环境下使用）。

---

## 项目架构

采用**原生 ES Modules + 单向无环依赖（DAG）**分层设计，保持零构建的同时避免单文件膨胀，方便阅读与二次开发：

```text
DiYou/
├── index.html              # 极简语义 HTML 骨架
├── styles/
│   └── main.css            # 暖纸油画棒视觉体系与移动端适配样式
├── src/
│   ├── config.js           # 常量、花谱/花色/乐器/引导映射（0 依赖）
│   ├── audio.js            # Web Audio 引擎、真实采样加载播放与交互音效
│   ├── melody.js           # 化境引擎：离线主旋律提取（FFT+Viterbi）与画作转旋律
│   ├── share.js            # 分享链接编解码（含包装、祝福与哼唱/画中旋律）
│   └── app.js              # Canvas 2D 花束物理渲染、交互、音乐调度与页面流转
└── assets/
    ├── _map.js             # 贴图资源索引
    ├── data.js             # 花材几何、花瓶、包装纸、光影与配花方案
    ├── songs.js            # 简谱曲库（含左右手旋律）
    ├── sounds/             # 4 套真实乐器单音采样（mp3）与索引 sounds.js
    ├── flower_heads/       # 90 张原创油画棒花头贴图（webp）
    ├── flower_stems/       # 2 张原创花茎贴图
    ├── foliage/            # 8 张原创绿叶贴图
    ├── vases/              # 8 张前后分层花瓶贴图（实现真实插瓶遮挡）
    └── wraps/              # 9 张三层包装纸与蝴蝶结贴图
```

### 模块依赖关系

```text
config.js ──┬──► audio.js  ──────────────────┐
            ├──► melody.js ──► share.js ─────┼──► app.js
            └────────────────────────────────┘
```

---

## 欢迎共建（Contributing）

1. **新增曲库**：编辑 [`assets/songs.js`](assets/songs.js)，用简谱字符串（如 `"1 1 5 5 | 6 6 5:2"`）即可快速添加新歌，无需改动主代码。
2. **新增花材 / 花瓶 / 包装纸**：放入 `assets/` 对应目录，并在 `assets/_map.js` 与 `assets/data.js` 中注册几何与锚点。
3. **优化旋律提取 / 图像化境算法**：所有 DSP 与图像转旋律逻辑均独立在 [`src/melody.js`](src/melody.js)，纯函数接口，可直接单测替换。

欢迎提交 Issue 与 Pull Request，一起把 DiYou 做得更温柔、更好玩。

---

## License

[MIT](LICENSE)（乐器采样来自 [GeneralUser GS SoundFont](https://schristiancollins.com/generaluser.php)，遵循其自由许可协议）。
