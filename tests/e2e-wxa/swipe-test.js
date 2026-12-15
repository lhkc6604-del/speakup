// 九言 首页滑动换题交互测试（2026-12-13 沉浸式滑动）
// 目的：量出「滑动松手 → 新题上屏」的感知延迟，验证沉浸式滑动真的做到 0 等待。
// 旧实现要等服务端 swap 往返（0.5–1s），新实现是本地槽位轮转（应 < 100ms）。
// 用法: node swipe-test.js <theme>
const { chromium } = require('playwright');
const path = require('path');

const THEME = process.argv[2] || 'bamboo';
const BASE = process.env.E2E_BASE || 'http://localhost:3212';

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2
  });
  const page = await context.newPage();

  await page.goto(`${BASE}/?path=pages/home/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(4000);

  // 小程序页面渲染在 webview iframe 里（不是主文档），先定位到那一帧
  const findWebview = async () => {
    for (const f of page.frames()) {
      if (!f.url().includes('/webview/')) continue;
      const ok = await f.evaluate(() => !!document.querySelector('.jy-deck-l1')).catch(() => false);
      if (ok) return f;
    }
    return null;
  };
  let vf = await findWebview();
  if (!vf) {
    // 还没渲染出来，多等几秒再找
    for (let i = 0; i < 10 && !vf; i++) {
      await page.waitForTimeout(500);
      vf = await findWebview();
    }
  }
  if (!vf) {
    console.log('FAIL: 找不到 webview 帧（首页没渲染）');
    process.exit(1);
  }

  // 读当前展示的题目标题（顶层卡 = .jy-deck-l1 的标题）
  const readTitle = () =>
    vf.evaluate(() => {
      const el = document.querySelector('.jy-deck-l1 .jy-hero-title');
      return el ? el.textContent.trim() : '';
    });

  const before = await readTitle();
  console.log('滑动前顶层卡：', before);
  if (!before) {
    console.log('FAIL: 读不到顶层卡标题');
    process.exit(1);
  }

  // 顶层卡的几何位置（用来算滑动起点）
  // 注意：卡在 webview iframe 里，getBoundingClientRect 是 iframe 内坐标，
  // 要加上 iframe 在主文档里的偏移才能派发到正确的屏幕位置。
  const box = await vf.evaluate(() => {
    const el = document.querySelector('.jy-deck-l1');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  // iframe 相对主文档的偏移
  const off = await page.evaluate(() => {
    const fr = [...document.querySelectorAll('iframe')].find((f) => (f.src || '').includes('/webview/'));
    if (!fr) return { x: 0, y: 0 };
    const r = fr.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  if (!box) {
    console.log('FAIL: 顶层卡不存在');
    process.exit(1);
  }

  // 用真实触摸事件模拟右滑（超过 48px 阈值）。
  // 需求04（2026-12-15）后左滑=回看不换题，换题主路径改为右滑，这里同步对齐。
  const y = off.y + box.y + Math.min(60, box.h / 3);
  const x0 = off.x + box.x + box.w * 0.15;
  const x1 = off.x + box.x + box.w * 0.75;

  const client = await page.context().newCDPSession(page);
  const touch = (type, x) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }]
    });

  await touch('touchStart', x0);
  // 分几步移动（真实手指轨迹，触发 touchmove）
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', x0 + ((x1 - x0) * i) / steps);
    await page.waitForTimeout(16);
  }
  // 松手瞬间开始计时
  const t0 = Date.now();
  await touch('touchEnd', x1);

  // 关键指标不是「动画总时长」（飞出动画本身就要 ~340ms，那是设计的一部分），
  // 而是「空白期」：卡片飞出后、新题接上之前，有没有出现空屏 / 骨架卡。
  // 每 16ms 采样一次顶层卡内容，记录出现空内容的时长。
  let after = before;
  let elapsed = -1;
  let blankMs = 0;
  let sawSkeleton = false;
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(16);
    const snap = await vf.evaluate(() => {
      const l1 = document.querySelector('.jy-deck-l1');
      const t = l1 ? l1.querySelector('.jy-hero-title') : null;
      const sk = l1 ? l1.querySelector('.jy-ghost-lines') : null;
      return {
        title: t ? t.textContent.trim() : '',
        skeleton: !!sk
      };
    });
    if (snap.skeleton) sawSkeleton = true;
    if (!snap.title) blankMs += 16; // 顶层没内容 = 空白/骨架期
    if (snap.title && snap.title !== before) {
      after = snap.title;
      elapsed = Date.now() - t0;
      break;
    }
  }

  console.log('滑动后顶层卡：', after || '(未变化)');
  console.log('接上耗时：', elapsed >= 0 ? `${elapsed}ms（含飞出动画时长）` : '超时（3s 内没换题）');
  console.log('空白期：', `${blankMs}ms`, sawSkeleton ? '（出现过骨架卡）' : '（无骨架卡）');

  // 连续滑 5 次：验证队列逐个上移 + 耗尽后 refill，滑出来的题始终是「下一道」
  const seen = [before, after];
  let last = after;
  let allOk = true;
  for (let k = 0; k < 4; k++) {
    const b4 = last;
    await touch('touchStart', x0);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', x0 + ((x1 - x0) * i) / steps);
      await page.waitForTimeout(16);
    }
    const tk = Date.now();
    await touch('touchEnd', x1);
    let a4 = b4;
    let el4 = -1;
    for (let i = 0; i < 80; i++) {
      await page.waitForTimeout(20);
      a4 = await readTitle();
      if (a4 && a4 !== b4) { el4 = Date.now() - tk; break; }
    }
    if (el4 < 0 || a4 === b4) {
      console.log(`第 ${k + 3} 次滑动：未换题（${a4 || '(空)'}）`);
      allOk = false;
      break;
    }
    if (a4 === seen[seen.length - 1]) {
      console.log(`第 ${k + 3} 次滑动：题目重复（${a4}）`);
      allOk = false;
    }
    seen.push(a4);
    last = a4;
  }
  console.log('连续滑动序列：', seen.map((t) => t.slice(0, 12)).join(' → '));

  const elapsed2 = elapsed;
  const ok1 = elapsed >= 0 && blankMs < 100 && elapsed < 600;
  const ok2 = allOk && seen.length >= 4;

  // 判定标准（对标「稳稳表达」的沉浸式手）：
  //   1) 换到了新题（队列生效）
  //   2) 空白期 < 100ms —— 用户看不到「卡片飞走 → 空屏 → 新题突然出现」
  //   3) 换题总时长 < 600ms（飞出动画 340ms + 轮转）
  //   4) 连滑 5 次不重复、不卡住（队列逐个上移 + 耗尽后 refill）
  console.log(ok1 && ok2 ? 'PASS 沉浸式滑动达标（无空白等待）' : 'FAIL 滑动体验不达标');
  process.exit(ok1 && ok2 ? 0 : 1);
})().catch((e) => {
  console.error('ERROR', e.message);
  process.exit(1);
});
