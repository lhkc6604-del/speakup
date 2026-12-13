// check-colors.js · UI 颜色断言闸（2026-12-13 新21项批1 T1.13，评审必改项 #3）
// 断言模式：失败 exit 1。主题随 runner 启动注入（JY_THEME + setup-shots-<t>.js 夹具），
// 外层两轮：JY_THEME=bamboo 起 runner → node check-colors.js bamboo；ink 同理。
// 覆盖：同色 7 对（标题卡 vs 主按钮）、home 八卡纯白、deck 层同渐变、
//       growth 三处同值、155deg 渐变与主题色标存在。
// 用法：先起 wxa-runner（:3212 夹具模式），再 node check-colors.js <theme>
const { chromium } = require("playwright");

const theme = process.argv[2] || "bamboo";
if (theme !== "bamboo" && theme !== "ink") { console.error("usage: node check-colors.js bamboo|ink"); process.exit(2); }
const rgb = (s) => s.replace(/\s+/g, " ").trim();
const hexToRgb = (h) => {
  const m = /^#([0-9a-f]{6})$/i.exec((h || "").trim());
  return m ? `rgb(${parseInt(m[1].slice(0, 2), 16)}, ${parseInt(m[1].slice(2, 4), 16)}, ${parseInt(m[1].slice(4, 6), 16)})` : (h || "");
};

// computed image 形如 linear-gradient(155deg, rgb(c1) 0%, rgb(c2) 100%)：角度→色标1→色标2 顺序固定，
// 单正则同时锁三点（对抗审查 P2：旧第二分支不校验 155deg，角度写错仍绿）
const GRAD = {
  bamboo: /155deg[\s\S]*rgb\(207, 237, 219\)[\s\S]*rgb\(173, 221, 191\)/i, // #CFEDDB→#ADDDBF
  ink: /155deg[\s\S]*rgb\(28, 76, 58\)[\s\S]*rgb\(18, 44, 33\)/i, // #1C4C3A→#122C21
};

// wxa-runner 页面渲染在 __wxa__/webview 子 iframe（appservice 帧不是页面）
const pick = (page) => page.frames().find((fr) => fr !== page.mainFrame() && /\/webview\//.test(fr.url())) || page.mainFrame();

async function collect(page, url, sel) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  // wxa-runner 页面渲染在 __wxa__/webview 子 iframe（appservice 帧不是页面）
  return pick(page).evaluate((sels) => {
    const out = {};
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) { out[s] = null; continue; }
      const cs = getComputedStyle(el);
      out[s] = { bg: cs.backgroundColor, image: cs.backgroundImage };
    }
    return out;
  }, sel);
}

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  let fails = 0;
  const errs = [];
  const check = (desc, ok, detail) => {
    if (!ok) { fails++; errs.push(`[${theme}] ${desc} :: ${detail}`); }
    else console.log(`ok [${theme}] ${desc}`);
  };
  const eq = (a, b2) => a !== null && b2 !== null && rgb(a) === rgb(b2);
  const HOME = "http://localhost:3212/?path=pages/home/home";

  // ── home：八卡纯白 + deck 层同渐变 + 渐变角度/色标 ──
  const home = await collect(p, HOME, [
    ".jy-deck-l1", ".jy-deck-l2", ".jy-tile", ".jy-grid-cat .jy-tile",
  ]);
  check("deck L1/L2 同渐变", home[".jy-deck-l1"] && home[".jy-deck-l2"] &&
    home[".jy-deck-l1"].image === home[".jy-deck-l2"].image,
    `L1=${home[".jy-deck-l1"] && home[".jy-deck-l1"].image} L2=${home[".jy-deck-l2"] && home[".jy-deck-l2"].image}`);
  check("推荐卡渐变 155deg+主题色标", home[".jy-deck-l1"] && GRAD[theme].test(home[".jy-deck-l1"].image),
    home[".jy-deck-l1"] && home[".jy-deck-l1"].image);
  const f2 = pick(p);  const tiles = await f2.evaluate(() =>
    [...document.querySelectorAll(".jy-tile")].map((el) => getComputedStyle(el).backgroundColor));
  // 依赖夹具 6 类目（setup.js）：sceneCats 空时 .jy-grid-cat 不渲染，tiles 只剩 2 张会假红（墨菲场景6，P2 记录）
  check(`八卡纯白(${tiles.length}张)`, tiles.length === 8 && tiles.every((c) => rgb(c) === "rgb(255, 255, 255)"),
    `n=${tiles.length} colors=${[...new Set(tiles)].join("|")}`);

  // ── stories：标题卡=导入按钮=状态行选中项 ──
  const st = await collect(p, "http://localhost:3212/?path=pages/stories/stories",
    [".hero", ".import-entry-btn", ".filter-row .filter-chip-on"]); // 限定状态行，小类目行同名类不参与断言
  check("stories 三处同色", eq(st[".hero"] && st[".hero"].bg, st[".import-entry-btn"] && st[".import-entry-btn"].bg)
    && eq(st[".hero"] && st[".hero"].bg, st[".filter-row .filter-chip-on"] && st[".filter-row .filter-chip-on"].bg),
    `hero=${st[".hero"] && st[".hero"].bg} btn=${st[".import-entry-btn"] && st[".import-entry-btn"].bg} chip=${st[".filter-row .filter-chip-on"] && st[".filter-row .filter-chip-on"].bg}`);

  // ── growth：坚持卡=已打卡点=图例 三处同值 ──
  const gr = await collect(p, "http://localhost:3212/?path=pages/growth/growth",
    [".hero-deep", ".day-checked", ".legend-checked"]);
  check("growth 卡/已练点/图例同色",
    eq(gr[".hero-deep"] && gr[".hero-deep"].bg, gr[".legend-checked"] && gr[".legend-checked"].bg) &&
    (gr[".day-checked"] === null || eq(gr[".hero-deep"] && gr[".hero-deep"].bg, gr[".day-checked"].bg)),
    `card=${gr[".hero-deep"] && gr[".hero-deep"].bg} day=${gr[".day-checked"] && gr[".day-checked"].bg} legend=${gr[".legend-checked"] && gr[".legend-checked"].bg}`);

  // ── prep（scene 形态 id=201）：引导卡用 --brand（主按钮可能因夹具数据 disabled 变灰，
  //    故对 token 值断言而非渲染底色）──
  const pr = await collect(p, "http://localhost:3212/?path=pages/prep/prep&id=201",
    [".hero"]); // 用基类 .hero：话题/场景两形态同一规则
  const pf = pick(p);
  const brandVal = await pf.evaluate(() =>
    getComputedStyle(document.querySelector(".cta-bar .btn-primary")).getPropertyValue("--brand").trim());
  check("prep 引导卡用 --brand（与主按钮同源）", pr[".hero"] && brandVal &&
    rgb(pr[".hero"].bg) === hexToRgb(brandVal),
    `hero=${pr[".hero"] && pr[".hero"].bg} --brand=${brandVal}`);

  // ── topic-detail（随机话题）：引导卡=开始准备同色 ──
  const td = await collect(p, "http://localhost:3212/?path=pages/topic-detail/topic-detail&id=t-e2e-001",
    [".hero", ".btn-start"]);
  check("topic 引导卡=开始准备同色", eq(td[".hero"] && td[".hero"].bg, td[".btn-start"] && td[".btn-start"].bg),
    `hero=${td[".hero"] && td[".hero"].bg} btn=${td[".btn-start"] && td[".btn-start"].bg}`);

  await b.close();
  if (fails) { console.error(`\nFAIL ${fails}:\n` + errs.join("\n")); process.exit(1); }
  console.log(`\nALL COLOR ASSERTIONS PASS (${theme})`);
})();
