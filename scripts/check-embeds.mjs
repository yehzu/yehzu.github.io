#!/usr/bin/env node
// 並排閱讀的站外連結清單：掃 content/ 裡內文連到站外的連結，逐一看對方准不准被嵌進別人的頁面，
// 結果寫到 data/embeds.json。Hugo 建置時照這份清單，只替可以嵌的連結加上 data-sp-embed
// （themes/washi/layouts/_markup/render-link.html）；其餘站外連結一律開新分頁。
//
//   node scripts/check-embeds.mjs            只看對方回的標頭。只會把連結「降」成開新分頁（對方明講不准、或連結已失效），
//                                            不會把新連結升成可嵌。部署時（.github/workflows/hugo.yml）跑的是這個。
//   node scripts/check-embeds.mjs --browser  標頭過關的，再用真的瀏覽器把它放進 iframe 看一次，確定畫得出東西才算可嵌。
//                                            寫了新文章、加了站外連結之後在自己電腦跑這個，再把 data/embeds.json commit 進去。
//                                            需要 playwright：npm i --no-save playwright && npx playwright install chromium
//                                            （裝在別處的話用 PLAYWRIGHT_DIR=那個資料夾 指過去）
//   加 --fresh   不看原本的清單，全部從頭判斷
//   加 --images  預覽卡連封面圖一起抓（縮成小圖存到 static/embeds/）。預設不抓：卡片只有字，不在這個站放別人的圖
//
// 為什麼標頭過關還不夠：有的網頁自己不擋，但一載入就用腳本轉去另一個不准嵌入的網址
// （join.heptabase.com → app.heptabase.com），只看標頭會開出一片空白的側頁。所以「可嵌」一定要瀏覽器實際看過。
// 標頭這一關：https、沒有 X-Frame-Options、CSP 的 frame-ancestors 沒有把我們擋在外面、不是 404／410。
// 查不出來的（被擋、逾時、對方伺服器出錯）沿用清單裡原本的結果；清單裡沒有的就當不能嵌——寧可開新分頁，不要開出空白側頁。
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'embeds.json');
const SITE = 'yehzu.net';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TIMEOUT = 20000;
const fresh = process.argv.includes('--fresh');
const useBrowser = process.argv.includes('--browser');
const withImages = process.argv.includes('--images');
const IMG_DIR = join(ROOT, 'static', 'embeds');   // 預覽卡的封面縮圖
const SETTLE = 7000;   // 載入後再等這麼久才看：給它時間跑完自己的轉址

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p));
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

// Markdown 的 [字](網址) 與 <網址>。網址照原文字面記（Hugo 的 .Destination 也是字面），不做正規化。
// 這裡沒抓到的寫法（參照式連結之類）不會進清單，那些連結就是開新分頁。
const URL_RE = String.raw`https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+`;
function linksIn(md) {
  const found = new Set();
  for (const m of md.matchAll(new RegExp(String.raw`\]\(\s*<?(${URL_RE})>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)`, 'g'))) found.add(m[1]);
  for (const m of md.matchAll(new RegExp(`<(${URL_RE})>`, 'g'))) found.add(m[1]);
  return found;
}
function ours(url) {
  try { const h = new URL(url).hostname; return h === SITE || h.endsWith('.' + SITE); } catch (e) { return true; }
}

// frame-ancestors 准不准 https://yehzu.net 嵌它。萬用的子網域寫法（*.yehzu.net）不含 yehzu.net 本身，不算。
function ancestorsAllow(csp) {
  const allowed = ['*', 'https:', SITE, 'https://' + SITE, 'https://' + SITE + ':443'];
  for (const policy of csp.split(',')) {
    const dir = policy.split(';').map((s) => s.trim()).find((s) => /^frame-ancestors(\s|$)/i.test(s));
    if (!dir) continue;
    if (!dir.split(/\s+/).slice(1).some((src) => allowed.includes(src.toLowerCase().replace(/\/$/, '')))) return false;
  }
  return true;
}

// sure：這個結果是對方明講的（標頭、2xx、404／410），還是這次只是沒查出來
async function check(url) {
  if (!url.startsWith('https://')) return { embed: false, why: 'not https', sure: true };
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'zh-TW,zh;q=0.9,en;q=0.8' },
    });
    res.body?.cancel().catch(() => {});
    if (!res.url.startsWith('https://')) return { embed: false, why: 'redirects to http', sure: true };
    if (res.headers.get('x-frame-options')) return { embed: false, why: 'x-frame-options', sure: true };
    const csp = res.headers.get('content-security-policy');
    if (csp && !ancestorsAllow(csp)) return { embed: false, why: 'frame-ancestors', sure: true };
    if (!res.ok) return { embed: false, why: 'status ' + res.status, sure: res.status === 404 || res.status === 410 };
    const type = res.headers.get('content-type') || '';
    if (!/^(text\/html|application\/xhtml\+xml)/i.test(type)) return { embed: false, why: 'not html', sure: true };
    return { embed: true, why: 'ok', sure: true };
  } catch (e) {
    return { embed: false, why: 'unreachable', sure: false };
  }
}

const urls = new Set();
for (const f of await walk(join(ROOT, 'content'))) {
  for (const u of linksIn(await readFile(f, 'utf8'))) if (!ours(u)) urls.add(u);
}

let old = {};
if (!fresh) try { old = JSON.parse(await readFile(OUT, 'utf8')).urls || {}; } catch (e) {}

// 用真的瀏覽器驗：開一頁假的 https://yehzu.net（內容是本機給的，不會連到正式站），
// 把那個網址用跟站上一樣的 sandbox 放進 iframe，等它安定下來，看最後停在哪、有沒有畫出東西。
async function openBrowser() {
  let mod;
  try { mod = await import('playwright'); } catch (e) {
    const dir = process.env.PLAYWRIGHT_DIR;
    if (!dir) throw new Error('找不到 playwright。先跑：npm i --no-save playwright && npx playwright install chromium');
    mod = await import(pathToFileURL(createRequire(join(resolve(dir), 'x.js')).resolve('playwright')).href);
  }
  return (mod.chromium || mod.default.chromium).launch();
}
async function render(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA, locale: 'zh-TW' });
  const page = await ctx.newPage();
  try {
    const host = 'https://' + SITE + '/__embed-check';
    await page.route(host, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>check</title>' }));
    await page.goto(host);
    let blocked = '';
    page.on('requestfailed', (r) => {
      if (r.isNavigationRequest() && r.frame() !== page.mainFrame() && r.frame().parentFrame() === page.mainFrame()) blocked = r.failure()?.errorText || 'failed';
    });
    await page.evaluate((u) => {
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');
      f.style.cssText = 'width:584px;height:780px;border:0';
      f.src = u;
      document.body.appendChild(f);
    }, url);
    await page.waitForTimeout(SETTLE);
    const frame = page.frames().find((f) => f.parentFrame() === page.mainFrame());
    if (!frame) return { embed: false, why: 'browser: no frame' };
    const at = frame.url();
    if (!at.startsWith('https://')) return { embed: false, why: 'browser: blocked' + (blocked ? ' (' + blocked + ')' : '') };
    const text = await frame.evaluate(() => (document.body ? document.body.innerText.trim().length : 0)).catch(() => 0);
    if (!text) return { embed: false, why: 'browser: blank' };
    return { embed: true, why: 'ok (browser)' };
  } catch (e) {
    return { embed: false, why: 'browser: error' };
  } finally {
    await ctx.close();
  }
}

// 不能嵌的連結，側頁裡放一張我們自己排的預覽卡。這裡只拿對方公開給分享預覽用的那幾個欄位
// （og:site_name／og:title／og:description／og:image，沒有就退到 <title> 與 meta description），不抓內文。
// 拿不到的欄位就留空。加了 --images 才抓封面圖：縮成寬 800 以內的小圖存到 static/embeds/，不直接連對方的圖（常常擋外站引用）。
// 簡介只留開頭一兩句（卡片上兩三行）：在句號處收；沒有句號就在逗號處收、補上刪節號；長長一串完全沒標點的就不放。
function brief(desc) {
  const MAX = 72;
  if (desc.length <= MAX) return desc;
  const head = desc.slice(0, MAX);
  let at = -1;
  for (const m of head.matchAll(/[。！？!?；]|\.(?=\s)/g)) if (m.index >= 16) at = m.index;
  if (at !== -1) return head.slice(0, at + 1);
  for (const m of head.matchAll(/[，、,：:]/g)) if (m.index >= 20) at = m.index;
  if (at !== -1) return head.slice(0, at) + '…';
  return /\s/.test(head.slice(30)) ? head.slice(0, head.lastIndexOf(' ')) + '…' : '';
}
const clip = (s, n) => { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
async function card(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA, locale: 'zh-TW' });
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    await page.waitForTimeout(2500);
    const m = await page.evaluate(() => {
      const meta = (...names) => { for (const n of names) { const e = document.querySelector(`meta[property="${n}"], meta[name="${n}"]`); const v = e && e.getAttribute('content'); if (v && v.trim()) return v.trim(); } return ''; };
      let image = meta('og:image:secure_url', 'og:image', 'twitter:image');
      try { image = image ? new URL(image, location.href).href : ''; } catch (e) { image = ''; }
      return { site: meta('og:site_name', 'application-name'), title: meta('og:title', 'twitter:title') || document.title, desc: meta('og:description', 'description', 'twitter:description'), image };
    });
    // 很多網站的標題是「頁面標題 | 網站名」，有的連 og:site_name 也填成一樣的整串：拆開，網站名只留後面那段
    let title = clip(m.title, 200), site = clip(m.site, 200), desc = clip(m.desc, 2000);
    const cut = title.match(/^(.+?)\s+[|│｜–—-]\s+([^|│｜–—-]+)$/);
    if (cut && (!site || site === title || site === cut[2])) { title = cut[1]; site = cut[2]; }
    if (site === title) site = '';
    // 簡介開頭又重複一次標題的，拿掉
    if (title && desc.startsWith(title)) desc = desc.slice(title.length).replace(/^[\s：:，,。.|│\-–—]+/, '');
    const out = {};
    if (site) out.site = clip(site, 40);
    if (title) out.title = clip(title, 120);
    if (brief(desc)) out.desc = brief(desc);
    if (withImages && m.image.startsWith('https://')) {
      // 在瀏覽器裡把圖縮小、轉成 JPEG；圖的位元組用同一個瀏覽器身分去要
      // 先用一般請求要；被擋的話（有的圖床只認瀏覽器），改成在分頁裡直接打開那張圖
      let res = await ctx.request.get(m.image, { timeout: TIMEOUT, headers: { referer: url } }).catch(() => null);
      if (!res || !res.ok()) {
        const p1 = await ctx.newPage();
        res = await p1.goto(m.image, { timeout: TIMEOUT }).catch(() => null);
      }
      const type = res && res.ok() ? (res.headers()['content-type'] || '') : '';
      if (/^image\/(jpeg|png|webp|gif|avif)/i.test(type)) {
        const b64 = (await res.body()).toString('base64');
        const p2 = await ctx.newPage();
        const jpg = await p2.evaluate(async ([type, b64]) => {
          const img = new Image();
          img.src = 'data:' + type + ';base64,' + b64;
          await img.decode();
          if (img.naturalWidth < 200 || img.naturalHeight < 120) return '';
          const k = Math.min(1, 800 / img.naturalWidth);
          const c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          const g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          g.drawImage(img, 0, 0, c.width, c.height);
          return c.toDataURL('image/jpeg', 0.82).split(',')[1] + '|' + c.width + '|' + c.height;
        }, [type.split(';')[0], b64]).catch(() => '');
        if (jpg) {
          const [data, w, h] = jpg.split('|');
          const name = createHash('sha1').update(url).digest('hex').slice(0, 12) + '.jpg';
          await mkdir(IMG_DIR, { recursive: true });
          await writeFile(join(IMG_DIR, name), Buffer.from(data, 'base64'));
          out.image = '/embeds/' + name; out.w = +w; out.h = +h;
        }
      }
    }
    return Object.keys(out).length ? out : null;
  } catch (e) {
    return null;
  } finally {
    await ctx.close();
  }
}

const list = [...urls].sort();
const heads = await Promise.all(list.map(check));
const browser = useBrowser ? await openBrowser() : null;
const result = {};
for (let i = 0; i < list.length; i++) {
  const url = list[i];
  const head = heads[i];
  const was = old[url];
  let now;
  if (head.sure && !head.embed) now = { embed: false, why: head.why };                 // 對方明講不准，或已失效
  else if (browser) now = await render(browser, url);                                    // 標頭過關或這次查不出來：瀏覽器說了算
  else if (was) now = { embed: was.embed, why: was.why };    // 沒開瀏覽器：沿用原本的
  else now = { embed: false, why: head.sure ? 'needs --browser check' : head.why };      // 新連結沒經瀏覽器看過，不嵌
  if (!now.embed) {
    // 預覽卡的資料：開了瀏覽器就重抓，抓不到或沒開就沿用原本的
    let c = (browser && await card(browser, url)) || (was && was.card);
    if (c && !withImages && c.image) { c = { ...c }; delete c.image; delete c.w; delete c.h; }
    if (c) now = { embed: false, why: now.why, card: c };
  }
  result[url] = now;
  console.log((now.embed ? 'embed   ' : 'card    ') + url + '  (' + now.why + (now.embed ? '' : now.card ? '; card: ' + Object.keys(now.card).filter((k) => k.length > 1).join(' ') : '; card: no data') + ')');
}
if (browser) await browser.close();
await writeFile(OUT, JSON.stringify({ urls: result }, null, 2) + '\n');
console.log(Object.values(result).filter((r) => r.embed).length + ' / ' + list.length + ' can be embedded → data/embeds.json');
