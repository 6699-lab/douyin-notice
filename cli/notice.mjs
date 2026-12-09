#!/usr/bin/env node
/**
 * 抖音互动消息（通知）批量清理 CLI
 *
 *   node notice.mjs whoami
 *   node notice.mjs list   [--group 960|601|all]
 *   node notice.mjs delete --keep 33,98,514   [--group all] [--max N]
 *   node notice.mjs delete --types 41,45      [--group all] [--max N]
 *   node notice.mjs delete --person 小潘      [--group all] [--max N]
 *   node notice.mjs wipe                      [--group all] [--max N]
 *   node notice.mjs learn-del   # 手动删一条通知，捕获删除接口签名
 *   node notice.mjs launch      # 后台启动带调试端口的 Chrome
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { connect, ensurePanel, sleep } from './lib.mjs';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const CACHE = path.join(DIR, 'cache');
fs.mkdirSync(CACHE, { recursive: true });
const URLS_FILE = path.join(CACHE, 'urls.json');
const load = () => { try { return JSON.parse(fs.readFileSync(URLS_FILE, 'utf8')); } catch { return {}; } };
const save = (o) => fs.writeFileSync(URLS_FILE, JSON.stringify({ ...load(), ...o }, null, 2));

const TYPES = {
  31: '回复了你的评论', 33: '关注了你', 41: '赞了你的评论', 45: '提及/关注动态',
  98: '关注请求', 514: '赞了你推荐的作品', 9002: '也推荐了这个作品',
};
const SENDER_PATHS = [
  (it) => it?.at?.user_info, (it) => it?.digg?.from_user?.[0], (it) => it?.digg?.comment?.user,
  (it) => it?.comment?.user, (it) => it?.comment?.comment?.user, (it) => it?.interactive_notice?.from_user?.[0],
];
function sender(it) {
  for (const get of SENDER_PATHS) {
    const u = get(it);
    if (u && (u.remark_name || u.nickname)) return { name: u.remark_name || u.nickname, remark: u.remark_name || '', nick: u.nickname || '' };
  }
  const sm = it?.general_notice?.sender_name;
  return { name: sm || '(未知)', remark: '', nick: '' };
}
function text(it) {
  return String(it?.digg?.comment?.text || it?.at?.content || it?.at?.level1_comment || it?.comment?.text || it?.general_notice?.content || it?.interactive_notice?.content || '').slice(0, 80);
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'; out[k] = v; }
    else out._.push(a);
  }
  return out;
}

function spawnChrome() {
  const child = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--remote-debugging-port=9222', `--user-data-dir=${process.env.HOME}/.dsh/douyin-chrome`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1440,950', 'https://www.douyin.com/jingxuan',
  ], { detached: true, stdio: 'ignore' });
  child.unref();
}

async function ensurePage() {
  const { b, page } = await connect();
  if (!(page.url() || '').includes('douyin.com')) {
    await page.goto('https://www.douyin.com/jingxuan', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(3500);
  }
  return { b, page };
}

async function ensureChrome() {
  try { return await ensurePage(); }
  catch {
    console.error('[*] 调试端口 9222 没开，正在后台启动 Chrome…');
    spawnChrome();
    for (let i = 0; i < 12; i++) {
      await sleep(1000);
      try { return await ensurePage(); } catch {}
    }
    console.error('[x] 启动失败。手动运行：\n    douyin-notice launch');
    process.exit(2);
  }
}

async function captureUrls(page, groups = ['960', '601']) {
  const got = {};
  const onReq = (r) => { const u = r.url(); if (u.includes('/aweme/v1/web/notice/?') && r.method() === 'GET') { try { const g = new URL(u).searchParams.get('notice_group'); if (g && !got[g]) got[g] = u; } catch {} } };
  page.on('request', onReq);
  await ensurePanel(page);
  await sleep(1200);
  // 触发两类请求：切一次筛选再切回来
  for (const g of groups) {
    const dd = await page.evaluate(() => { const el = document.querySelector('[data-e2e="cur-filter"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; });
    if (!dd) break;
    await page.mouse.click(dd.x, dd.y); await sleep(800);
    const label = g === '601' ? '@我的' : '全部消息';
    const pos = await page.evaluate((label) => {
      const els = [...document.querySelectorAll('div,span,li')].filter((e) => (e.innerText || '').trim() === label);
      const e = els.find((x) => { const r = x.getBoundingClientRect(); return r.y > 60 && r.width > 20 && r.width < 170; });
      if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    }, label);
    if (pos) { await page.mouse.click(pos.x, pos.y); await sleep(1600); }
  }
  page.off('request', onReq);
  return got;
}

async function listUrl(page, group) {
  const cache = load();
  if (cache[`list_${group}`]) return cache[`list_${group}`];
  const got = await captureUrls(page);
  if (got[group]) { save(Object.fromEntries(Object.entries(got).map(([g, u]) => [`list_${g}`, u]))); return got[group]; }
  throw new Error(`拿不到 group=${group} 的列表接口，打开通知面板后重试`);
}

async function paginate(page, baseUrl, group, maxTime = 0, onPage) {
  const seen = new Map();
  let mt = maxTime;
  for (let p = 0; p < 500; p++) {
    const u = new URL(baseUrl);
    u.searchParams.set('notice_group', String(group));
    u.searchParams.set('count', '20');
    u.searchParams.set('min_time', '0');
    u.searchParams.set('max_time', String(mt));
    let d = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { d = await page.evaluate(async (url) => { const r = await fetch(url, { credentials: 'include' }); return await r.json(); }, u.toString()); break; }
      catch (e) { await sleep(1500); }
    }
    if (!d) throw new Error('列表接口请求失败（页面可能还没加载好），稍后重试');
    if (d.status_code !== 0) throw new Error(`列表接口返回 status_code=${d.status_code}，签名可能过期，可删除 cache/urls.json 后重试`);
    const items = d.notice_list_v2 || [];
    let added = 0;
    for (const it of items) if (!seen.has(it.nid_str)) { seen.set(it.nid_str, it); added++; }
    if (onPage) onPage({ page: p + 1, got: items.length, total: seen.size });
    const oldest = items.length ? Math.min(...items.map((x) => x.create_time)) : 0;
    if (!d.has_more || !items.length || added === 0 || !oldest) break;
    mt = oldest - 1;
    await sleep(80);
  }
  return [...seen.values()];
}

async function delUrlFromCacheOrLearn(page, forceLearn) {
  const cache = load();
  if (!forceLearn && cache.del_url) return cache.del_url;
  console.log('[*] 第一次删除需要学习一次删除签名。请在刚打开的抖音窗口里：');
  console.log('    1) 打开右上角「通知」面板  2) 悬停任意一条  3) 点 ⋯ → 删除消息');
  console.log('    （只是学习签名，这条本来就会被删掉；脚本会等 90 秒）');
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('90 秒内没捕获到删除请求，可重试 learn-del')), 90000);
    const onReq = (r) => { const u = r.url(); if (u.includes('/aweme/v1/web/notice/del/') && r.method() === 'POST') { clearTimeout(timer); page.off('request', onReq); save({ del_url: u }); console.log('[+] 已捕获删除接口并缓存'); resolve(u); } };
    page.on('request', onReq);
  });
}

async function doDelete(page, delUrl, items) {
  let ok = 0, fail = 0;
  for (const it of items) {
    const r = await page.evaluate(async ({ url, body }) => {
      try {
        const res = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body });
        const t = await res.text();
        let code = -1; try { code = JSON.parse(t).status_code; } catch {}
        return { s: res.status, code };
      } catch (e) { return { s: 0, err: String(e).slice(0, 80) }; }
    }, { url: delUrl, body: `action_type=0&notice_id_str=${it.nid_str}` });
    if (r.s === 200 && r.code === 0) { ok++; if (ok % 25 === 0) console.log(`    …已删 ${ok}`); }
    else { fail++; console.log(`    [!] 失败 type=${it.type} nid=${it.nid_str} ${JSON.stringify(r)}`); if (fail >= 5) { console.log('    [x] 连续失败，熔断停止'); break; } }
    await sleep(100);
  }
  return { ok, fail };
}

function printList(items, group) {
  const byType = {}; const byPerson = {};
  for (const it of items) {
    byType[it.type] = (byType[it.type] || 0) + 1;
    const s = sender(it); byPerson[s.name] = (byPerson[s.name] || 0) + 1;
  }
  console.log(`group ${group}: 共 ${items.length} 条`);
  for (const [t, n] of Object.entries(byType).sort((a, b) => b[1] - a[1])) console.log(`  type ${t} ${TYPES[t] || '?'}: ${n}`);
  console.log('  按人：' + Object.entries(byPerson).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}:${v}`).join(' , '));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || 'list';

  if (cmd === 'launch') {
    spawnChrome();
    console.log('[+] Chrome 已后台启动（调试端口 9222）。');
    return;
  }

  const { b, page } = await ensureChrome();

  // 未登录时给明确提示，而不是让人猜 status_code=8
  const loggedOut = await page.evaluate(() => /扫码登录/.test(document.body.innerText) || !!document.querySelector('[data-e2e="login-button"]')).catch(() => false);
  if (loggedOut) {
    console.error('[x] 调试 Chrome 里的抖音是未登录状态。请在刚打开的那个窗口里扫码/短信登录，然后再跑一次。');
    console.error('    （登录态存在 ~/.dsh/douyin-chrome，登录一次即可长期复用）');
    await b.disconnect(); process.exit(3);
  }

  if (cmd === 'whoami') {
    await page.goto('https://www.douyin.com/user/self', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(4000);
    const info = await page.evaluate(() => {
      const t = document.body.innerText;
      const name = (t.match(/^(.+?)\n/) || [])[1] || '';
      const douyin = (t.match(/抖音号[:：]\s*(\w+)/) || [])[1] || '';
      const stat = (t.match(/关注\s+(\d+)[\s\S]{0,20}?粉丝\s+(\d+)[\s\S]{0,20}?获赞\s+(\d+)/) || []).slice(1);
      return { name, douyin, stat };
    });
    console.log(JSON.stringify(info, null, 2));
    await page.goto('https://www.douyin.com/jingxuan', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await b.disconnect(); return;
  }

  const groups = (args.group && args.group !== 'all') ? [args.group] : ['960', '601'];

  if (cmd === 'learn-del') {
    await delUrlFromCacheOrLearn(page, true);
    await b.disconnect(); return;
  }

  const all = [];
  for (const g of groups) {
    const url = await listUrl(page, g);
    const items = await paginate(page, url, g, 0, ({ page: p, got, total }) => { if (p === 1 || p % 10 === 0) console.log(`    ${g} p${p}: +${got} total ${total}`); });
    for (const it of items) all.push({ ...it, __group: g });
    if (cmd === 'list') printList(items, g);
  }

  if (cmd === 'list') { console.log(`合计 ${all.length} 条`); await b.disconnect(); return; }

  let targets = all;
  const max = Number(args.max || 0);
  if (cmd === 'wipe') {
    // 全部删除，循环到空
  } else if (args.keep) {
    const keep = new Set(String(args.keep).split(',').map((s) => s.trim()).filter(Boolean));
    targets = all.filter((it) => !keep.has(String(it.type)));
  } else if (args.types) {
    const want = new Set(String(args.types).split(',').map((s) => s.trim()).filter(Boolean));
    targets = all.filter((it) => want.has(String(it.type)));
  } else if (args.person) {
    targets = all.filter((it) => { const s = sender(it); return s.name.includes(args.person) || s.remark.includes(args.person) || s.nick.includes(args.person); });
  } else if (cmd !== 'wipe') {
    console.log('[x] delete 需要 --keep / --types / --person 之一（或改用 wipe）'); await b.disconnect(); process.exit(1);
  }
  if (max > 0) targets = targets.slice(0, max);

  console.log(`[*] 待删 ${targets.length} 条（共扫到 ${all.length} 条）`);
  if (!targets.length) { console.log('[=] 没有匹配项，什么都不做'); await b.disconnect(); return; }
  if (!args.yes) {
    for (const it of targets.slice(0, 15)) console.log(`    · [${it.type}] ${sender(it).name}  ${text(it).slice(0, 30)}`);
    if (targets.length > 15) console.log(`    … 其余 ${targets.length - 15} 条`);
    console.log('[=] 这只是预览。确认无误后加 --yes 执行删除（不可撤销）。');
    await b.disconnect(); return;
  }

  const delUrl = await delUrlFromCacheOrLearn(page, false);
  const { ok, fail } = await doDelete(page, delUrl, targets);
  console.log(`[=] 删除完成：成功 ${ok}，失败 ${fail}`);

  if (cmd === 'wipe') {
    // 复核
    for (const g of groups) {
      const url = await listUrl(page, g);
      const left = await paginate(page, url, g);
      console.log(`[=] group ${g} 剩余 ${left.length} 条`);
    }
  }
  await b.disconnect();
}

main().catch((e) => { console.error('[x]', e.message); process.exit(1); });
