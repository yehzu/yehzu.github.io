#!/usr/bin/env node
// 並排閱讀的站外連結清單：掃 content/ 裡內文連到站外的連結，逐一看對方准不准被嵌進別人的頁面，
// 結果寫到 data/embeds.json。Hugo 建置時照這份清單，只替可以嵌的連結加上 data-sp-embed
// （themes/washi/layouts/_markup/render-link.html）；其餘站外連結一律開新分頁。
//
//   node scripts/check-embeds.mjs          只檢查清單裡還沒有的連結（部署時跑這個，結果才不會每次飄）
//   node scripts/check-embeds.mjs --all    全部重新檢查（定期手動跑，抓失效的連結）
//
// 可以嵌的條件：https、最後回 2xx 的 HTML、沒有 X-Frame-Options、
// CSP 的 frame-ancestors 沒有把我們擋在外面。連不上、逾時、被擋都算不能嵌——寧可開新分頁，不要開出空白側頁。
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'embeds.json');
const SITE = 'yehzu.net';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TIMEOUT = 20000;
const all = process.argv.includes('--all');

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
function linksIn(md) {
  const found = new Set();
  for (const m of md.matchAll(/\]\(\s*<?(https?:\/\/[^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/g)) found.add(m[1]);
  for (const m of md.matchAll(/<(https?:\/\/[^\s>]+)>/g)) found.add(m[1]);
  return found;
}

// frame-ancestors 准不准 https://yehzu.net 嵌它
function ancestorsAllow(csp) {
  for (const policy of csp.split(',')) {
    const dir = policy.split(';').map((s) => s.trim()).find((s) => /^frame-ancestors(\s|$)/i.test(s));
    if (!dir) continue;
    const ok = dir.split(/\s+/).slice(1).some((src) => {
      const s = src.toLowerCase();
      if (s === '*' || s === 'https:') return true;
      const host = s.replace(/^https:\/\//, '').replace(/[:/].*$/, '');
      return host === SITE || host === '*.' + SITE;
    });
    if (!ok) return false;
  }
  return true;
}

async function check(url) {
  if (!url.startsWith('https://')) return { embed: false, why: 'not https' };
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'zh-TW,zh;q=0.9,en;q=0.8' },
    });
    res.body?.cancel().catch(() => {});
    if (!res.url.startsWith('https://')) return { embed: false, why: 'redirects to http' };
    if (!res.ok) return { embed: false, why: 'status ' + res.status };
    const type = res.headers.get('content-type') || '';
    if (!/^(text\/html|application\/xhtml\+xml)/i.test(type)) return { embed: false, why: 'not html' };
    if (res.headers.get('x-frame-options')) return { embed: false, why: 'x-frame-options' };
    const csp = res.headers.get('content-security-policy');
    if (csp && !ancestorsAllow(csp)) return { embed: false, why: 'frame-ancestors' };
    return { embed: true, why: 'ok' };
  } catch (e) {
    return { embed: false, why: 'unreachable' };
  }
}

const urls = new Set();
for (const f of await walk(join(ROOT, 'content'))) for (const u of linksIn(await readFile(f, 'utf8'))) urls.add(u);

let old = {};
try { old = JSON.parse(await readFile(OUT, 'utf8')).urls || {}; } catch (e) {}

const result = {};
for (const url of [...urls].sort()) {
  if (!all && old[url]) { result[url] = old[url]; continue; }
  result[url] = await check(url);
  console.log((result[url].embed ? 'embed   ' : 'new tab ') + url + '  (' + result[url].why + ')');
}
await writeFile(OUT, JSON.stringify({ urls: result }, null, 2) + '\n');
console.log(Object.values(result).filter((r) => r.embed).length + ' / ' + Object.keys(result).length + ' can be embedded → data/embeds.json');
