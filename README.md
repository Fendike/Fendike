# 人工智能 · 课程作业网站

人工智能概论课程的实验记录，含两个可交互模块：

- `index.html` —— 首页
- `ai-agents.html` —— 01 板块：AI Agent 实践记录
- `mlp.html` —— 02 板块：原神抽卡概率分析 · 从概率模型到 MLP 学习参数
- `translate.html` —— 03 板块：VECMT v7 向量检索式汉英翻译模型
  （10003 词 / 1816 句 / 200060 参数，纯手写权重，无任何运行时训练）

## 本地查看

直接双击 `index.html` 即可；若站内链接失效，用任意静态服务器打开：

```bash
python -m http.server 8000
# 然后访问 http://127.0.0.1:8000/
```

## 目录

```
index.html  translate.html  mlp.html  ai-agents.html
css/    site.css  translate.css  style.css
js/     vecmt.js  translate-ui.js  mlp.js  gacha.js  charts.js  dyn.js  app.js
code/   experiments.js     # 页面上所有数字的复现脚本
```
