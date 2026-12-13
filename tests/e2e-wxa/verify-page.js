const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  // story-detail
  await p.goto("http://localhost:3212/?path=pages/story-detail/story-detail&id=201", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(2500);
  const f = p.frames().find(fr => fr.url().includes("webview")) || p.mainFrame();
  const goalCount = await f.locator(".goal-head, .sk-item").count();
  const paraCount = await f.locator(".para").count();
  const paraFont = paraCount ? await f.locator(".para").first().evaluate(el => getComputedStyle(el).fontSize) : "n/a";
  const paraLH = paraCount ? await f.locator(".para").first().evaluate(el => getComputedStyle(el).lineHeight) : "n/a";
  const titles = await f.locator(".card-title").allTextContents();
  console.log("两卡元素数(应为0):", goalCount, "| 正文段数:", paraCount, "| 字号:", paraFont, "| 行距:", paraLH);
  console.log("卡标题序列:", titles.join(" / "));
  await p.screenshot({ path: "/tmp/v23-story.png" });
  // growth
  await p.goto("http://localhost:3212/?path=pages/growth/growth", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(2200);
  const f2 = p.frames().find(fr => fr.url().includes("webview")) || p.mainFrame();
  const pt = f2.locator(".page-title");
  console.log("growth .page-title 数量:", await pt.count());
  if (await pt.count()) {
    console.log("标题色:", await pt.first().evaluate(el => getComputedStyle(el).color), "| 字号:", await pt.first().evaluate(el => getComputedStyle(el).fontSize));
  } else {
    // 可能类名不同，列出前几个标题类元素
    const h = await f2.locator("[class*='title']").evaluateAll(els => els.slice(0,5).map(e => e.className + "=" + getComputedStyle(e).color + "/" + getComputedStyle(e).fontSize));
    console.log("title 类元素:", h.join(" | "));
  }
  await p.screenshot({ path: "/tmp/v23-growth.png" });
  await b.close();
})();
