/* ===========================================================
   机器翻译页面交互
   依赖 js/vecmt.js（window.VecMT）
   =========================================================== */
(function () {
  'use strict';
  var M = window.VecMT;
  if (!M) return;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- 0. 静态向量条 ---------- */
  function watch(el, cb, thr) {
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (en) {
        if (en[0].isIntersecting) { cb(); io.disconnect(); }
      }, { threshold: thr });
      io.observe(el);
    } else { cb(); }
  }

  function paintVb(el, arr) {
    var mx = Math.max.apply(null, arr.map(Math.abs)) || 1;
    el.innerHTML = arr.map(function (v) {
      var h = 10 + 90 * Math.abs(v) / mx;
      return '<i class="' + (v < 0 ? 'neg' : 'on') + '" style="height:' + h.toFixed(1) + '%;opacity:' + (0.35 + 0.65 * Math.abs(v) / mx).toFixed(2) + '"></i>';
    }).join('');
  }
  $$('.vb').forEach(function (el) {
    var arr = el.getAttribute('data-v').split(',').map(Number);
    paintVb(el, arr);
  });

  /* ---------- 1. 语义地图（多选串联：几个词的平均向量 vs 剩下的词） ---------- */
  (function () {
    var cv = $('#map'); if (!cv) return;
    var ctx = cv.getContext && cv.getContext('2d');
    if (!ctx) return;

    // 只展示一小撮有代表性的词：全画一万个会糊成一片
    // 这些词按“谁 + 干什么 + 在哪儿 / 什么时候 + 怎么样”能连成一句话，方便串起来
    var WORDS = ['我', '你', '他', '她', '我们', '孩子', '妈妈', '老师', '朋友',
                 '苹果', '咖啡', '茶', '水果', '书', '电影', '礼物', '钱',
                 '家', '学校', '医院', '公园', '超市',
                 '爱', '喜欢', '买', '买给', '送给', '看', '喝', '吃', '去', '散步', '一起',
                 '今天', '明天', '昨天', '早上', '周末', '晚饭后',
                 '很', '好', '开心', '安静', '贵', '便宜', '下雨',
                 '爸爸', '爷爷', '妹妹', '同学', '医生', '学生',
                 '猫', '狗', '米饭', '面包', '牛奶', '音乐',
                 '手机', '电脑', '晚上', '今年', '现在',
                 '忙', '想', '知道',
                 // 补齐语义地图上偏空的一侧：学习表达、身体物件、动作情态、功能词
                 '读', '写', '学', '说', '请', '画', '帮', '复习',
                 '笔', '语文', '问题', '答案', '图书馆',
                 '头', '手', '脚', '衣服', '钥匙', '床', '门', '伞',
                 '跳舞', '喝茶', '难过',
                 '这', '那', '和'];
    var MAXCHAIN = 6;   // 上限放宽，靠“关联变弱”来提示，而不是靠数量卡死

    var info = $('#mapInfo'), head = $('#mapHead'), list = $('#mapList'),
        chip = $('#mapChip'), vbox = $('#mapVec'), vbars = $('#mapVecBars'),
        vcap = $('#mapVecCap'), clearBtn = $('#mapClear'),
        relBox = $('#mapRel'), relBar = $('#mapRelBar'), relV = $('#mapRelV'), weakBox = $('#mapWeak');
    var pts = [], W = 640, H = 400, chain = [], selT = 0, hover = null, nbrs = [];

    // 词表里没有的词直接剔掉：写错一个词名不该把整块地图拖垮（以前就是这样整片空白的）
    var missing = [];
    pts = WORDS.filter(function (w) {
      if (M.VOCAB[w]) return true;
      missing.push(w); return false;
    }).map(function (w) {
      var p = M.project(M.VOCAB[w].v);
      return { w: w, en: M.VOCAB[w].en, func: M.FUNC[w] != null, px: p.x, py: p.y, x: 0, y: 0, ax: 0, ay: 0 };
    });
    if (missing.length && typeof console !== 'undefined') console.warn('[语义地图] 词表里没有这些词，已跳过：', missing.join('、'));
    if (!pts.length) return;
    // 归一化时会按“宽屏 / 窄屏”给两个轴不同的权重：
    // 手机上一屏只有 300 多像素宽，如果还按 1:1 映射，所有词会被压在两三列里叠成一团；
    // 这里让窄屏的横向权重降下来，词自然往下铺，画布同时变长，密度就散开了。
    // 语义结构没变（谁跟谁近还是那样），只是把云团换了个长宽比例画。
    var ASPECT = 1;   // 1 = 原本的等比例投影；<1 = 横向压扁、纵向拉长
    (function () {
      var xs = pts.map(function (p) { return p.px; }), ys = pts.map(function (p) { return p.py; });
      var mnx = Math.min.apply(null, xs), mxx = Math.max.apply(null, xs);
      var mny = Math.min.apply(null, ys), mxy = Math.max.apply(null, ys);
      pts.forEach(function (p) {
        p.nx = (p.px - mnx) / (mxx - mnx || 1);
        p.ny = (p.py - mny) / (mxy - mny || 1);
      });
    })();

    // 布局：投影位置 → 画布坐标 → 极小幅度松弛（只防重叠，不改语义结构）
    // 词多了以后，间距随画布缩放；窄屏上让画布长高一点，避免“我/他/她”挤成一团
    function layout() {
      var padX = Math.max(54, W * 0.10), padY = Math.max(46, H * 0.11);
      // 词名最多 3 个字（约 34px 宽），左右各留 40px 才不会贴边或出画布
      var cw = W < 400 ? 40 : 46;
      // 窄屏：横向占比压到 0.7，纵向用满整个长条画布
      var kx = (W < 540 ? 0.70 : 1);
      pts.forEach(function (p) {
        p.ax = padX + (0.5 + (p.nx - 0.5) * kx) * (W - padX * 2);
        p.ay = padY + (1 - p.ny) * (H - padY * 2);
        p.x = p.ax; p.y = p.ay;
      });
      var min = W < 400 ? 50 : (W < 540 ? 56 : 60);
      for (var it = 0; it < 230; it++) {
        for (var i = 0; i < pts.length; i++) {
          for (var j = i + 1; j < pts.length; j++) {
            var a = pts[i], b = pts[j];
            var dx = b.x - a.x, dy = b.y - a.y;
            var d = Math.sqrt(dx * dx + dy * dy) || 0.01;
            if (d < min) {
              var push = (min - d) / 2 * 0.6, ux = dx / d, uy = dy / d;
              a.x -= ux * push; a.y -= uy * push;
              b.x += ux * push; b.y += uy * push;
            }
          }
        }
        pts.forEach(function (p) {
          p.x += (p.ax - p.x) * 0.03;
          p.y += (p.ay - p.y) * 0.03;
          p.x = Math.max(cw, Math.min(W - cw, p.x));
          p.y = Math.max(44, Math.min(H - 22, p.y));
        });
      }
    }

    function fit() {
      var box = cv.parentNode.clientWidth || 640;
      var dpr = window.devicePixelRatio || 1;
      W = Math.max(300, Math.round(box));
      H = Math.round(W < 540 ? Math.max(520, Math.min(720, W * 1.62))
                             : Math.max(440, Math.min(560, W * 0.78)));
      cv.style.width = '100%';
      cv.style.height = H + 'px';
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layout();
      draw();
    }

    // 平均向量：各词向量取平均，再归一化（和句向量是同一套算法）
    function combVec() {
      var d = M.DIMS.length, acc = new Array(d).fill(0), i, j;
      for (i = 0; i < chain.length; i++) {
        var v = M.VOCAB[chain[i].w].v;
        for (j = 0; j < d; j++) acc[j] += v[j];
      }
      for (j = 0; j < d; j++) acc[j] /= chain.length;
      var n = 0;
      for (j = 0; j < d; j++) n += acc[j] * acc[j];
      n = Math.sqrt(n) || 1;
      for (j = 0; j < d; j++) acc[j] /= n;
      return acc;
    }
    function centroid() {
      var x = 0, y = 0;
      chain.forEach(function (p) { x += p.x; y += p.y; });
      return { x: x / chain.length, y: y / chain.length };
    }
    function isIn(p) { return chain.indexOf(p) > -1; }

    var coherence = 1;   // 0..1：这组词方向是否一致（1 = 完全同向）
    // |Σv| / Σ|v|：把各词向量加起来，看合成向量还剩多长。
    // 同向的词相加会变长，方向相反的会互相抵消——这就是“还能不能代表一个意思”的度量。
    function computeCoherence() {
      var d = M.DIMS.length, acc = new Array(d).fill(0), sumLen = 0, i, j;
      for (i = 0; i < chain.length; i++) {
        var v = M.VOCAB[chain[i].w].v, len = 0;
        for (j = 0; j < d; j++) { acc[j] += v[j]; len += v[j] * v[j]; }
        sumLen += Math.sqrt(len);
      }
      var t = 0;
      for (j = 0; j < d; j++) t += acc[j] * acc[j];
      coherence = sumLen ? Math.sqrt(t) / sumLen : 0;
    }
    function computeNbrs() {
      if (!chain.length) { nbrs = []; coherence = 1; return; }
      var vec = combVec();
      nbrs = pts.filter(function (q) { return !isIn(q); })
        .map(function (q) { return { q: q, s: M.cos(vec, M.VOCAB[q.w].v) }; })
        .sort(function (a, b) { return b.s - a.s; })
        .slice(0, 4);
      computeCoherence();
    }

    function renderPanel() {
      if (!chain.length) {
        info.style.display = 'block';
        head.classList.remove('on');
        vbox.classList.remove('on');
        relBox.classList.remove('on');
        weakBox.classList.remove('on');
        weakBox.classList.remove('bad');
        list.innerHTML = '';
        clearBtn.classList.remove('on');
        return;
      }
      info.style.display = 'none';
      clearBtn.classList.add('on');
      head.classList.add('on');
      head.innerHTML = chain.map(function (p) { return p.w; }).join(' <span style="color:#5c6a82">+</span> ') +
        '<span>' + chain.map(function (p) { return p.en || '—'; }).join(' + ') + '</span>';

      if (chain.length > 1) {
        var vec = combVec(), mx = 1e-6, i;
        for (i = 0; i < vec.length; i++) mx = Math.max(mx, Math.abs(vec[i]));
        vbox.classList.add('on');
        vbars.innerHTML = vec.map(function (x) {
          var h = 8 + 92 * Math.abs(x) / mx;
          return '<i class="' + (x < 0 ? 'n' : '') + '" style="height:' + h.toFixed(0) + '%;opacity:' +
            (0.35 + 0.65 * Math.abs(x) / mx).toFixed(2) + '"></i>';
        }).join('');
        vcap.innerHTML = '平均向量 z = ' + chain.length + ' 个词向量的平均，再归一化（20 维）' +
          (chain.length >= MAXCHAIN ? '　· 已到上限 ' + MAXCHAIN + ' 个，再点会顶掉最早的一个' : '');
      } else { vbox.classList.remove('on'); }

      // 方向一致性条 + 变弱时的提示
      var lv, col;
      if (coherence >= 0.9) { lv = '一致'; col = '#4dffb0'; }
      else if (coherence >= 0.78) { lv = '开始混类'; col = '#3fe0ff'; }
      else if (coherence >= 0.65) { lv = '较散'; col = '#ff5cc8'; }
      else { lv = '很散'; col = '#ff4d6d'; }
      relBox.classList.add('on');
      relBar.style.width = Math.round(coherence * 100) + '%';
      relBar.style.background = col;
      relV.textContent = coherence.toFixed(2) + ' ' + lv;

      var top = nbrs[0];
      if (chain.length > 1 && coherence < 0.78 && top) {
        weakBox.classList.add('on');
        weakBox.classList.toggle('bad', coherence < 0.65);
        weakBox.innerHTML = coherence < 0.65
          ? '这组词已经在<b>互相抵消</b>：一致性只剩 ' + coherence.toFixed(2) +
            '，说明它们的方向相差很大（反义词最明显）。几个方向相反的数一平均，向量会缩到接近原点，' +
            '"离谁最近"就不再是有意义的答案了——现在最接近的 ' + top.q.w + ' 也只有 ' + top.s.toFixed(2) + '。'
          : '方向开始散了：一致性 ' + coherence.toFixed(2) + '（1.00 = 完全同向）。' +
            '剩下 ' + (pts.length - chain.length) + ' 个词里最接近的是 <b>' + top.q.w + '（' + top.s.toFixed(2) + '）</b>，' +
            '再往里加，平均向量就指不准任何一类词了。';
      } else {
        weakBox.classList.remove('on');
        weakBox.classList.remove('bad');
      }

      list.innerHTML = nbrs.map(function (o) {
        return '<li><span class="w">' + o.q.w + '</span>' +
               '<span class="b"><i data-w="' + (o.s * 100).toFixed(1) + '"></i></span>' +
               '<span class="v">' + o.s.toFixed(3) + '</span></li>';
      }).join('');
      requestAnimationFrame(function () {
        Array.prototype.forEach.call(list.querySelectorAll('.b i'), function (el) {
          el.style.width = el.getAttribute('data-w') + '%';
        });
      });
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(120,200,255,.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(W / 2, 12); ctx.lineTo(W / 2, H - 12);
      ctx.moveTo(12, H / 2); ctx.lineTo(W - 12, H / 2);
      ctx.stroke();

      var multi = chain.length > 1;
      var c0 = chain.length ? centroid() : null;
      var prog = 1;
      var near = {};
      nbrs.forEach(function (o) { near[o.q.w] = o.s; });

      // 平均点与各成员之间的关系
      if (multi && prog > 0) {
        chain.forEach(function (p) {
          ctx.save();
          ctx.setLineDash([2, 4]);
          ctx.strokeStyle = 'rgba(255,92,200,.45)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(c0.x, c0.y); ctx.stroke();
          ctx.restore();
        });
      }

      // 平均点 → 最近邻
      if (chain.length && prog > 0) {
        nbrs.forEach(function (o, idx) {
          var ex = c0.x + (o.q.x - c0.x) * prog;
          var ey = c0.y + (o.q.y - c0.y) * prog;
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.5 - idx * 0.18;
          ctx.shadowColor = 'rgba(63,224,255,.75)'; ctx.shadowBlur = 6;
          ctx.strokeStyle = 'rgba(63,224,255,' + (0.72 - idx * 0.12).toFixed(2) + ')';
          ctx.beginPath(); ctx.moveTo(c0.x, c0.y); ctx.lineTo(ex, ey); ctx.stroke();
          ctx.restore();
          if (prog > 0.82) {
            var mx = (c0.x + o.q.x) / 2, my = (c0.y + o.q.y) / 2, tx = o.s.toFixed(2);
            ctx.font = '10.5px Consolas,monospace';
            var tw = ctx.measureText(tx).width;
            ctx.fillStyle = 'rgba(10,12,20,.92)';
            ctx.fillRect(mx - tw / 2 - 3, my - 8, tw + 6, 14);
            ctx.fillStyle = 'rgba(140,236,255,.98)';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(tx, mx, my);
            ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
          }
        });
      }

      // 词节点
      pts.forEach(function (p) {
        var inChain = isIn(p);
        var isNear = !!near[p.w] && !inChain;
        var dim = chain.length && !inChain && !isNear;
        var col = p.func ? '255,92,200' : '90,220,255';
        var alpha = dim ? 0.3 : 1;

        if (inChain || p === hover) {
          var pr = inChain ? 8 : 7;
          ctx.beginPath();
          ctx.fillStyle = 'rgba(' + col + ',' + (inChain ? 0.16 : 0.10) + ')';
          ctx.arc(p.x, p.y, pr + 8, 0, Math.PI * 2); ctx.fill();
        }
        ctx.save();
        ctx.shadowColor = 'rgba(' + col + ',' + (dim ? .2 : .85) + ')';
        ctx.shadowBlur = inChain ? 12 : (isNear ? 8 : 5);
        ctx.beginPath();
        ctx.fillStyle = 'rgba(' + col + ',' + (alpha * 0.95) + ')';
        ctx.arc(p.x, p.y, inChain ? 6.4 : (isNear ? 5.4 : 4.3), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (inChain) {
          ctx.beginPath();
          ctx.strokeStyle = 'rgba(63,224,255,.6)';
          ctx.lineWidth = 1.2;
          ctx.arc(p.x, p.y, 10.5, 0, Math.PI * 2); ctx.stroke();
        }

        var base = W < 430 ? 11 : 12;
        var fs = inChain ? base + 1.5 : (isNear ? base + 0.5 : base);
        var off = inChain ? 12 : 9;
        // 词名放右侧时，要保证整串字都在画布内（3 个字的词比 1 个字宽得多）
        var tw = p.w.length * fs + 6;
        var toRight = p.x + off + tw < W - 8;
        if (p.w.length > 2) off += 2;
        ctx.font = (inChain ? '700 ' : '') + fs + 'px "Segoe UI","Microsoft YaHei",sans-serif';
        ctx.textAlign = toRight ? 'left' : 'right';
        var lx = toRight ? p.x + off : p.x - off;
        // 先描一圈底色，再填字：在暗背景上相当于加了一圈“描边光”
        ctx.lineWidth = 3.4;
        ctx.strokeStyle = 'rgba(8,8,13,' + (chain.length && !inChain && !isNear ? .45 : .88) + ')';
        ctx.strokeText(p.w, lx, p.y + 4.5);
        if (inChain) { ctx.shadowColor = 'rgba(63,224,255,.7)'; ctx.shadowBlur = 10; }
        else if (isNear) { ctx.shadowColor = 'rgba(63,224,255,.45)'; ctx.shadowBlur = 6; }
        ctx.fillStyle = inChain ? '#d9f7ff' : 'rgba(190,208,230,' + (dim ? .4 : .92) + ')';
        ctx.fillText(p.w, lx, p.y + 4.5);
        ctx.shadowBlur = 0;
        ctx.textAlign = 'left';
      });

      // 多选时的起点：一个不带文字的金色小点（线从这里出发）
      if (chain.length > 1 && prog > 0) {
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255,92,200,.18)';
        ctx.arc(c0.x, c0.y, 11, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath();
        ctx.shadowColor = 'rgba(255,92,200,.9)'; ctx.shadowBlur = 14;
        ctx.fillStyle = 'rgba(255,120,214,.98)';
        ctx.arc(c0.x, c0.y, 4.4, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255,92,200,.5)';
        ctx.lineWidth = 1.2;
        ctx.arc(c0.x, c0.y, 8.5, 0, Math.PI * 2); ctx.stroke();
      }

    }

    function pick(mx, my) {
      var best = null, bd = 24 * 24;
      pts.forEach(function (p) {
        var d = (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my);
        if (d < bd) { bd = d; best = p; }
      });
      return best;
    }
    function toLocal(e) {
      var r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
    }

    cv.addEventListener('click', function (e) {
      var m = toLocal(e);
      var p = pick(m.x, m.y);
      if (!p) { chain = []; }
      else if (isIn(p)) { chain = chain.filter(function (q) { return q !== p; }); }
      else {
        chain.push(p);
        if (chain.length > MAXCHAIN) chain.shift();   // 超过 3 个就顶掉最早的那个
        if (chip) chip.classList.add('off');
      }
      selT = performance.now();
      computeNbrs();
      renderPanel();
    });

    cv.addEventListener('mousemove', function (e) {
      var m = toLocal(e);
      hover = pick(m.x, m.y);
      cv.style.cursor = hover ? 'pointer' : 'default';
    });
    cv.addEventListener('mouseleave', function () { hover = null; });

    clearBtn.addEventListener('click', function () {
      chain = []; computeNbrs(); renderPanel();
      chip && chip.classList.remove('off');
    });

    fit();
    computeNbrs();
    renderPanel();
    draw();
    // 首屏之外的内容（字体晚到、图片撑高）会让画布宽度变一次，这里再兜一次
    setTimeout(function () { fit(); }, 400);

    var rt = null;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { fit(); }, 160);
    });
  })();

  /* ---------- 2. 流水线动画 ---------- */
  (function () {
    if (!$('#pipeStages')) return;   // 精简版页面不含该模块时直接跳过
    var SENT = '他买了一个苹果';
    var r = M.translate(SENT);
    var at = M.attention(SENT);
    var words = at.words;
    var outWords = r.best.en.replace('.', ' .').split(' ');

    // 01 分词
    $('#st0') && ($('#st0').innerHTML = '<div class="toks">' + words.map(function (w) {
      return '<span class="tok">' + w + '</span>';
    }).join('') + '</div><div style="margin-top:8px;color:var(--muted);font-size:10.5px">5 个词元</div>');

    // 02 词向量
    $('#st1') && ($('#st1').innerHTML = '<div class="toks">' + words.map(function (w) {
      var v = M.VOCAB[w].v, mx = Math.max.apply(null, v.map(Math.abs)) || 1;
      return '<div style="text-align:center"><div class="minivec">' + v.map(function (x) {
        return '<i style="height:' + (8 + 92 * Math.abs(x) / mx).toFixed(0) + '%;opacity:' + (0.3 + 0.7 * Math.abs(x) / mx).toFixed(2) + '"></i>';
      }).join('') + '</div><span style="font-size:10px;font-family:Consolas,monospace;color:var(--ink2)">' + w + '</span></div>';
    }).join('') + '</div>');

    // 03 编码器
    $('#st2') && ($('#st2').innerHTML = '<div class="enc">' +
      '<div class="lyr"></div><div class="lyr"></div><div class="lyr"></div>' +
      '<div style="font-size:10.5px;color:var(--muted);margin-top:6px">3 层自注意力</div></div>');

    // 04 句向量
    var zv = r.vec, zmx = Math.max.apply(null, zv.map(Math.abs)) || 1;
    $('#st3') && ($('#st3').innerHTML = '<div class="minivec" style="height:34px">' + zv.map(function (x) {
      return '<i style="width:4px;height:' + (6 + 94 * Math.abs(x) / zmx).toFixed(0) + '%;opacity:' + (0.3 + 0.7 * Math.abs(x) / zmx).toFixed(2) + ';background:' + (x < 0 ? '#ff5cc8' : '#3fe0ff') + '"></i>';
    }).join('') + '</div><div style="font-size:10.5px;color:var(--muted)">z ∈ R²⁰</div>');

    // 05 解码
    $('#st4') && ($('#st4').innerHTML = '<div class="outw">' +
      '<span class="bos">&lt;BOS&gt;</span>' +
      outWords.map(function (w, i) { return '<span data-d="' + i + '">' + w + '</span>'; }).join('') +
      '<span class="bos">&lt;EOS&gt;</span></div>');

    var notes = [
      '分词：把连续的中文切成词表里有的最小单位。这一步一旦切错，后面全错。',
      '查表：每个词元取出一条 20 维向量。此时它还只是“词”的意思，跟上下文无关。',
      '编码：自注意力让每个词的向量吸收上下文，堆叠三层后得到上下文化表示。',
      '池化：把 5 个词向量加权平均成一条句向量 z ——这句话的“意思”就存在这 20 个数里。',
      '解码：以 z 为条件逐词生成，从 &lt;BOS&gt; 一路写到 &lt;EOS&gt;。每写一个词，都重新看一眼源句。'
    ];

    var idx = 0, timer = null, playing = true;
    var stgs = $$('.stg');
    function paint() {
      stgs.forEach(function (s, i) { s.classList.toggle('on', i === idx); s.classList.toggle('off', i > idx); });
      $('#pipeNote').innerHTML = notes[idx];
      var outs = $$('#st4 span[data-d]');
      outs.forEach(function (s) { s.classList.toggle('on', idx === 4 && (+s.getAttribute('data-d')) <= (idx === 4 ? 99 : -1)); });
      if (idx === 4) outs.forEach(function (s, i) { s.classList.toggle('on', true); });
    }
    function step(d) {
      idx = (idx + d + 5) % 5; paint();
    }
    function start() { stop(); timer = setInterval(function () { step(1); }, 1600); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }

    $('#pipeNext').addEventListener('click', function () { playing = false; $('#pipePlay').classList.remove('on'); stop(); step(1); });
    $('#pipePrev').addEventListener('click', function () { playing = false; $('#pipePlay').classList.remove('on'); stop(); step(-1); });
    $('#pipePlay').addEventListener('click', function () {
      playing = !playing; this.classList.toggle('on', playing);
      if (playing) start(); else stop();
    });
    paint(); start();
  })();

  /* ---------- 3. 注意力热力图 ---------- */
  (function () {
    var host = $('#heat'); if (!host) return;
    var r = M.attention('他买了一个苹果');
    var ws = r.words, n = ws.length;
    host.style.gridTemplateColumns = '48px repeat(' + n + ', minmax(0,1fr))';
    var html = '<div class="hd"></div>' + ws.map(function (w) { return '<div class="hd">' + w + '</div>'; }).join('');
    for (var i = 0; i < n; i++) {
      html += '<div class="rowlbl">' + ws[i] + '</div>';
      for (var j = 0; j < n; j++) {
        html += '<div class="cl" data-i="' + i + '" data-j="' + j + '" data-w="' + r.matrix[i][j].toFixed(3) + '"></div>';
      }
    }
    host.innerHTML = html;

    var cells = $$('.cl', host);
    function paint() {
      cells.forEach(function (c) {
        var w = +c.getAttribute('data-w');
        var a = Math.min(1, Math.pow(w / 0.5, 0.9));
        c.style.background = 'rgba(63,224,255,' + (0.06 + 0.86 * a).toFixed(3) + ')';
        c.classList.toggle('hot', a > 0.55);
        c.textContent = w > 0.03 ? w.toFixed(2).replace('0.', '.') : '';
      });
    }
    watch(host, paint, 0.3);

    host.addEventListener('mouseover', function (e) {
      var c = e.target.closest('.cl'); if (!c) return;
      cells.forEach(function (x) { x.classList.remove('pick'); });
      c.classList.add('pick');
      var i = +c.getAttribute('data-i'), j = +c.getAttribute('data-j');
      $('#heatNote').innerHTML = '「<b>' + ws[i] + '</b>」看「<b>' + ws[j] + '</b>」的权重 = <b>' +
        r.matrix[i][j].toFixed(3) + '</b><br>这一行其余位置的权重加起来是 ' +
        (1 - r.matrix[i][j]).toFixed(3) + '，分给了另外 ' + (ws.length - 1) + ' 个词。<br>' +
        (i === j ? '对角线权重最高，说明词最关注自己——手工向量还没学会“向外看”。'
                 : '非对角位置出现的权重，就是把上下文混进来的入口。');
    });
  })();

  /* ---------- 4. 交互 demo ---------- */
  (function () {
    var q = $('#q'), out = $('#out'), outSub = $('#outSub');
    var gauge = $('#gauge'), gval = $('#gval'), rank = $('#rank'), wvec = $('#wvec');
    var lit = $('#lit'), warn = $('#warnBox');
    var mode = 'mem', dir = 'zh-en';
    var CHIPS = {
      'zh-en': ['今天天气很好', '我明天去北京', '请不要在这里吸烟', '这本书多少钱',
                '她正在写作业', '请把门关上', '你能帮我一下吗', '这支笔是谁的'],
      'en-zh': ['The weather is nice today.', 'Where is the nearest subway station?',
                'How much is this book?', 'Can you turn down the volume?',
                'Please write down the address.', 'I want a seat by the window.',
                "I don't know where he is.", 'Children study at school.']
    };

    function setChips() {
      $('#chips').innerHTML = CHIPS[dir].map(function (c) { return '<button>' + c + '</button>'; }).join('');
      $$('#chips button').forEach(function (b) {
        b.addEventListener('click', function () { q.value = b.textContent; run(); });
      });
    }
    function setDir(d) {
      dir = d;
      $('#dirZhEn').classList.toggle('on', d === 'zh-en');
      $('#dirEnZh').classList.toggle('on', d === 'en-zh');
      q.value = d === 'zh-en' ? '今天天气很好' : 'The weather is nice today.';
      q.placeholder = d === 'zh-en' ? '输入一句中文日常表达' : '输入一句英文日常表达';
      setChips();
      run();
    }
    setChips();

    function buildWordvec(tokens) {
      wvec.innerHTML = tokens.slice(0, 7).map(function (t) {
        var item = M.VOCAB[t.w];
          if (!item) {
          return '<div class="wv"><span class="w">' + t.w + '</span><span style="font-size:11px;color:#ff6b83">未登录词（OOV）</span><span class="s">—</span></div>';
        }
        var v = item.v, mx = Math.max.apply(null, v.map(Math.abs)) || 1;
        return '<div class="wv"><span class="w">' + t.w + '</span><span class="b">' + v.map(function (x) {
          return '<i class="' + (x >= 0 ? 'p' : 'n') + '" style="opacity:' + (0.15 + 0.85 * Math.abs(x) / mx).toFixed(2) + '"></i>';
        }).join('') + '</span><span class="s">' + (M.FUNC[t.w] != null ? '虚' : '实') + '</span></div>';
      }).join('');
    }

    function run() {
      var s = (q.value || '').trim();
      if (!s) return;
      var isEn = dir === 'en-zh';

      if (mode === 'lit') {
        var g = isEn ? M.glossEn(s) : M.gloss(s);
        out.textContent = g.text;
        outSub.textContent = '逐词直译：按原语序替换，不作语序调整、形态变化或冠词处理';
        gauge.style.width = '0%'; gval.textContent = '不适用';
        lit.innerHTML = g.seq.map(function (x) {
          if (x.oov) return '<s title="未登录词">' + x.src + '</s> ';
          if (x.func) return '<span class="q">' + x.src + '</span> ';
          return x.en + ' ';
        }).join('') + '<br><span class="q" style="font-size:11.5px">红色下划线表示未登录词，输出为问号；灰色表示虚词被省略</span>';
        if (isEn) wvec.innerHTML = '<span style="font-size:11.5px;color:var(--muted)">词表是中文词的，英文没有 20 维向量，这一栏不适用。</span>';
        else buildWordvec(M.tokenize(s));
        rank.innerHTML = '<li style="grid-template-columns:1fr"><span class="nm" style="white-space:normal;color:var(--muted);font-family:inherit">直译模式不查询句库，因此无近邻排序。</span></li>';
        warn.style.display = 'none';
        return;
      }

      var r = isEn ? M.translateEn(s) : M.translate(s);
      var acceptLine = isEn
        ? '句库高置信时直接复用记忆，否则由组合生成层按词表与语序规则给出译文（阈值 ' + M.EN_ACCEPT.toFixed(2) + '）'
        : '综合分 ' + r.best.score.toFixed(3) + ' ≥ 阈值 ' + M.ACCEPT.toFixed(2) + '，接受该结果' +
          (r.subs.length ? '｜词级替换：' + r.subs.join('　') : '');
      if (r.accepted) {
        out.textContent = r.out;
        outSub.textContent = acceptLine;
        out.classList.remove('bad');
      } else {
        out.innerHTML = '<span class="rej">低于置信阈值，拒绝作答</span>';
        outSub.textContent = '最高分只有 ' + r.best.score.toFixed(3) + '，低于阈值 ' +
          (isEn ? M.EN_ACCEPT : M.ACCEPT).toFixed(2) + '——句库与词表覆盖均不足';
      }
      gauge.style.width = Math.round(r.best.score * 100) + '%';
      gval.textContent = r.best.score.toFixed(3);

      rank.innerHTML = r.ranked.slice(0, 4).map(function (x, i) {
        var pair = isEn ? '<b>' + x.en + '</b> → ' + x.cn : '<b>' + x.cn + '</b> → ' + x.en;
        return '<li class="' + (i === 0 ? 'best' : '') + '"><span class="nm">' + pair +
          '</span><span class="sc">' + x.score.toFixed(3) + '<br><span style="opacity:.6">句' + x.sem.toFixed(2) + ' 序' + x.cov.toFixed(2) + '</span></span></li>';
      }).join('');

      if (isEn) wvec.innerHTML = '<span style="font-size:11.5px;color:var(--muted)">反方向查的是句库英文侧，不走中文词向量。</span>';
      else buildWordvec(r.tokens);

      var nm = isEn ? M.glossEn(s) : M.gloss(s);
      lit.innerHTML = nm.seq.map(function (x) {
        if (x.oov) return '<s title="未登录词">' + x.src + '</s> ';
        if (x.func) return '<span class="q">' + x.src + '</span> ';
        return x.en + ' ';
      }).join('') + '<br><span class="q" style="font-size:11.5px">← 同一句在"逐词直译"下的输出，可用于对比</span>';

      if (r.oov.length) {
        warn.style.display = 'block';
        warn.innerHTML = '句中有 <b>' + r.oov.length + '</b> 个未登录词：<b>' + r.oov.join('、') +
          '</b>。模型没有对应的向量表示，只能依赖上下文推断。';
      } else if (!r.accepted) {
        warn.style.display = 'block';
        warn.innerHTML = '句库与词表均未覆盖该句。需注意：<b>拒答不等于译对</b>，只是把不确定性显式暴露出来。';
      } else if (r.best.score < 0.95) {
        warn.style.display = 'block';
        warn.innerHTML = '综合分处于 0.84–0.95 区间：这类结果依赖<b>词级替换与句式纠正</b>等后处理，接近拒答线（0.80），边界上较易出错。';
      } else {
        warn.style.display = 'none';
      }
    }

    $('#go').addEventListener('click', run);
    q.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
    $('#mMem').addEventListener('click', function () {
      mode = 'mem'; this.classList.add('on'); $('#mLit').classList.remove('on'); run();
    });
    $('#mLit').addEventListener('click', function () {
      mode = 'lit'; this.classList.add('on'); $('#mMem').classList.remove('on'); run();
    });
    $('#dirZhEn').addEventListener('click', function () { setDir('zh-en'); });
    $('#dirEnZh').addEventListener('click', function () { setDir('en-zh'); });
    run();
  })();

  /* ---------- 5. 条形图 ---------- */
  (function () {
    var host = $('#bars'); if (!host) return;
    watch(host, function () {
      $$('.t i', host).forEach(function (i, idx) {
        setTimeout(function () { i.style.width = (+i.getAttribute('data-w')) + '%'; }, idx * 90);
      });
    }, 0.25);
  })();

  /* ---------- 6. 质量—延迟曲线 ---------- */
  (function () {
    var path = $('#delayPath'), dot = $('#delayDot'), svg = $('#delaySvg');
    if (!path || !dot) return;
    if (typeof path.getTotalLength !== 'function') return;
    var len = path.getTotalLength();
    var pts = [
      { p: path.getPointAtLength(len * 0.03), t: '边说边译' },
      { p: path.getPointAtLength(len * 0.55), t: '分段定稿' },
      { p: path.getPointAtLength(len * 0.97), t: '整句离线' }
    ];
    var g = $('#delayPts');
    pts.forEach(function (o) {
      var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', o.p.x); c.setAttribute('cy', o.p.y); c.setAttribute('r', 3.2);
      c.setAttribute('fill', '#3fe0ff');
      g.appendChild(c);
    });
    var t0 = performance.now(), DUR = 7000;
    function loop(now) {
      var k = ((now - t0) % DUR) / DUR;
      var e = k < .5 ? 2 * k * k : -1 + (4 - 2 * k) * k; // easeInOutQuad
      var p = path.getPointAtLength(len * e);
      dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  })();

})();
