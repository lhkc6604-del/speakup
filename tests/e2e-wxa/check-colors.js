const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const pages = [
    ["pages/stories/stories", [".hero-overline"]], // 2026-12-13 需求 3：.page-h2 大标题已删
    ["pages/growth/growth", [".gt-title-md", ".sec-title", ".cal-month"]],
    ["pages/scenes/scenes", [".bank-hero-title", ".row-cat"]],
    ["pages/me/me", [".metric-num", ".set-title"]],
    ["pages/prep/prep&id=201", [".card-title", ".count-num"]],
  ];
  for (const [path, sels] of pages) {
    await p.goto("http://localhost:3212/?path=" + path, { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(2000);
    const f = p.frames().find(fr => fr.url().includes("webview")) || p.mainFrame();
    for (const s of sels) {
      const loc = f.locator(s).first();
      if (await loc.count()) {
        const c = await loc.evaluate(el => getComputedStyle(el).color);
        console.log(path.split("/")[1], s, "=", c);
      } else console.log(path.split("/")[1], s, "= (无此元素)");
    }
  }
  await b.close();
})();
