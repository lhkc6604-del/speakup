// 稳健截图：每页独立 browser，崩了重试一次
const { chromium } = require("playwright");
const fs = require("fs");
const theme = process.argv[2] || "bamboo"; // 2026-12-13 #04：paper 已删
const outDir = `artifacts/shots/${theme}`;
fs.mkdirSync(outDir, { recursive: true });
const setup = require("fs").readFileSync(`setup-shots-${theme}.js`, "utf8").length > 0;
const PAGES = [
  ["01-home", "pages/home/home"],
  ["02-growth", "pages/growth/growth"],
  ["03-me", "pages/me/me"],
  ["04-scenes", "pages/scenes/scenes"],
  ["05-stories", "pages/stories/stories"],
  ["06-topic-detail", "pages/topic-detail/topic-detail?id=101"],
  ["07-story-detail", "pages/story-detail/story-detail?id=201"],
  ["08-prep", "pages/prep/prep?id=201"],
  ["09-record", "pages/record/record?id=201"],
  ["10-report", "pages/report/report?id=201"],
  ["11-report-load", "pages/report-load/report-load?id=201"],
];
(async () => {
  for (const [name, path] of PAGES) {
    let done = false;
    for (let attempt = 1; attempt <= 2 && !done; attempt++) {
      try {
        const b = await chromium.launch();
        const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        await p.goto(`http://localhost:3212/?path=${path}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await p.waitForTimeout(2600);
        await p.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
        await b.close();
        done = true;
        console.log("OK", name);
      } catch (e) {
        console.log(`RETRY ${name} (${attempt}):`, String(e.message).slice(0, 60));
        try { await b.close(); } catch (_) {}
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    if (!done) console.log("FAIL", name);
  }
})();
