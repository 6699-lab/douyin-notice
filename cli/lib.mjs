export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function connect() {
  const puppeteer = (await import('puppeteer-core')).default;
  const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
  const pages = await b.pages();
  const page = pages.find(p => (p.url()||'').includes('douyin.com')) || pages[0];
  return { b, page };
}
export const panelOpen = (page) => page.evaluate(() => document.body.innerText.includes('互动消息'));
export async function ensurePanel(page, log = console.log) {
  // 个人主页等页面通知面板打不开，先回到精选页
  if (!/jingxuan|\/video\//.test(page.url())) {
    await page.goto('https://www.douyin.com/jingxuan', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(2500);
  }
  for (let i = 0; i < 6; i++) {
    if (await panelOpen(page)) return true;
    const bell = await page.evaluate(() => { const el=[...document.querySelectorAll('[data-e2e="something-button"]')].find(x=>(x.innerText||'').includes('通知')); if(!el) return null; const r=el.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}; });
    if (!bell) { log('no bell'); return false; }
    await page.mouse.move(bell.x, bell.y); await sleep(250);
    await page.mouse.click(bell.x, bell.y); await sleep(1400);
  }
  const ok = await panelOpen(page);
  log('ensurePanel ->', ok);
  return ok;
}
export const KEEP = (t) => /关注了你|赞了/.test(t);
export async function listItems(page) {
  return page.evaluate(() => {
    const out = []; const seen = new Set();
    for (const e of document.querySelectorAll('div')) {
      const t = (e.innerText||'').trim();
      if (!t || t.length > 140) continue;
      if (!/(回复了你的评论|评论了你的作品|在评论中提到了你|关注了你|赞了你)/.test(t)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 150 || r.height < 20 || r.height > 120) continue;
      if (r.x < 1000) continue;
      const k = Math.round(r.y) + '|' + t.slice(0,18);
      if (seen.has(k)) continue; seen.add(k);
      out.push({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), w: Math.round(r.width), h: Math.round(r.height), t: t.replace(/\n/g,' | ') });
    }
    out.sort((a,b)=>a.y-b.y);
    return out;
  });
}
export async function moreBtn(page, itemY) {
  return page.evaluate(({ cy }) => {
    let best = null;
    for (const e of document.querySelectorAll('div,button,span')) {
      const r = e.getBoundingClientRect();
      if (r.width < 12 || r.width > 44 || r.height < 12 || r.height > 44) continue;
      if (Math.abs((r.y+r.height/2) - cy) > 60) continue;
      if (r.x < 1240) continue;
      if (!e.querySelector('svg')) continue;
      best = { x: Math.round(r.x+r.width/2), y: Math.round(r.y+r.height/2) };
    }
    return best;
  }, { cy: itemY });
}

export async function outerItems(page) {
  return page.evaluate(() => {
    const PAT = /(回复了你的评论|评论了你的作品|在评论中提到了你|关注了你|赞了你)/;
    const out = [];
    for (const e of document.querySelectorAll('div')) {
      const t = (e.innerText||'').trim();
      if (!t || t.length > 140 || !PAT.test(t)) continue;
      const pt = (e.parentElement?.innerText || '').trim();
      if (PAT.test(pt) && pt.length <= 160) continue; // keep outermost only
      const r = e.getBoundingClientRect();
      if (r.width < 150 || r.height < 20 || r.height > 130 || r.x < 1000) continue;
      out.push({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), top: Math.round(r.y), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), t: t.replace(/\n/g,' | ') });
    }
    out.sort((a,b)=>a.top-b.top);
    return out;
  });
}
export async function moreBtnFor(page, item) {
  return page.evaluate(({ top, bottom }) => {
    let best = null;
    for (const e of document.querySelectorAll('div,button,span')) {
      const r = e.getBoundingClientRect();
      if (r.width < 12 || r.width > 46 || r.height < 12 || r.height > 46) continue;
      const cy = r.y + r.height/2;
      if (cy < top - 5 || cy > top + 65) continue;
      if (r.x < 1240) continue;
      if (!e.querySelector('svg')) continue;
      best = { x: Math.round(r.x+r.width/2), y: Math.round(cy) };
    }
    return best;
  }, { top: item.top, bottom: item.bottom });
}
