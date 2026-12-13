const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const shots = [
    ["pages/story-detail/story-detail&id=201", "/tmp/v23-story2.png"],
    ["pages/record/record&id=201", "/tmp/v23-record.png"],
    ["pages/me/me", "/tmp/v23-me.png"],
    ["pages/scenes/scenes", "/tmp/v23-scenes.png"],
    ["pages/stories/stories", "/tmp/v23-stories.png"],
  ];
  for (const [path, out] of shots) {
    await p.goto("http://localhost:3212/?path=" + path, { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(2400);
    await p.screenshot({ path: out });
    console.log("shot", out);
  }
  await b.close();
})();
