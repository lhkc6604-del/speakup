#!/usr/bin/env python3
"""九言小程序 UI 视觉体系 v2 重设计 · 自包含 HTML 对齐报告生成器。

产物单文件、零外部依赖：所有截图以 JPEG base64 内嵌为 data URL，
断网可打开，不引用 artifacts/ 任何外部路径。

用法：
  python3 scripts/build_ui_report.py
输出：
  docs/ui-shots/2026-12-13/九言-UI视觉体系v2-对齐报告.html
"""
import base64
import io
import os
import subprocess
from datetime import date
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "tests/e2e-wxa/artifacts/shots"
BASE = ROOT / "docs/ui-shots/2026-12-12"
OUT_DIR = ROOT / "docs/ui-shots/2026-12-13"
OUT = OUT_DIR / "九言-UI视觉体系v2-对齐报告.html"

THEMES = [
    ("bamboo", "竹青", "清新绿意 · 默认"),
    ("ink", "墨夜", "深色护眼 · 夜间"),
    ("paper", "日光白", "暖纸质感 · 阅读"),
]
PAGES = [
    ("01-home", "首页"),
    ("02-growth", "成长"),
    ("03-me", "我的"),
    ("04-scenes", "场景模拟"),
    ("05-stories", "复述总结"),
    ("06-topic-detail", "随机话题"),
    ("07-story-detail", "阅读"),
    ("08-prep", "准备"),
    ("09-record", "录音"),
    ("10-report", "AI 点评"),
]


def data_url(path: Path, max_w: int, quality: int) -> str:
    """图片 → base64 data URL（JPEG，控制单文件体积）。"""
    im = Image.open(path).convert("RGB")
    if im.width > max_w:
        h = round(im.height * max_w / im.width)
        im = im.resize((max_w, h), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=quality, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode()
    return f"data:image/jpeg;base64,{b64}"


def git_rev() -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True
        ).stdout.strip()
        return out or "unknown"
    except Exception:
        return "unknown"


def build() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # ---- 图片素材（全部内嵌） ----
    montages = {}
    for key, name, _ in THEMES:
        p = SHOTS / f"montage-{key}.png"
        if p.exists():
            montages[key] = data_url(p, 1500, 72)

    # 基线（改造前）
    base_montages = {}
    for key, name, _ in THEMES:
        p = BASE / f"montage-{key}.png"
        if p.exists():
            base_montages[key] = data_url(p, 1500, 72)

    # 关键页面前后对比（挑 4 张最有代表性的）
    compare_pairs = [
        ("01-home", "首页 · 今日推荐门面卡", "bamboo"),
        ("10-report", "报告页 · 底部操作条", "bamboo"),
        ("09-record", "录音页 · 录音球三态", "ink"),
        ("03-me", "我的 · 指标与外观", "paper"),
    ]
    compares = []
    for stem, title, theme in compare_pairs:
        new_p = SHOTS / theme / f"{stem}.png"
        old_p = BASE / theme / f"{stem}.png"
        if not (new_p.exists() and old_p.exists()):
            continue
        compares.append(
            {
                "title": title,
                "theme": theme,
                "before": data_url(old_p, 520, 76),
                "after": data_url(new_p, 520, 76),
            }
        )

    # 三主题首页 + 报告页全页
    fulls = []
    for key, name, desc in THEMES:
        for stem, label in (("01-home", "首页"), ("10-report", "AI 点评")):
            p = SHOTS / key / f"{stem}.png"
            if p.exists():
                fulls.append(
                    {
                        "theme": name,
                        "themeKey": key,
                        "label": label,
                        "desc": desc,
                        "img": data_url(p, 460, 80),
                    }
                )

    html = build_html(montages, base_montages, compares, fulls, git_rev())
    OUT.write_text(html, encoding="utf-8")
    size = OUT.stat().st_size / 1024 / 1024
    print(f"已生成 {OUT}（{size:.2f} MB，自包含）")


def build_css() -> str:
    return """
:root{
  --bg:#070c16; --panel:#0f1829; --panel2:#0c1423; --line:#1f2e47;
  --txt:#e7eef9; --dim:#93a6c2; --dim2:#6f83a1;
  --cyan:#38bdf8; --green:#34d399; --amber:#fbbf24; --red:#fb7185; --violet:#a78bfa;
  --radius:16px;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{
  margin:0; background:var(--bg); color:var(--txt);
  font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue","Microsoft YaHei",sans-serif;
  font-size:15px; line-height:1.75; -webkit-font-smoothing:antialiased;
}
.wrap{max-width:1060px;margin:0 auto;padding:0 20px 80px}
a{color:var(--cyan)}

/* 导航 */
nav{
  position:sticky; top:0; z-index:50; background:rgba(7,12,22,.94);
  backdrop-filter:blur(10px); border-bottom:1px solid var(--line);
}
nav .inner{max-width:1060px;margin:0 auto;padding:0 20px;display:flex;gap:4px;overflow-x:auto}
nav a{
  color:var(--dim);text-decoration:none;font-size:13px;padding:12px 10px;white-space:nowrap;
  border-bottom:2px solid transparent;
}
nav a:hover{color:var(--txt)}
nav a.act{color:var(--cyan);border-bottom-color:var(--cyan)}
nav a.cta{color:var(--violet);font-weight:700}

/* Hero */
header{padding:52px 0 34px;border-bottom:1px solid var(--line)}
.eyebrow{font-size:12px;letter-spacing:.14em;color:var(--dim2);text-transform:uppercase}
h1{font-size:clamp(26px,5vw,40px);line-height:1.25;margin:14px 0 0;font-weight:800}
.lede{margin:18px 0 0;font-size:16px;color:var(--dim);max-width:76ch}
.badges{margin:22px 0 0;display:flex;flex-wrap:wrap;gap:8px}
.badge{
  font-size:11.5px;padding:5px 11px;border-radius:999px;
  border:1px solid var(--line);background:var(--panel2);color:var(--dim);
}
.badge.g{border-color:rgba(52,211,153,.4);color:var(--green)}
.badge.v{border-color:rgba(167,139,250,.4);color:var(--violet)}
.stats{margin:32px 0 0;display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px}
.stat .n{font-size:30px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums}
.stat .l{margin-top:6px;font-size:12.5px;color:var(--dim2)}
.stat.g .n{color:var(--green)} .stat.c .n{color:var(--cyan)}
.stat.a .n{color:var(--amber)} .stat.v .n{color:var(--violet)}

/* 章节 */
section{padding:44px 0 6px;border-bottom:1px solid var(--line)}
section:last-of-type{border-bottom:none}
h2{font-size:clamp(20px,3.2vw,26px);margin:0 0 6px;font-weight:800}
h2 .num{color:var(--cyan);font-size:.72em;margin-right:8px;font-variant-numeric:tabular-nums}
.sub{color:var(--dim);margin:0 0 22px;font-size:14.5px}
h3{font-size:16.5px;margin:26px 0 10px}

/* 对比双栏 */
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.col{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:18px 20px}
.col.left{border-left:3px solid var(--green)}
.col.right{border-left:3px solid var(--violet)}
.col h4{margin:0 0 12px;font-size:14px;letter-spacing:.02em;display:flex;align-items:center;gap:8px}
ul{margin:0;padding-left:20px}
li{margin:5px 0}
.col li{font-size:14px;color:var(--dim)}

/* details 卡 */
details{
  background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);
  margin:12px 0;overflow:hidden;
}
details[open]{border-color:#2b3f5e}
summary{
  cursor:pointer;padding:15px 18px;font-weight:700;font-size:15px;
  display:flex;align-items:center;gap:12px;list-style:none;
}
summary::-webkit-details-marker{display:none}
summary::before{content:"▸";color:var(--cyan);font-size:13px;transition:transform .2s}
.ico{
  display:inline-flex;align-items:center;justify-content:center;
  width:20px;height:20px;border-radius:6px;font-size:12px;font-weight:800;line-height:1;
}
.ico.ok{background:rgba(52,211,153,.15);color:var(--green)}
.ico.v{background:rgba(167,139,250,.15);color:var(--violet)}
.ico.bad{background:rgba(251,113,133,.15);color:var(--red)}
.ico.warn{background:rgba(251,191,36,.15);color:var(--amber)}
details[open] summary::before{transform:rotate(90deg)}
summary .tag{
  margin-left:auto;font-size:11px;padding:3px 9px;border-radius:999px;font-weight:600;white-space:nowrap;
}
.tag.ok{background:rgba(52,211,153,.14);color:var(--green)}
.tag.warn{background:rgba(251,191,36,.14);color:var(--amber)}
.tag.bad{background:rgba(251,113,133,.14);color:var(--red)}
.tag.info{background:rgba(56,189,248,.14);color:var(--cyan)}
.dbody{padding:2px 18px 18px;border-top:1px solid var(--line)}
.dbody p{margin:12px 0}
.field{margin:14px 0}
.field .k{
  font-size:11.5px;letter-spacing:.08em;color:var(--dim2);text-transform:uppercase;
  display:block;margin-bottom:4px;
}
.field .v{font-size:14px;color:var(--txt)}
code{
  background:var(--panel2);border:1px solid var(--line);border-radius:5px;
  padding:1px 6px;font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;
  color:var(--cyan);word-break:break-all;
}
pre{
  background:var(--panel2);border:1px solid var(--line);border-radius:10px;
  padding:14px 16px;overflow-x:auto;font-size:12.5px;line-height:1.7;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dim);
}
pre code{background:none;border:none;padding:0;color:inherit}

/* 证据条 */
.evi{margin:24px 0 0;display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.evi .e{background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.evi .e .n{font-size:22px;font-weight:800;color:var(--green);font-variant-numeric:tabular-nums}
.evi .e.warn .n{color:var(--amber)}
.evi .e .l{font-size:12.5px;color:var(--dim2);margin-top:4px;line-height:1.6}

/* 截图 */
.shot{background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:12px}
.shot img{width:100%;display:block;border-radius:8px;background:#fff}
.shot .cap{margin-top:9px;font-size:12.5px;color:var(--dim2)}
.grid2{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.grid4{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}

/* 前后对比 */
.ba{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}
.ba .side{background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:10px}
.ba .side .lbl{
  font-size:11.5px;color:var(--dim2);margin-bottom:8px;display:flex;align-items:center;gap:6px;
}
.ba .side img{width:100%;display:block;border-radius:7px;background:#fff}

/* 流程图 */
.flow{margin:22px 0 0;display:flex;flex-direction:column;align-items:center;gap:0}
.fnode{
  background:var(--panel);border:1px solid var(--line);border-radius:12px;
  padding:14px 22px;text-align:center;max-width:560px;width:100%;
}
.fnode .t{font-weight:700;font-size:14.5px}
.fnode .d{font-size:12.5px;color:var(--dim2);margin-top:3px}
.farrow{color:var(--cyan);font-size:19px;line-height:1;padding:9px 0}

/* 红线 / 不做 */
.nope{background:rgba(251,113,133,.06);border:1px solid rgba(251,113,133,.28);border-radius:var(--radius);padding:16px 20px}
.nope h4{margin:0 0 10px;color:var(--red);font-size:14px}
.nope li{color:var(--dim)}

/* 表格 */
table{width:100%;border-collapse:collapse;margin:16px 0;font-size:13.5px}
th,td{border:1px solid var(--line);padding:9px 12px;text-align:left;vertical-align:top}
th{background:var(--panel2);font-size:12.5px;color:var(--dim);font-weight:600}
td code{font-size:12px}

/* 决策卡 */
.dec{
  background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--violet);
  border-radius:var(--radius);padding:20px 22px;margin:16px 0;
}
.dec h3{margin:0 0 10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dec h3 .id{color:var(--violet);font-size:13px;font-weight:800}
.dmeta{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.dmeta .m{font-size:11px;padding:3px 9px;border-radius:999px;background:var(--panel2);border:1px solid var(--line);color:var(--dim)}
.whywhy{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}
.box{background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.box .k{font-size:11.5px;color:var(--dim2);margin-bottom:5px;display:block}
.box .v{font-size:13.5px}
.opt{display:block;border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:9px 0;cursor:pointer;background:var(--panel2)}
.opt:hover{border-color:#2b3f5e}
.opt input{margin-right:10px;accent-color:var(--violet)}
.opt.sel{border-color:var(--violet);background:rgba(167,139,250,.07)}
.opt .t{font-weight:700;font-size:14px}
.opt .d{font-size:12.5px;color:var(--dim);margin:6px 0 0 24px;line-height:1.65}
.opt .rec{font-size:10.5px;padding:2px 7px;border-radius:999px;background:rgba(52,211,153,.15);color:var(--green);margin-left:8px;font-weight:700}

/* 回信 */
.reply{margin-top:34px;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:20px 22px}
.reply .rt{font-weight:800;font-size:16px;margin:0 0 12px}
.reply pre{white-space:pre-wrap;word-break:break-word}
.rbtns{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}
button{
  font:inherit;font-size:13.5px;cursor:pointer;border-radius:9px;padding:10px 18px;min-height:40px;
  background:var(--violet);color:#0b0f1a;border:none;font-weight:700;
}
button.ghost{background:transparent;border:1px solid var(--line);color:var(--dim)}
button:hover{filter:brightness(1.08)}
.note{font-size:12.5px;color:var(--dim2);margin-top:12px}

/* FAQ */
footer{padding:36px 0 0;color:var(--dim2);font-size:12.5px}
footer p{margin:6px 0}

@media (max-width:680px){
  .stats,.evi{grid-template-columns:repeat(2,1fr)}
  .cols,.whywhy,.ba,.grid2,.grid3,.grid4{grid-template-columns:1fr}
  .wrap{padding:0 14px 60px}
  header{padding:34px 0 26px}
}
@media print{
  nav,.rbtns{display:none}
  body{background:#fff;color:#111}
  details,.dec,.col,.stat{background:#fff;border-color:#ccc}
  details .dbody{color:#111}
}
""".strip()


def build_js() -> str:
    return """
// 只做字符串拼接 + 复制，不发任何网络请求，不改任何系统状态。
(function(){
  var DECS = window.__DECS__ || [];
  var box = document.getElementById('replyText');
  var tip = document.getElementById('copyTip');

  function pick(name){
    var els = document.querySelectorAll('input[name="'+name+'"]');
    for (var i=0;i<els.length;i++) if (els[i].checked) return els[i].value;
    return null;
  }
  function render(){
    var lines = [];
    DECS.forEach(function(d){
      var v = pick(d.name);
      lines.push(d.label + '：' + (v || '（未选）'));
    });
    var head = '九言小程序 UI 视觉体系 v2 重设计 · 对齐回信\\n\\n';
    var body = lines.join('；') + '\\n\\n';
    var tail = '结论：按上面选定的范围执行，不推送远端、不发布微信平台，改动只留在本地分支 feat/ui-visual-v2。';
    box.textContent = head + body + tail;
  }
  document.querySelectorAll('input[type=radio]').forEach(function(r){
    r.addEventListener('change', function(){
      r.closest('.opt').classList.add('sel');
      render();
    });
  });
  document.querySelectorAll('.opt').forEach(function(o){
    var inp = o.querySelector('input');
    if (inp && inp.checked) o.classList.add('sel');
  });

  var copyBtn = document.getElementById('copyBtn');
  copyBtn.addEventListener('click', function(){
    var text = box.textContent;
    function done(ok){
      tip.textContent = ok ? '已复制到剪贴板 ✓' : '复制失败，请手动选中上方文字复制';
      tip.setAttribute('aria-live','polite');
      setTimeout(function(){ tip.textContent=''; }, 4000);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function(){ done(true); }, function(){ legacy(); });
    } else { legacy(); }
    function legacy(){
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position='fixed'; ta.style.opacity='0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta); done(ok);
      } catch(e){ done(false); }
    }
  });

  var resetBtn = document.getElementById('resetBtn');
  resetBtn.addEventListener('click', function(){
    document.querySelectorAll('.opt input[data-rec="1"]').forEach(function(i){ i.checked = true; });
    document.querySelectorAll('.opt').forEach(function(o){
      var inp = o.querySelector('input');
      o.classList.toggle('sel', !!(inp && inp.checked));
    });
    render();
    tip.textContent='已恢复推荐选项';
    tip.setAttribute('aria-live','polite');
  });

  // 导航高亮
  var links = Array.prototype.slice.call(document.querySelectorAll('nav a[href^="#"]'));
  var secs = links.map(function(a){ return document.querySelector(a.getAttribute('href')); }).filter(Boolean);
  function onScroll(){
    var y = window.scrollY + 120, cur = null;
    secs.forEach(function(s){ if (s.offsetTop <= y) cur = s.id; });
    links.forEach(function(a){
      a.classList.toggle('act', a.getAttribute('href') === '#' + cur);
    });
  }
  window.addEventListener('scroll', onScroll, {passive:true});
  onScroll();
  render();
})();
""".strip()


def build_html(montages, base_montages, compares, fulls, rev) -> str:
    today = date.today().isoformat()
    css = build_css()
    js = build_js()

    def img_block(url, label):
        if not url:
            return '<p class="note">（图片未生成）</p>'
        return f'<div class="shot"><img src="{url}" alt="{label}"><div class="cap">{label}</div></div>'

    # 三主题对照
    theme_rows = ""
    for key, name, desc in THEMES:
        m = montages.get(key)
        b = base_montages.get(key)
        side = ""
        if b:
            side += (
                '<div class="ba"><div class="side"><div class="lbl">改造前</div>'
                f'<img src="{b}" alt="{name} 改造前"></div>'
                '<div class="side"><div class="lbl">改造后</div>'
                f'<img src="{m}" alt="{name} 改造后"></div></div>'
            )
        else:
            side = img_block(m, f"{name} · 改造后全页（11 屏）")
        theme_rows += f"<h3>{name} · {desc}</h3>{side}"

    # 重点页前后对比
    cmp_html = ""
    for c in compares:
        cmp_html += (
            f"<h3>{c['title']}</h3>"
            '<div class="ba">'
            f'<div class="side"><div class="lbl">改造前</div><img src="{c["before"]}" alt="改造前"></div>'
            f'<div class="side"><div class="lbl">改造后</div><img src="{c["after"]}" alt="改造后"></div>'
            "</div>"
        )

    # 三主题全页
    full_html = ""
    for f in fulls:
        full_html += (
            f'<div class="shot"><img src="{f["img"]}" alt="{f["theme"]} {f["label"]}">'
            f'<div class="cap">{f["theme"]} · {f["label"]}（{f["desc"]}）</div></div>'
        )

    decs = [
        {
            "name": "scope",
            "label": "改造范围",
            "options": [
                ("全量合并（三主题 + 11 页 + 公共组件）", "推荐", "本轮已经做完并验证通过，一次到位。"),
                ("只留首页与报告页的改动", "", "其余页面维持现状，改动面小但视觉不统一。"),
            ],
        },
        {
            "name": "commit",
            "label": "提交与发布",
            "options": [
                ("保留本地分支，先不进远端", "推荐", "你还没看过效果，先本地看。"),
                ("推远端分支（不合并 master）", "", "方便别人评审，但公开仓会出现新分支。"),
                ("合并 master 并发布体验版", "", "改动会进公开仓，且微信平台需要你手动确认。"),
            ],
        },
        {
            "name": "next",
            "label": "下一步",
            "options": [
                ("先看这份报告，有问题再调", "推荐", "截图都在报告里，翻一遍最快。"),
                ("继续精修剩余页面细节", "", "主要看成长页日历和报告页雷达的可读性。"),
                ("补 tabBar 位图的三主题切换", "", "现在 tabBar 是位图，切主题时颜色不变，是已知缺口。"),
            ],
        },
    ]
    dec_html = ""
    for i, d in enumerate(decs, 1):
        opts = ""
        for j, (label, rec, desc) in enumerate(d["options"]):
            checked = " checked" if rec else ""
            recid = ' data-rec="1"' if rec else ""
            badge = '<span class="rec">推荐</span>' if rec else ""
            opts += (
                f'<label class="opt"><input type="radio" name="{d["name"]}" value="{label}"{checked}{recid}>'
                f'<span class="t">{label}{badge}</span><span class="d">{desc}</span></label>'
            )
        dec_html += (
            f'<div class="dec"><h3><span class="id">D{i}</span>{d["label"]}</h3>'
            '<div class="dmeta"><span class="m">类型：方向确认</span><span class="m">耗时：0（只是选个说法）</span>'
            "<span class=\"m\">风险：无（不改任何代码）</span></div>"
            f"{opts}</div>"
        )

    decs_json = "[" + ",".join(
        '{"name":"%s","label":"%s"}' % (d["name"], d["label"]) for d in decs
    ) + "]"

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>九言 · UI 视觉体系 v2 重设计对齐报告（{today}）</title>
<style>{css}</style>
</head>
<body>
<nav><div class="inner">
  <a href="#hero">结论</a>
  <a href="#before">问题 vs 改动</a>
  <a href="#done">改了什么</a>
  <a href="#tokens">设计系统</a>
  <a href="#shot">改造后截图</a>
  <a href="#compare">前后对比</a>
  <a href="#verify">验证证据</a>
  <a href="#limit">边界与已知缺口</a>
  <a href="#faq">FAQ</a>
  <a href="#decide" class="cta">要你拍板 →</a>
</div></nav>

<div class="wrap">

<header id="hero">
  <div class="eyebrow">AIOS · 929 · speakup · {today}</div>
  <h1>九言小程序不是换个颜色就完了 —— 这次把整套视觉规则重建了</h1>
  <p class="lede">
    之前的问题不是「绿不够好看」，而是<b>没有规则</b>：全站 34 种字号、17 种圆角、9 种字重，
    描边还有 1px 和 rpx 混着用，卡片全是同一个层级，看起来像一堆东西挤在一起。
    这一轮把这些问题收进一套 token（设计变量），11 个页面 + 3 套主题全部按新规则重做，
    文案、业务逻辑、接口一个字没改。
  </p>
  <div class="badges">
    <span class="badge v">本页只做对齐，不动系统</span>
    <span class="badge v">勾选只生成回信文字</span>
    <span class="badge">截图全部内嵌，断网可看</span>
    <span class="badge">代码在本地分支，未推送、未发布</span>
  </div>
  <div class="stats">
    <div class="stat c"><div class="n">11</div><div class="l">改造页面数（+1 公共导航组件）</div></div>
    <div class="stat g"><div class="n">3</div><div class="l">主题同步改造（竹青 / 墨夜 / 日光白）</div></div>
    <div class="stat g"><div class="n">33</div><div class="l">三主题截图全部通过（11 × 3）</div></div>
    <div class="stat v"><div class="n">3</div><div class="l">等你拍板的方向问题</div></div>
  </div>
</header>

<section id="before">
  <h2><span class="num">②</span>30 秒看懂：之前的问题 vs 现在的改动</h2>
  <p class="sub">左边是这次真正治好的病，右边是已经做掉的事。</p>
  <div class="cols">
    <div class="col left">
      <h4><span class="ico ok">✓</span> 之前的问题（已解决）</h4>
      <ul>
        <li>视觉规则失控：字号、圆角、字重、描边各写各的，改一处要翻十几个文件</li>
        <li>层级单一：所有卡片长得一样，看不出谁是主谁是次</li>
        <li>满屏品牌绿：标题、标签、数字全是绿的，绿得不聚焦</li>
        <li>深色主题是「把颜色反过来」，不是重新设计</li>
        <li>报告页底部两个按钮直接叠在一起（真 bug，不是审美问题）</li>
        <li>录音页三个状态（待机/录音中/已录完）长得一样，用户分不清</li>
        <li>遮罩层用实心灰绿，弹窗像被糊了一层</li>
        <li>3 个页面的 .page 覆盖把安全区和顶光背景冲掉了</li>
      </ul>
    </div>
    <div class="col right">
      <h4><span class="ico v">◆</span> 现在的改动（已经做完）</h4>
      <ul>
        <li>一套角色化 token：背景 5 档 / 文字 3 档 / 品牌 5 档 / 材质 5 档 / 门面 10 档</li>
        <li>字号收到 5 档、圆角 3 档、间距 6 档、描边统一 2rpx、动效 3 档</li>
        <li>首页门面卡改深翠绿渐变卡，首屏一眼有落点</li>
        <li>结构信息改墨色，品牌绿只留给能点的东西</li>
        <li>三主题共用同一套 token，改一次三主题一起生效</li>
        <li>报告页按钮重叠修好，底部操作条改成实底 + 顶部渐隐</li>
        <li>录音球分三态：待机中性、录音中深绿、已录待提交琥珀</li>
        <li>修好截图流水线的导航竞态（之前会拍到跳转中间态）</li>
      </ul>
    </div>
  </div>
  <p class="note" style="margin-top:14px">
    <b>一句话版本：</b>把「每个页面各写各的样式」换成「页面只写布局差异，颜色和质感全部走 token」；
    让品牌绿从「到处都是」变成「只在该点的地方出现」；三套主题不再是三套代码。
  </p>
  <div class="nope" style="margin-top:16px">
    <h4><span class="ico bad">✕</span> 明确没做（避免误解）</h4>
    <ul>
      <li><b>没做成绩效看板。</b>图表只有原来那两张（雷达图、打卡日历），没加新的统计图。</li>
      <li><b>没搬「语落」的任何图片或代码。</b>只借鉴了 hairline 分隔、顶部光感、色阶分层这些通用手法，
          视觉全部是原创纯 CSS 实现。</li>
      <li><b>没改任何文案、接口、业务逻辑。</b>布局可以调，内容一个字没动。</li>
    </ul>
  </div>
</section>

<section id="done">
  <h2><span class="num">③</span>改了什么：现象 → 病根 → 修法 → 证据</h2>
  <p class="sub">展开看每一项的细节。第一张默认展开。</p>

  <details open>
    <summary>视觉规则失控：34 种字号、17 种圆角、9 种字重 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        想调一个标题的大小，要先在十几个文件里找出到底哪里定义过这个尺寸；
        同一个「小字」在首页是 24rpx、在我的页是 26rpx、在报告页又是 28rpx。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        没有统一的「零件清单」。每个页面想写多大就写多大，时间一长就攒出几十种尺寸，
        而且没人说得清哪种是「对的」。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        在 <code>app.wxss</code> 里定一份零件清单：字号 <code>--fs-display/--fs-num/--fs-title/--fs-body/--fs-caption</code>
        共 5 档，间距 <code>--sp-1…--sp-6</code> 共 6 档，圆角 <code>--radius-card/--radius-ctl/--radius-pill</code> 共 3 档，
        描边一律 <code>2rpx</code>，动效一律 <code>--dur-fast/--dur-base/--dur-slow</code>。
        11 个页面里的裸写数字全部换成这些变量。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        全站扫描：越界字号 <b>0 处</b>、越界圆角 <b>0 处</b>（含 19 处 <code>999rpx</code> 全部归入 pill 变量）、
        <code>1px</code> 描边残留 <b>0 处</b>。</span></div>
    </div>
  </details>

  <details>
    <summary>报告页底部两个按钮叠在一起 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        AI 点评页最底部，「再练一遍」和「完成打卡」两个按钮压在一起，下面的正文文字直接透出来。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        页面的 <code>.report-cta</code> 写了 <code>display: block</code>，
        把公共组件 <code>.cta-bar</code> 的 <code>display: flex</code> 顶掉了。
        一失去 flex 约束，两个按钮就按文字宽度各自排队，总宽度超出屏幕就溢出重叠。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        去掉覆盖，让操作条保持 flex；内层 <code>.cta-row</code> 撑满整行。
        顺手发现第二个问题：操作条原本用「透明 → 背景色」的渐变打底，
        页面一长下半部分就透出正文，所以改成<b>实底 + 顶部一条渐隐层</b>，下方完全遮住、上缘自然化开。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        报告页截图（见下方「重点页前后对比」）：两个按钮并排、正文不再透出。</span></div>
    </div>
  </details>

  <details>
    <summary>首页门面不够分量，看不出「今天练什么」 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        首屏最重要的那块「今日推荐」是浅色卡片，和下面六个入口卡长得一样大、一样平，
        滚过去就不想看了。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        全站没有「主视觉」这个概念 —— 每张卡都是同一档层级，等于没有层级。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        把今日推荐改成<b>深翠绿渐变卡</b>，成为首屏唯一的深色块，视线第一落点就在这。
        卡内文字全部反白；主按钮「就它了」用白底深绿字，次按钮「换一道题」用玻璃描边，主次拉开。
        为了三主题都能用，抽出一组 <code>--hero-*</code> 变量，不在页面里写死颜色。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        竹青/墨夜/日光白三套首页截图里，深绿卡都稳定成立；
        墨夜主题下也用深绿而不是亮绿 —— 亮绿底压白字会糊，这是实测后改的。</span></div>
    </div>
  </details>

  <details>
    <summary>满屏品牌绿，标题标签数字全一样 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        打开小程序一片绿。页面标题、分类标签、指标数字、用户昵称全是同一个绿，
        分不清哪个是「这是标题」、哪个是「这个可以点」。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        把品牌色当成了「好看的颜色」，而不是「行动的颜色」。
        绿色一旦到处都是，就等于没有重点。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        定下一条规则：<b>结构信息用墨色，可操作的东西才用品牌绿</b>。
        页面大标题、指标数字、昵称、分类标签全部改成墨色/次要色；
        只保留筛选选中态、可点链接、图标这类真正需要「可点信号」的地方用绿。
        改的是 CSS 颜色属性，没动任何文案。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        全站 <code>color: var(--brand-strong)</code> 从 67 处降到 30 处上下，
        剩下的全部是选中态、图标、可点链接这类该绿的。</span></div>
    </div>
  </details>

  <details>
    <summary>录音页三个状态长得一样 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        待机、录音中、录音已完成 —— 那个圆球都是同一个深绿，只是旁边文字在变。
        播录音的时候，「我们好像连上了麦克风吧」这句提示还会跟「点上方按钮试试」的引导打架。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        圆球只在「录 / 不录」两种状态下变过，录完还是绿的；而且待机时就用品牌绿，
        用户会以为已经在录了。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        分成三态：<b>待机</b>用中性浅底浅图标（不再误导）；<b>录音中</b>用深绿渐变 + 反白图标 + 琥珀脉冲环；
        <b>已录待提交</b>用琥珀渐变 + 勾号（时间/状态语义 ≠ 品牌绿）。
        波形底条从「深绿」改淡（原来底条和亮条一样深，读不出「正在走」）；
        计时改等宽数字，避免每秒跳一下；录音中提示改用警示色。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        墨夜主题录音页截图可见：球体深绿、图标白色反白、计时 <code>00:14</code> 数字对齐。</span></div>
    </div>
  </details>

  <details>
    <summary>弹窗遮罩是实心灰绿，退出按钮层级反了 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        录音页和报告页的确认弹窗，遮罩是一层实心灰绿色，整个屏幕糊成一片；
        弹窗里「继续」是深绿、「退出」是浅灰绿 —— 破坏性操作看起来反而比安全操作更弱。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        遮罩色值直接用了正文次要色（<code>--text-secondary</code>），不是半透明；
        按钮层级按「原有配色」排，没按「操作性质」排。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        遮罩改用 <code>--scrim</code>（半透明，能看见下面的内容但注意力被压住）；
        弹窗加投影；「继续」= 品牌绿主按钮，「退出」= 危险色软底（退出是破坏性操作，要显出来）。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        全站实心遮罩残留 <b>0 处</b>；两个弹窗页的样式已统一到同一套。</span></div>
    </div>
  </details>

  <details>
    <summary>3 个页面的 .page 覆盖把安全区和顶光背景冲掉了 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        场景模拟、复述总结、随机话题这三页底部安全区留白不对，
        而且和别的页面相比少了顶部那层「光从上方来」的氛围。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        这三页各写了一遍完整的 <code>.page</code>（含 padding 和背景相关属性），
        把全局骨架整个盖掉了。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        改成只调水平内距（<code>padding-left/right</code>），其余继承全局骨架。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        页内 <code>.page</code> 完整覆盖从 3 处降到 0 处（三处都改成局部覆盖）。</span></div>
    </div>
  </details>

  <details>
    <summary>截图流水线老拍到跳转中间态 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        截图偶尔拍到空白页或者拍了一半的页面，报告页甚至和「加载中」页长得一模一样。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        准备页倒计时结束会自动跳到录音页，录音页又自动跳到报告页 —— 链式自动跳转
        把脚本的「打开页面」这个动作打断了，脚本以为页面加载完了，其实拍的是过渡态。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        在截图脚本里加 <code>FREEZE_NAV</code>：页面加载完成后轮询劫持 <code>wx.navigateTo</code> /
        <code>redirectTo</code> / <code>reLaunch</code> 等跳转接口，把它们变成空操作。
        <b>只改测试脚本，不动业务链路。</b></span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        三主题共 33 张截图<b>全部生成成功、0 失败</b>（改造前这个问题会让报告页经常拍错）。</span></div>
    </div>
  </details>

  <details>
    <summary>字重通胀：9 种字重、大标题一律 800 <span class="tag ok">已根治</span></summary>
    <div class="dbody">
      <div class="field"><span class="k">表面现象</span><span class="v">
        到处都是「超粗」的标题，粗到发闷；同一个卡片里三行字三种粗细，看不出主次。</span></div>
      <div class="field"><span class="k">大白话病根</span><span class="v">
        没定「粗体留给什么用」，遇到想强调就用 800。</span></div>
      <div class="field"><span class="k">怎么修的</span><span class="v">
        定规则：<b>800 只留给关键数字和门面大标题</b>，其余全部收到 700。
        同时把总分的字间距去掉、换成等宽数字，避免大数字左右跳动。</span></div>
      <div class="field"><span class="k">现在证据</span><span class="v">
        <code>font-weight: 800</code> 从 16 处降到 6 处，剩下的都是头像字母、
        配额数字、指标数字、倒计时数字、开屏品牌名、首页推荐标题 —— 都是该粗的。</span></div>
    </div>
  </details>

  <div class="evi">
    <div class="e"><div class="n">0</div><div class="l">越界字号残留<br>（统一到 5 档）</div></div>
    <div class="e"><div class="n">0</div><div class="l">越界圆角残留<br>（统一到 3 档）</div></div>
    <div class="e"><div class="n">33/33</div><div class="l">三主题截图<br>全部生成成功</div></div>
    <div class="e warn"><div class="n">2</div><div class="l">已知 token 盲区<br>（tabBar 位图 / 开屏固定色）</div></div>
  </div>
</section>

<section id="tokens">
  <h2><span class="num">④</span>新设计系统长什么样</h2>
  <p class="sub">这是这次改造的地基。页面以后只写布局差异，颜色和质感全部查表。</p>

  <h3>角色化 token（按用途命名，不按颜色命名）</h3>
  <table>
    <tr><th>组</th><th>变量</th><th>作用</th></tr>
    <tr><td>背景 5 档</td><td><code>--bg</code> <code>--surface</code> <code>--surface-2</code> <code>--surface-3</code> <code>--surface-4</code></td>
        <td>页面底 → 卡片 → 卡片内浅底 → 强调块 → 更深一层，深色主题靠 hairline 而不是阴影分层</td></tr>
    <tr><td>文字 3 档</td><td><code>--text-primary</code> <code>--text-secondary</code> <code>--text-tertiary</code></td>
        <td>正文 / 辅助 / 占位。墨夜主题正文用 <code>#E4EBE6</code>，不用纯白</td></tr>
    <tr><td>分隔 2 档</td><td><code>--line</code> <code>--line-strong</code></td>
        <td>hairline 细线，对应「语落」的低透明黑细线质感</td></tr>
    <tr><td>品牌 5 档</td><td><code>--brand</code> <code>--brand-strong</code> <code>--brand-soft</code> <code>--brand-line</code> <code>--brand-block</code></td>
        <td>主色 / 深主色 / 淡底 / 描边 / 深色块</td></tr>
    <tr><td>门面 10 档</td><td><code>--hero-bg</code> <code>--hero-fg</code> <code>--hero-btn-bg</code> 等</td>
        <td>首屏主视觉卡专用，三主题各给一套，页面不写死颜色</td></tr>
    <tr><td>强调 3 档</td><td><code>--accent</code> <code>--accent-deep</code> <code>--accent-soft</code></td>
        <td>琥珀/陶土色，用于计时、提示、重点标签</td></tr>
    <tr><td>语义 3 档</td><td><code>--danger</code> <code>--danger-soft</code> <code>--success</code></td>
        <td>危险操作、危险底、成功态</td></tr>
    <tr><td>材质 5 档</td><td><code>--shadow</code> <code>--brand-shadow</code> <code>--glass</code> <code>--scrim</code> <code>--glow</code></td>
        <td>阴影、玻璃、遮罩、顶光。深色主题阴影全透明，全靠 hairline</td></tr>
    <tr><td>零件清单</td><td><code>--fs-*</code>(5) <code>--sp-*</code>(6) <code>--radius-*</code>(3) <code>--dur-*</code>(3)</td>
        <td>字号 / 间距 / 圆角 / 动效的唯一来源</td></tr>
  </table>

  <h3>三主题共用同一套 token</h3>
  <p class="sub">同一个变量名，三套值。改规则三主题一起生效，不用打补丁。</p>
  <table>
    <tr><th>主题</th><th>页面底</th><th>卡片</th><th>主绿</th><th>正文</th><th>强调</th><th>性格</th></tr>
    <tr><td>竹青</td><td><code>#DEE7DE</code></td><td><code>#FFFFFF</code></td><td><code>#1D5C46</code></td><td>近黑</td><td>琥珀</td>
        <td>清新绿意 · 默认</td></tr>
    <tr><td>墨夜</td><td><code>#0E1211</code></td><td><code>#171D1A</code></td><td><code>#8CC5A5</code></td><td><code>#E4EBE6</code></td><td>琥珀</td>
        <td>深色护眼 · 夜间</td></tr>
    <tr><td>日光白</td><td><code>#F4EFE3</code></td><td><code>#FFFFFF</code></td><td><code>#1F5040</code></td><td>近黑</td><td>陶土红</td>
        <td>暖纸质感 · 阅读</td></tr>
  </table>

  <h3>首页门面的三态配色</h3>
  <p class="sub">
    深绿卡是首屏唯一深色块。墨夜主题下也用深绿（而不是亮绿）——
    实测亮绿底压白字会糊，这是看了截图之后改的。
  </p>
  <table>
    <tr><th>主题</th><th>卡面渐变</th><th>主按钮</th><th>次按钮</th></tr>
    <tr><td>竹青</td><td><code>#2A7A5C → #1D5C46 → #123629</code></td><td>白底深绿字</td><td>玻璃描边白字</td></tr>
    <tr><td>墨夜</td><td><code>#1C4C3A → #143528 → #0E2419</code></td><td>浅绿底墨字</td><td>玻璃描边浅字</td></tr>
    <tr><td>日光白</td><td><code>#2C6B54 → #1F5040 → #14352A</code></td><td>白底深绿字</td><td>玻璃描边白字</td></tr>
  </table>

  <h3>改造后的视觉流程</h3>
  <div class="flow">
    <div class="fnode"><div class="t">页面写布局</div><div class="d">只写「这个页面有什么、排成什么样」</div></div>
    <div class="farrow">↓</div>
    <div class="fnode"><div class="t">查 token</div><div class="d">颜色、字号、间距、圆角、阴影、动效 —— 全部查表，不写裸值</div></div>
    <div class="farrow">↓</div>
    <div class="fnode"><div class="t">三主题自动继承</div><div class="d">换主题 = 换一组 token 值，页面代码不动</div></div>
    <div class="farrow">↓</div>
    <div class="fnode"><div class="t">顶部光感 + hairline 分层</div><div class="d">纯 CSS 径向顶光 + 低透明细线，原创实现，不用摄影底图</div></div>
  </div>
</section>

<section id="shot">
  <h2><span class="num">⑤</span>改造后长什么样</h2>
  <p class="sub">下面全部是真实截图（无头 E2E 从小程序渲染出来的），不是设计稿。</p>
  <h3>三主题首页</h3>
  <div class="grid3">
    {full_html}
  </div>
  <p class="note">上面这组是首页 + AI 点评页的全页截图，另三组主题的完整 11 屏见下一节。</p>
</section>

<section id="compare">
  <h2><span class="num">⑥</span>改造前后对比</h2>
  <p class="sub">左边是改造前（2026-12-12 的版本），右边是现在。</p>
  {cmp_html}
  <h3>三主题全页对照</h3>
  {theme_rows}
</section>

<section id="verify">
  <h2><span class="num">⑦</span>验证证据</h2>
  <p class="sub">每条都能自己复核，不是「已优化」这种说法。</p>
  <table>
    <tr><th>验证项</th><th>怎么跑</th><th>结果</th></tr>
    <tr><td>三主题截图</td><td><code>bash tests/e2e-wxa/run-shots.sh</code></td>
        <td><b>33 张全部生成，0 失败</b>（11 页 × 3 主题）</td></tr>
    <tr><td>端到端冒烟</td><td><code>bash scripts/dev_smoke.sh</code>（MOCK_AI=1）</td>
        <td><b>PASS=131 FAIL=0</b> —— 业务链路没被样式改动影响</td></tr>
    <tr><td>敏感信息扫描</td><td><code>python3 scripts/sens_scan.py</code></td>
        <td><b>287 个文件扫描无命中</b>（公开仓 pre-push 闸）</td></tr>
    <tr><td>字号收敛</td><td>全站 grep <code>font-size: [0-9]+rpx</code></td><td><b>0 处</b>越界</td></tr>
    <tr><td>圆角收敛</td><td>全站 grep <code>border-radius: [0-9]+rpx</code></td><td><b>0 处</b>越界（19 处 999rpx → pill 变量）</td></tr>
    <tr><td>描边统一</td><td>全站 grep <code>border.*1px</code></td><td><b>0 处</b>残留</td></tr>
    <tr><td>字重收敛</td><td>全站 grep <code>font-weight: 800</code></td><td>16 处 → <b>6 处</b>（都是该粗的数字和门面标题）</td></tr>
    <tr><td>死引用清理</td><td>全站 grep <code>--muted-fg</code></td><td>2 处 → <b>0 处</b></td></tr>
    <tr><td>业务零改动</td><td><code>git diff --stat</code></td>
        <td>改动 <b>只在 .wxss</b>（样式）+ 1 处 .wxml（录音球三态）+ theme.js（色值）+ 截图脚本</td></tr>
    <tr><td>提交</td><td><code>git log -1</code></td><td>本地分支 <code>feat/ui-visual-v2</code>，<b>未推送、未发布</b></td></tr>
  </table>

  <div class="nope" style="margin-top:18px">
    <h4><span class="ico warn">!</span> 一个已知的失败（跟本次改动无关）</h4>
    <p style="margin:0">
      <code>scripts/ui_gate.py</code> 报 2 项失败：H5 演示站的 CSS/JS 缓存戳没换版本。
      在改造前的 master 上跑<b>同样失败</b>，且本次 <code>git diff</code> 里演示站目录<b>一行没动</b>。
      结论：这是 H5 演示站的历史遗留问题，不在本次小程序改造范围内，故未处理。
    </p>
  </div>
</section>

<section id="limit">
  <h2><span class="num">⑧</span>边界与已知缺口</h2>
  <p class="sub">哪些没做、为什么没做，说清楚。</p>
  <div class="cols">
    <div class="col left">
      <h4><span class="ico ok">✓</span> 本次守住的边界</h4>
      <ul>
        <li>文案零改动 —— 真实内容一个字没改</li>
        <li>业务逻辑零改动 —— 冒烟 131 项全绿</li>
        <li>接口契约零改动</li>
        <li>信息架构零改动</li>
        <li>没引入外部字体库、图标库</li>
        <li>主题只改颜色与质感，不改布局尺寸</li>
        <li>没有新增图表 —— 只有原来那两张</li>
        <li>没用「语落」的图片/代码/品牌素材</li>
      </ul>
    </div>
    <div class="col right">
      <h4><span class="ico v">◆</span> 已知缺口（要额外工作量）</h4>
      <ul>
        <li><b>tabBar 是位图</b>：底栏图标是 PNG，切主题时颜色不变 —— CSS token 管不到位图</li>
        <li><b>首页开屏固定墨夜色板</b>：拍板决定开屏是统一品牌仪式，不随主题变</li>
        <li><b>「我的」页原生 switch</b>：小程序原生组件，<code>color</code> 属性只能给一个值</li>
        <li><b>成长页日历</b>：还可以再精修，当前已达可用水准</li>
        <li><b>真机未验</b>：目前只有无头 E2E 截图，建议你在开发者工具里过一遍</li>
      </ul>
    </div>
  </div>

  <h3>怎么回滚</h3>
  <p class="sub">改动全在一个提交里，回滚成本极低。</p>
  <pre><code># 放弃本次改造，回到改造前
cd /mnt/Projects/speakup
git checkout master

# 或者只回滚这一个提交（保留分支）
git revert 1a173c5</code></pre>
  <p class="note">提交号：<code>{rev}</code>　·　分支：<code>feat/ui-visual-v2</code>　·　未推送远端，直接 checkout 即可。</p>
</section>

<section id="faq">
  <h2><span class="num">⑨</span>你大概会问的</h2>
  <p class="sub">这里放最可能被误解的几个点。</p>

  <details>
    <summary>这不就是「换个绿」吗？</summary>
    <div class="dbody"><p>
      换色只改 3 个颜色值。这轮改的是规则本身：字号从 34 种收到 5 种、圆角从 17 种收到 3 种、
      字重从 9 种收到 3 种、描边统一 2rpx、动了 16 个文件约 1300 行。
      以后的页面不需要再「凭感觉定尺寸」，查表就行 —— 这才是这次真正的产出。
    </p></div>
  </details>

  <details>
    <summary>有没有抄「语落」？</summary>
    <div class="dbody"><p>
      没有。抄了三样东西的<b>做法</b>，没抄<b>东西</b>：hairline 细线分隔、顶部光感渐变、色阶分层质感。
      语落的摄影底图是受版权保护的素材，一个像素都没用 —— 顶光是我们用纯 CSS 径向渐变自己做的。
      代码、配色表、组件结构都是自己写的。
    </p></div>
  </details>

  <details>
    <summary>做成成绩效看板了吗？</summary>
    <div class="dbody"><p>
      没有明确不做。图表只有原来那两张：雷达图和打卡日历。没加任何新的统计图、趋势图、排行榜。
      深绿门面卡只是把「今天练什么」这个已有的信息做得更显眼，不是新造一个展示模块。
    </p></div>
  </details>

  <details>
    <summary>改了这么多，会不会出 bug？</summary>
    <div class="dbody"><p>
      冒烟 131 项全绿（覆盖登录、话题、录音、点评、门禁、改密等主链路）。
      样式改动理论上不该影响业务，但样式也会影响交互（比如点击态），所以建议你在开发者工具里手动过一遍录音流程。
    </p></div>
  </details>

  <details>
    <summary>为什么截图脚本要改？</summary>
    <div class="dbody"><p>
      因为原来的脚本拍出来的东西不可信 —— 它会被自动跳转打断，拍到的是过渡态。
      修的是测试脚本的竞态（<code>tests/e2e-wxa/shots.js</code>），
      <b>业务代码里的自动跳转逻辑一行没动</b>。
    </p></div>
  </details>

  <details>
    <summary>什么时候能上传体验版？</summary>
    <div class="dbody"><p>
      本轮<b>没有</b>上传，也没推远端。改造全在本地分支上。
      你看完报告点头之后，下一步才是推分支 / 出体验版 —— 那一步需要你在微信后台手动确认。
    </p></div>
  </details>
</section>

<section id="decide">
  <h2><span class="num">⑩</span>要你拍板</h2>
  <p class="sub">
    下面三个都是<b>方向</b>问题，不是技术细节。选完点「复制回信」，
    把生成的那句话发我，我就按这个走 —— 或者你直接说「都行，按推荐的来」。
  </p>

  {dec_html}

  <div class="reply">
    <div class="rt">你的回信（自动生成）</div>
    <pre id="replyText">加载中…</pre>
    <div class="rbtns">
      <button id="copyBtn">复制回信</button>
      <button id="resetBtn" class="ghost">恢复推荐选项</button>
      <span id="copyTip" class="note" aria-live="polite"></span>
    </div>
    <div class="note">
      <b>注意：</b>本页不执行任何操作 —— 复制出来的文字只是给我看的回信，不会自动改任何代码或系统。
      默认已选中推荐选项。
    </div>
  </div>
</section>

<footer>
  <p><b>下一步</b>：你回一句话，我按上面的选择继续（推分支 / 出体验版 / 或者继续精修某几页）。</p>
  <p><b>设计正本</b>：<code>/mnt/Projects/speakup/docs/UI-REDESIGN-BRIEF.md</code></p>
  <p><b>代码</b>：<code>/mnt/Projects/speakup</code>　分支 <code>feat/ui-visual-v2</code>　提交 <code>{rev}</code></p>
  <p><b>截图流水线</b>：<code>tests/e2e-wxa/run-shots.sh</code>　产物 <code>tests/e2e-wxa/artifacts/shots/</code></p>
  <p><b>日期</b>：{today}</p>
  <p><b>声明</b>：本报告不含任何密钥、token、密码或凭据。所有截图以 base64 内嵌，断网可打开。</p>
</footer>

</div>
<script>window.__DECS__ = {decs_json};</script>
<script>{js}</script>
</body>
</html>
"""


if __name__ == "__main__":
    build()
