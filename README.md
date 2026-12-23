# 人工智能 · 课程作业网站

人工智能概论课程的实验记录，含三个可交互模块：

| 文件 | 内容 |
|---|---|
| `index.html` | 首页 |
| `ai-agents.html` | 01 板块：agent 的使用与见解 |
| `mlp.html` | 02 板块：原神抽卡概率分析 · 从概率模型到 MLP 学习参数 |
| `translate.html` | 03 板块：从机器翻译的原理探析到同声翻译的应用（词向量翻译小模型 + 本地级联同传实测） |

## 目录

```
index.html  ai-agents.html  mlp.html  translate.html
css/    site.css  translate.css  style.css
js/     vecmt.js  translate-ui.js  mlp.js  gacha.js  charts.js  dyn.js  app.js
code/   experiments.js     # 页面数字的复现脚本
api/audio/  clip1.wav  clip5.wav   # 05 板块同声翻译过程演示用到的两段音频
```

上传到 GitHub Pages 时，请保持上面的目录层级：`css/`、`js/`、`code/`、`api/audio/` 要与 HTML 同级放在仓库根目录。

## 本地查看

```bash
python -m http.server 8000
# 访问 http://127.0.0.1:8000/
```
