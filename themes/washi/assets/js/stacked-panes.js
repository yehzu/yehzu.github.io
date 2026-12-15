// 並排閱讀：內文裡連到本站其他文章的連結，點了不跳頁，那一篇從右邊滑開，跟原文並排。
// 滑開的文章裡再點站內文章連結，就再往右開一層。放不下時，前面的層收成左邊一條直排標題的書脊。
// 並排的時候，在前面任何一篇的內文上點一下，就回到那一篇、它右邊的層收掉。
// 手機上是一層蓋一層，頂列有返回。
// 連到站外的連結也從右邊滑開，讀者不會被帶離這一頁：
// ・建置時確認過對方准許嵌入的（帶 data-sp-embed）：側頁裡裝的是那個網頁本身。
//   在側頁裡再點連結，就在同一個側頁裡換頁，不會再往右開一層。
// ・其餘的（帶 data-sp-card）：側頁裡是一張預覽卡——網站名、標題、簡介、封面圖，下面一顆「前往原網站」開新分頁。
// 手機上兩種都照 HTML 寫的開新分頁。
// 每一層都記在網址（?stacked=/posts/…/），上一頁收一層、重新整理會還原。
// 沒有 JS 時連結就是一般連結；按著 cmd／ctrl／shift 點、或用中鍵點，也照瀏覽器原本的行為。
(function () {
  'use strict';
  var cfg = document.getElementById('sp-config');
  var frame = document.querySelector('.frame');
  var rootBody = document.querySelector('.post .post-body');
  if (!cfg || !frame || !rootBody) return;
  if (!window.fetch || !window.DOMParser || !window.URLSearchParams || !window.matchMedia) return;
  if (!window.history || !history.pushState) return;

  var t = cfg.dataset;
  var PARAM = 'stacked';
  var POST_RE = /^\/(?:en\/)?posts\/[^\/]+\/$/;
  var SPINE = 46;        // 書脊寬
  var W_MAX = 584;       // 一層最寬：內文 520＋左右各 32
  var W_MIN = 480;       // 窄於這個就不跟原文並排，原文改收成書脊
  var W_TEXT = 552;      // 內文 520＋左右各 16：層寬不小於這個，內文欄就維持 520、不會重新斷行
  var SPINE_MIN = 28;    // 書脊再窄，直排標題就看不到了
  var GAP = 32;          // 原文內文右緣到第一層之間至少留這麼多
  var MOBILE = 720;      // 跟 washi.css 的手機斷點是同一個數字
  var MAX_LAYERS = 12;
  var REVEAL = 2500;     // 站外側頁最多等這麼久就顯示：load 事件要等對方所有資源到齊，內容通常早就畫好了
  // 站外側頁的權限：可以跑它自己的腳本、送表單、開新分頁；不給 allow-top-navigation，
  // 它沒辦法把整個視窗導去別的地方。
  var SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';
  var DUR = 480;         // 跟 washi.css 的 --sp-dur 是同一個數字
  // 寬螢幕上原文的留言浮在內文左邊的頁邊（244px）；原文左移讓位時不能把它推出畫面。
  var WIDE = window.matchMedia('(min-width: 1380px)');
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');

  var html = document.documentElement;
  var rootPath = location.pathname;
  var rootTitleEl = document.querySelector('.post-head .v-title') || document.querySelector('.post-body .en-title');
  var rootTitle = rootTitleEl ? rootTitleEl.textContent.trim() : document.title;

  var panes = [];   // 由左到右；panes[i] 是第 i+1 層
  var cache = {};   // path → { data, promise }
  var stack = null;
  var veil = null;
  var rootSpine = null;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function norm(path) {
    try { return new URL(path, location.origin).pathname; } catch (e) { return ''; }
  }
  function same(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function paths() { return panes.map(function (p) { return p.path; }); }
  // 站外側頁那一層的 path 是完整網址；站內文章是 /posts/…/
  function isExt(path) { return /^https:\/\//.test(path); }
  function absLeft(node) {
    var x = 0;
    while (node) { x += node.offsetLeft; node = node.offsetParent; }
    return x;
  }

  // ── 網址 ────────────────────────────────────
  function pathsFromURL() {
    var out = [];
    var ext = '';
    new URLSearchParams(location.search).getAll(PARAM).forEach(function (raw) {
      if (ext) return;   // 站外側頁後面不會再有層
      if (isExt(raw)) {
        // 站外網址先收下；是不是真的出自前一層內文裡准許嵌入的連結，開那一層時才查（checkExt）
        try {
          var u = new URL(raw);
          if (u.origin !== location.origin) ext = u.href;
        } catch (e) {}
        return;
      }
      if (raw.charAt(0) !== '/' || raw.charAt(1) === '/') return;
      var p = norm(raw);
      if (!POST_RE.test(p) || p === rootPath || out.indexOf(p) !== -1) return;
      if (out.length < MAX_LAYERS) out.push(p);
    });
    if (ext && out.length < MAX_LAYERS) out.push(ext);
    return out;
  }
  function urlFor(list) {
    var u = new URL(location.href);
    u.searchParams.delete(PARAM);
    var parts = [];
    var rest = u.searchParams.toString();
    if (rest) parts.push(rest);
    list.forEach(function (p) { parts.push(PARAM + '=' + (isExt(p) ? encodeURIComponent(p) : p)); });
    return u.pathname + (parts.length ? '?' + parts.join('&') : '') + u.hash;
  }

  // 換到 target 這組層。收層時如果上一筆瀏覽紀錄剛好就是那個狀態，就用上一頁回去，紀錄才不會越疊越長。
  var backing = 0;   // 已經叫瀏覽器回上一筆、還沒回來；這段時間不再動紀錄，免得多退一筆
  function go(target, opts) {
    if (backing) return;
    var cur = paths();
    if (same(cur, target)) return;
    var st = history.state;
    // 站外側頁裡換過頁的話，瀏覽紀錄裡多了它自己的幾筆，「上一頁」退的是側頁裡的那一頁、不是收層：
    // 這時候改成往前記一筆。紀錄筆數沒變（也還沒到瀏覽器的上限）才知道它沒換過頁。
    // 已知的限制：這樣收掉之後按瀏覽器的上一頁，會先把側頁開回來，而且側頁留下的那幾筆各要多按一次
    // （側頁已經不在，那幾筆沒有東西可退）。瀏覽器不讓外層知道側頁在紀錄裡走了幾步，沒辦法替它跳過。
    var last = panes[panes.length - 1];
    var clean = !last || !last.frame || (history.length === last.histLen && history.length < 50);
    if (clean && target.length < cur.length && st && st.sp && st.prev && same(st.prev, target)) {
      backing = setTimeout(function () { backing = 0; }, 1000);
      history.back();
      return;
    }
    holdScroll();
    history.pushState({ sp: true, prev: cur }, '', urlFor(target));
    sync(target, true, opts);
    last = panes[panes.length - 1];
    if (last && last.frame) last.histLen = history.length;
  }

  // 開著層的時候，原文捲到哪裡由我們自己顧：瀏覽器在上一頁／下一頁時會把捲動位置還原成
  // 「離開那一筆紀錄時」的位置，收一層原文就會跳走。沒有層的時候交還給瀏覽器，
  // 從別頁按上一頁回來才會回到原本讀到的地方。
  function holdScroll() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  }
  function releaseScroll() {
    if ('scrollRestoration' in history && !panes.length) history.scrollRestoration = 'auto';
  }
  // 原文目前捲到哪裡。捲動事件是下一格才送的，所以瀏覽器剛把位置還原掉的那一刻，這裡還是原本的值。
  var rootY = window.pageYOffset;
  window.addEventListener('scroll', function () { rootY = window.pageYOffset; }, { passive: true });
  // 有的瀏覽器（WebKit）在 popstate 之後才還原捲動位置，上面的設定來不及擋：事後看到被搬走就搬回來。
  function keepScroll(y, then) {
    var fix = function () { if (Math.abs(window.pageYOffset - y) > 1) window.scrollTo(0, y); };
    fix();
    requestAnimationFrame(fix);
    setTimeout(function () { fix(); if (then) then(); }, 120);
  }

  // ── 讀文章 ──────────────────────────────────
  function load(path) {
    if (cache[path]) return cache[path];
    var entry = cache[path] = { data: null, promise: null };
    entry.promise = fetch(path, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error(String(res.status));
        return res.text();
      })
      .then(function (text) {
        var doc = new DOMParser().parseFromString(text, 'text/html');
        var art = doc.querySelector('.post .post-body');
        if (!doc.body || !doc.body.classList.contains('section-posts') || !art || !art.querySelector('.prose')) {
          throw new Error('not a post');
        }
        var inline = art.querySelector('.en-title');
        var head = doc.querySelector('.post-head .v-title') || inline;
        var time = doc.querySelector('.post-head time');
        var katex = doc.querySelector('link[rel="stylesheet"][href*="katex"]');
        entry.data = {
          title: head ? head.textContent.trim() : path,
          inlineTitle: !!inline,
          date: time ? time.textContent.trim() : '',
          datetime: time ? time.getAttribute('datetime') : '',
          lang: doc.documentElement.getAttribute('lang') || '',
          article: art,
          katex: katex ? katex.getAttribute('href') : '',
        };
        warmFonts(art);
        return entry.data;
      });
    entry.promise.catch(function () { delete cache[path]; });
    return entry;
  }

  // 中文字型是照字切成很多小檔、用到才下載的。先把這一篇會用到的字要回來，
  // 滑開時字型才不會在過場中途才到、害整層重排一次。
  function warmFonts(art) {
    if (!document.fonts || !document.fonts.load) return;
    try {
      var family = getComputedStyle(document.body).fontFamily;
      var text = art.textContent || '';
      ['500', '600', '900'].forEach(function (w) {
        document.fonts.load(w + ' 16px ' + family, text).catch(function () {});
      });
    } catch (e) {}
  }

  // ── 一層 ────────────────────────────────────
  function makeSpine(title, onClick) {
    var b = el('button', 'sp-spine');
    b.type = 'button';
    b.appendChild(el('span', '', title));
    b.addEventListener('click', onClick);
    labelSpine(b, title);
    return b;
  }
  function labelSpine(b, title) {
    b.firstChild.textContent = title;
    b.setAttribute('aria-label', t.tBack + ' ' + title);
    b.title = title;
  }

  function build() {
    if (stack) return;
    stack = el('div', 'sp-stack');
    veil = el('div', 'sp-veil');
    rootSpine = makeSpine(rootTitle, function () { go([]); });
    rootSpine.classList.add('sp-root-spine');
    stack.appendChild(veil);
    stack.appendChild(rootSpine);
    // iOS／iPadOS 的 Safari 只對「本身有點擊處理」的元素送出點擊；掛個空的，內文上的點擊才會傳到 document
    var noop = function () {};
    stack.addEventListener('click', noop);
    var post = document.querySelector('.post');
    if (post) post.addEventListener('click', noop);
    document.body.appendChild(stack);
  }

  function makePane(path, opts) {
    var p = {
      path: path, title: (opts && opts.label) || '', origin: (opts && opts.origin) || null,
      hash: (opts && opts.hash) || '', dead: false,
    };
    var sec = p.el = el('section', 'sp-pane');
    sec.setAttribute('data-path', path);
    p.ext = isExt(path);
    p.histLen = -1;

    p.spine = makeSpine(p.title, function () { go(paths().slice(0, panes.indexOf(p) + 1)); });

    p.body = el('div', 'sp-body');
    p.body.tabIndex = -1;
    var bar = el('div', 'sp-bar');
    p.close = el('button', 'sp-close');
    p.close.type = 'button';
    // 頂列只有一顆：「←　前一篇的標題」，按了收掉這一層、回到前一篇
    p.close.appendChild(el('span', 'sp-arrow', '←'));
    p.closeTo = el('span', 'sp-close-to');
    p.close.appendChild(p.closeTo);
    p.close.addEventListener('click', function () { go(paths().slice(0, panes.indexOf(p))); });
    bar.appendChild(p.close);

    p.content = el('div', 'sp-content');
    p.body.appendChild(bar);
    p.body.appendChild(p.content);
    sec.appendChild(p.spine);
    sec.appendChild(p.body);
    name(p, p.title);

    if (p.ext) {
      p.bar = bar;
      p.ready = true;
      // 讀者剛點的連結已經確認過；從網址還原的要先查它是不是出自前一層的內文
      if (p.origin) fillExt(p, p.origin);
      else {
        p.content.classList.add('is-loading');
        checkExt(p, opts && opts.before);
      }
      return p;
    }

    var entry = load(path);
    if (entry.data) render(p, entry.data);
    else {
      p.content.classList.add('is-loading');
      p.content.appendChild(el('p', 'sp-wait', t.tLoading));
      entry.promise.then(
        function (data) { if (!p.dead) render(p, data); },
        function () { if (!p.dead) giveUp(p); }
      );
    }
    return p;
  }

  // ── 站外側頁 ────────────────────────────────
  // 內文裡連到 href 的那個站外連結（帶 data-sp-embed 或 data-sp-card）；沒有就回傳 null。
  function embedAnchor(scope, href) {
    var hit = null;
    Array.prototype.some.call(scope.querySelectorAll('.prose a[data-sp-embed], .prose a[data-sp-card]'), function (a) {
      var u;
      try { u = new URL(a.getAttribute('href'), location.href); } catch (e) { return false; }
      if (u.href !== href) return false;
      hit = a;
      return true;
    });
    return hit;
  }
  // 從網址還原的站外側頁：網址誰都能改，所以只開「前一層內文裡真的有」的那幾個連結，要嵌還是出卡也照那個連結的標記，
  // 別人沒辦法拿一條分享連結，讓這個站把任意網頁框進來。before 是前一層的 path（null＝原文）。
  function checkExt(p, before) {
    var found = function (a) {
      if (p.dead) return;
      // 手機上不開站外側頁（extLink 也是這樣）：桌機分享出來的連結在手機打開，就只看原文
      if (!a || html.clientWidth < MOBILE) { giveUp(p); return; }
      p.content.classList.remove('is-loading');
      name(p, a.textContent.trim());
      if (p.el.isConnected) lay();
      fillExt(p, a);
    };
    if (!before) { setTimeout(function () { found(embedAnchor(rootBody, p.path)); }, 0); return; }
    load(before).promise.then(
      function (data) { found(embedAnchor(data.article, p.path)); },
      function () { found(null); }
    );
  }
  function fillExt(p, a) {
    if (a.hasAttribute('data-sp-embed')) frameIn(p);
    else cardIn(p, a);
  }
  // ── 預覽卡 ──────────────────────────────────
  // 卡上的字和圖都不存在這個站：點的當下向後台（t.previewApi，一支只認本站連結清單的 Worker）要
  // 網站名、標題、簡介、封面圖網址。回來的東西一律當純文字放。要不到（沒設後台、逾時、對方擋）就是只有網域的那一版。
  var previews = {};   // 網址 → Promise<資料或 null>
  var PREVIEW_WAIT = 4000;   // 後台最多等這麼久（它自己抓對方最多 5 秒；等不到的這次先出只有網域的版本，它抓完會存著，下次就有）
  var IMG_WAIT = 1500;       // 資料回來後，封面圖最多再等這麼久；來不及就當沒有圖，卡片不會晚一步才被圖撐開
  function preview(href) {
    if (previews[href]) return previews[href];
    if (!t.previewApi) return (previews[href] = Promise.resolve(null));
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, PREVIEW_WAIT);
    var job = fetch(t.previewApi.replace(/\/$/, '') + '/preview?url=' + encodeURIComponent(href), { signal: ctl ? ctl.signal : undefined, credentials: 'omit' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (d) {
        clearTimeout(timer);
        if (!d || typeof d !== 'object') return null;
        var str = function (v) { return typeof v === 'string' ? v.trim() : ''; };
        var out = { site: str(d.site), title: str(d.title), desc: str(d.desc), image: /^https:\/\//.test(str(d.image)) ? str(d.image) : '' };
        return out.title || out.desc || out.site ? out : null;
      })
      .catch(function () { clearTimeout(timer); return null; });
    // 要不到的不記著，下次點再試
    job.then(function (d) { if (!d) delete previews[href]; });
    return (previews[href] = job);
  }
  // 封面圖由讀者的瀏覽器直接向對方要，不帶來源網址。載得到才回傳那個 <img>；載不到、太慢、太小都回傳 null。
  function coverOf(src) {
    return new Promise(function (done) {
      if (!src) { done(null); return; }
      var img = el('img');
      var timer = setTimeout(function () { done(null); }, IMG_WAIT);
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onload = function () { clearTimeout(timer); done(img.naturalWidth >= 200 && img.naturalHeight >= 120 ? img : null); };
      img.onerror = function () { clearTimeout(timer); done(null); };
      img.src = src;
    });
  }

  // 排法跟滑開的文章同一套——標題、標題下一行小字（文章是日期，這裡是網站名與網域）、一段內文字級的簡介，
  // 最後一行「前往原網站」。資料回來前先放幾條灰線佔住位置；回來了整張一次換上，不會一塊一塊跳出來。
  function cardIn(p, a) {
    var host = '';
    try { host = new URL(p.path).hostname.replace(/^www\./, ''); } catch (e) {}
    var c = p.content;
    c.classList.add('sp-card');
    name(p, a.textContent.trim() || host);

    var draw = function (d, img) {
      if (p.dead) return;
      c.textContent = '';
      // 後台沒給這一頁的標題（對方擋了自動抓取，或回的是每一頁都一樣的通用標題）：
      // 標題用文章裡那個連結自己的字，下面照舊放網站名與網域
      var words = a.textContent.replace(/\s+/g, ' ').trim();
      var title = (d && d.title) || words || host;
      name(p, title);
      if (p.el.isConnected) lay();
      var head = el('header', 'sp-head');
      head.appendChild(el('h2', 'sp-title', title));
      var from = el('p', 'sp-date sp-card-from');
      if (d && d.site) from.appendChild(el('span', '', d.site));
      if (host && title !== host) from.appendChild(el('span', 'sp-card-host', host));
      if (!from.firstChild) from.appendChild(el('span', '', t.tExternal));
      head.appendChild(from);
      c.appendChild(head);
      if (img) {
        var fig = el('div', 'sp-card-img');
        // 直的圖（書的封面）不放滿整欄，免得一張圖就佔掉整個畫面
        if (img.naturalHeight > img.naturalWidth) fig.classList.add('is-tall');
        fig.appendChild(img);
        c.appendChild(fig);
      }
      if (d && d.desc) {
        var body = el('div', 'prose');
        body.appendChild(el('p', '', d.desc));
        c.appendChild(body);
      }
      var go = el('a', 'sp-card-go');
      go.href = p.path;
      go.target = '_blank';
      go.rel = 'noopener';
      go.appendChild(el('span', '', t.tVisit));
      go.appendChild(el('span', 'sp-card-arrow', '↗'));
      c.appendChild(go);
      c.classList.remove('is-waiting');
    };

    if (!t.previewApi) { draw(null, null); return; }
    // 佔位：一行標題、一行小字、兩行簡介；「前往原網站」一開始就在，等的時候也走得了
    c.textContent = '';
    c.classList.add('is-waiting');
    var ghost = el('div', 'sp-card-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ['t', 's', 'd', 'd'].forEach(function (k) { ghost.appendChild(el('i', 'sp-ghost-' + k)); });
    c.appendChild(ghost);
    var early = el('a', 'sp-card-go');
    early.href = p.path;
    early.target = '_blank';
    early.rel = 'noopener';
    early.appendChild(el('span', '', t.tVisit));
    early.appendChild(el('span', 'sp-card-arrow', '↗'));
    c.appendChild(early);
    preview(p.path).then(function (d) {
      if (p.dead) return;
      if (!d || !d.image) { draw(d, null); return; }
      coverOf(d.image).then(function (img) { draw(d, img); });
    });
  }
  function frameIn(p) {
    p.el.classList.add('sp-ext');
    p.out = el('a', 'sp-out', t.tNewTab + '　↗');
    p.out.href = p.path;
    p.out.target = '_blank';
    p.out.rel = 'noopener';
    p.bar.appendChild(p.out);
    p.content.textContent = '';
    p.content.className = 'sp-frame is-loading';
    p.content.appendChild(el('p', 'sp-wait', t.tLoading));
    var f = p.frame = el('iframe');
    f.setAttribute('sandbox', SANDBOX);
    f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    f.title = p.title;
    var wait = p.content.firstChild;
    // 載入完就顯示；對方有資源一直卡著的話也不多等，免得內容早就畫好了、側頁卻還是一片空白
    var show = function () {
      clearTimeout(timer);
      p.content.classList.remove('is-loading');
      if (wait.parentNode) wait.parentNode.removeChild(wait);
    };
    var timer = setTimeout(show, REVEAL);
    f.addEventListener('load', show);
    f.src = p.path;
    p.content.appendChild(f);
  }

  // 讀不到，或那一頁其實不是文章。
  function giveUp(p) {
    // 讀者剛點的：照一般連結的方式過去。
    if (p.origin && !p.ext) { location.replace(p.path + p.hash); return; }
    // 從網址還原的（舊的分享連結、文章搬家了）：丟掉這一層和它後面的，原文留著。
    var at = panes.indexOf(p);
    if (at === -1) return;
    var target = paths().slice(0, at);
    history.replaceState(history.state, '', urlFor(target));
    sync(target, false);
    releaseScroll();
  }

  function name(p, title) {
    p.title = title;
    labelSpine(p.spine, title);
    p.el.setAttribute('aria-label', title);
    if (p.frame) p.frame.title = title;
  }

  function render(p, data) {
    name(p, data.title);
    var c = p.content;
    c.textContent = '';
    if (data.lang) c.setAttribute('lang', data.lang);

    var head = el('header', 'sp-head');
    if (!data.inlineTitle) head.appendChild(el('h2', 'sp-title', data.title));
    if (data.date) {
      var time = el('time', 'sp-date', data.date);
      if (data.datetime) time.setAttribute('datetime', data.datetime);
      head.appendChild(time);
    }
    c.appendChild(head);

    var art = document.importNode(data.article, true);
    art.className = 'sp-article';
    // 文章裡的相對網址是相對於它自己那一頁的
    var base = new URL(p.path, location.origin);
    ['href', 'src'].forEach(function (attr) {
      Array.prototype.forEach.call(art.querySelectorAll('[' + attr + ']'), function (n) {
        var v = n.getAttribute(attr);
        if (!v || v.charAt(0) === '#' || v.charAt(0) === '/' || /^[a-z][a-z0-9+.-]*:/i.test(v)) return;
        try { n.setAttribute(attr, new URL(v, base).href); } catch (e) {}
      });
    });
    c.appendChild(art);

    // 滑開的文章不載入段落留言；要讀要寫，到那一篇自己的頁面。
    var note = el('p', 'sp-note');
    var link = el('a', '', t.tNote);
    link.href = p.path;
    note.appendChild(link);
    c.appendChild(note);

    if (data.katex && !document.querySelector('link[rel="stylesheet"][href="' + data.katex + '"]')) {
      var css = el('link');
      css.rel = 'stylesheet';
      css.href = data.katex;
      css.crossOrigin = 'anonymous';
      document.head.appendChild(css);
    }

    c.classList.remove('is-loading');
    p.ready = true;
    if (p.el.isConnected) {
      lay(); // 上一層的標題可能剛換成真的
      if (p.hash) scrollInPane(p, p.hash, false);
    }
  }

  function scrollInPane(p, hash, smooth) {
    var id = hash.replace(/^#/, '');
    try { id = decodeURIComponent(id); } catch (e) {}
    if (!id) return false;
    var target = null;
    Array.prototype.some.call(p.content.querySelectorAll('[id]'), function (n) {
      if (n.id === id) { target = n; return true; }
      return false;
    });
    if (!target) return false;
    var top = target.getBoundingClientRect().top - p.body.getBoundingClientRect().top + p.body.scrollTop - 64;
    if (p.body.scrollTo) p.body.scrollTo({ top: top, behavior: smooth && !REDUCED.matches ? 'smooth' : 'auto' });
    else p.body.scrollTop = top;
    return true;
  }

  // ── 排位：每一層放哪裡、原文要不要讓位 ────────
  function setX(node, x) { node.style.transform = 'translate3d(' + Math.round(x) + 'px,0,0)'; }
  function setInert(node, on) {
    if ('inert' in node) node.inert = on;
    else if (on) node.setAttribute('aria-hidden', 'true');
    else node.removeAttribute('aria-hidden');
  }

  function lay() {
    if (!stack) return;
    var n = panes.length;
    var V = html.clientWidth;
    var mobile = V < MOBILE;
    var W = V;
    var shift = 0;
    var covered = false;   // 原文是不是被蓋住（收成書脊，或手機上被整層蓋住）
    var xs = [];
    var folded = n;        // 前面 folded 層收成書脊；等於 n 表示都沒收
    var rootX = 0;
    var i;

    if (mobile) {
      covered = n > 0;
      folded = 0;
      for (i = 0; i < n; i++) xs[i] = 0;
    } else {
      var textLeft = absLeft(rootBody);
      var textW = rootBody.offsetWidth;
      var minLeft = WIDE.matches ? 250 : 24;
      // 原文貼到最左時，右邊還剩多少可以放滑開的層
      var room = V - minLeft - textW - GAP;
      // 層寬只跟視窗寬度有關、不跟層數有關，開第二層時第一層的字才不會重排。
      // 右邊放得下幾層內文完整的寬度，就平分給幾層（例如 1920 寬是兩層各 559，跟原文三欄並排）。
      var fit = Math.floor(room / W_TEXT);
      if (fit >= 1) W = Math.min(W_MAX, Math.floor(room / fit));
      else W = Math.round(room >= W_MIN ? room : Math.min(W_MAX, V - 2 * SPINE));
      var first = V - W;   // 只開一層時那一層的左緣
      // 原文讓位：只有一層並排時原文該在的位置。原文被蓋住時也停在這裡，收回一層時不用再動。
      if (room >= W_MIN) shift = Math.max(0, textLeft + textW + GAP - first);

      if (n && room >= W_MIN && n * W <= room) {
        // 原文＋每一層都放得下，全部並排
        folded = 0;
        var x1 = V - n * W;
        shift = Math.max(0, textLeft + textW + GAP - x1);
        // 夠寬的話連右邊的直排標題一起留著
        var frameRight = absLeft(frame) + frame.offsetWidth - parseFloat(getComputedStyle(frame).paddingRight);
        var whole = frameRight + 24 - x1;
        if (textLeft - whole >= minLeft) shift = Math.max(0, whole);
        for (i = 0; i < n; i++) xs[i] = V - (n - i) * W;
      } else if (n) {
        // 放不下：最後 k 層完整並排，原文和前面的層收成書脊，貼在它們左邊
        covered = true;
        var k = n;
        while (k > 1 && k * W + (n - k + 1) * SPINE > V) k--;
        folded = n - k;
        // 書脊放不下時先壓窄；壓到下限還放不下，最舊的幾條疊在最左邊（只看得到最上面那條）
        var sp = Math.max(SPINE_MIN, Math.min(SPINE, (V - k * W) / (folded + 1)));
        var left = V - k * W;
        for (i = 0; i < n; i++) xs[i] = i < folded ? Math.max(0, left - (folded - i) * sp) : left + (i - folded) * W;
        rootX = Math.max(0, left - (folded + 1) * sp);
      }
    }

    stack.style.setProperty('--sp-w', W + 'px');
    stack.style.setProperty('--sp-pad', Math.max(16, Math.min(32, (W - 520) / 2)) + 'px');
    shift = Math.round(shift);
    frame.style.transform = shift ? 'translate3d(' + (-shift) + 'px,0,0)' : '';
    html.classList.toggle('sp-on', n > 0);
    html.classList.toggle('sp-covered', covered);
    setInert(frame, covered);
    setX(rootSpine, rootX);
    var edge = n && !covered ? xs[0] + shift : Infinity;   // 第一層左緣，換算成原文沒位移時的座標
    Array.prototype.forEach.call(document.querySelectorAll('.post-head, .topbar .lang'), function (node) {
      setInert(node, absLeft(node) + node.offsetWidth > edge);
    });

    panes.forEach(function (p, idx) {
      var isFolded = !mobile && idx < folded && covered;
      var under = mobile && idx < n - 1;
      setX(p.el, xs[idx]);
      p.el.style.zIndex = String(idx + 2);
      p.el.classList.toggle('is-folded', isFolded);
      setInert(p.body, isFolded || under);
      p.spine.tabIndex = isFolded ? 0 : -1;
      var prev = idx ? panes[idx - 1].title : rootTitle;
      p.closeTo.textContent = prev;
      p.close.setAttribute('aria-label', t.tBack + ' ' + prev);
      // 後面還有層、自己又完整攤開著：標題可以按，按了回到這一層
      var behind = !mobile && !isFolded && idx < n - 1;
      p.el.classList.toggle('is-behind', behind);
      var ttl = p.content.querySelector('.sp-title, .en-title');
      if (ttl) {
        if (behind) { ttl.tabIndex = 0; ttl.setAttribute('role', 'button'); ttl.title = t.tBack + ' ' + p.title; }
        else { ttl.removeAttribute('tabindex'); ttl.removeAttribute('role'); ttl.removeAttribute('title'); }
      }
    });
  }

  function instantly(fn) {
    build();
    stack.classList.add('sp-noanim');
    html.classList.add('sp-noanim');
    fn();
    void stack.offsetWidth;
    stack.classList.remove('sp-noanim');
    html.classList.remove('sp-noanim');
  }

  // ── 把畫面上的層換成 target ───────────────────
  function sync(target, animate, opts) {
    build();
    var keep = 0;
    while (keep < panes.length && keep < target.length && panes[keep].path === target[keep]) keep++;

    var closed = panes.splice(keep);
    var V = html.clientWidth;
    var moving = animate && !REDUCED.matches;
    if (closed.length && moving) settling = Date.now() + DUR;
    closed.forEach(function (p) {
      p.dead = true;
      p.el.classList.add('is-leaving');
      setInert(p.el, true);
      if (moving) {
        setX(p.el, V);
        setTimeout(function () { if (p.el.parentNode) p.el.parentNode.removeChild(p.el); }, DUR + 80);
      } else if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
    });

    var opened = [];
    for (var i = keep; i < target.length; i++) {
      var last = i === target.length - 1;
      var p = makePane(target[i], last && opts ? opts : { before: i ? target[i - 1] : null });
      setX(p.el, V);          // 從畫面右邊外面進來
      stack.appendChild(p.el);
      if (p.ready && p.hash) scrollInPane(p, p.hash, false);
      panes.push(p);
      opened.push(p);
    }

    if (!animate) instantly(lay);
    else if (opened.length && moving) {
      // 新的一層先在畫面外排好、畫好，隔兩格再開始位移；第一次上色的負擔才不會算在過場裡，起步不掉格。
      void stack.offsetWidth;
      requestAnimationFrame(function () { requestAnimationFrame(lay); });
    } else lay();

    if (opened.length) opened[opened.length - 1].body.focus({ preventScroll: true });
    else if (closed.length) {
      var back = closed[0].origin;
      if (back && back.isConnected) back.focus({ preventScroll: true });
      else if (panes.length) panes[panes.length - 1].body.focus({ preventScroll: true });
    }
  }

  // ── 連結 ────────────────────────────────────
  // 回傳這個連結要開的文章路徑；不是內文裡連到本站文章的連結就回傳 null。
  function postLink(a) {
    if (!a || !a.closest('.prose')) return null;
    if (a.hasAttribute('download')) return null;
    if (a.target && a.target !== '_self') return null;
    var url;
    try { url = new URL(a.href, location.href); } catch (e) { return null; }
    if (url.origin !== location.origin || !POST_RE.test(url.pathname)) return null;
    return url;
  }
  // 內文裡連到站外的連結（要嵌的、要出預覽卡的都算）：回傳它的完整網址；其餘回傳 ''。
  // 手機上不開側頁，照 HTML 寫的開新分頁。
  function extLink(a) {
    if (!a || !(a.hasAttribute('data-sp-embed') || a.hasAttribute('data-sp-card')) || !a.closest('.prose')) return '';
    if (html.clientWidth < MOBILE) return '';
    var url;
    try { url = new URL(a.href, location.href); } catch (e) { return ''; }
    if (url.protocol !== 'https:' || url.origin === location.origin) return '';
    return url.href;
  }
  function paneOf(node) {
    var sec = node.closest('.sp-pane');
    if (!sec) return null;
    for (var i = 0; i < panes.length; i++) if (panes[i].el === sec) return panes[i];
    return null;
  }

  // 按前面那一篇的標題，回到那一層（後面開的層收掉）。鍵盤走到標題按 Enter／空白鍵也走這裡。
  function titleTarget(node) {
    if (!node || !node.closest || !panes.length) return null;
    var ttl = node.closest('.sp-pane.is-behind .sp-title, .sp-pane.is-behind .en-title');
    if (ttl) {
      var p = paneOf(ttl);
      return p ? paths().slice(0, panes.indexOf(p) + 1) : null;
    }
    // 原文的標題（夠寬、沒被蓋住的時候才點得到）
    if (rootTitleEl && rootTitleEl.contains(node) && !node.closest('.sp-pane') && !html.classList.contains('sp-covered')) return [];
    return null;
  }

  // 在前面那一篇的內文上點一下，也回到那一層。只認「按下去沒移動、放開」的單純點擊：
  // 拖曳選字、連點選字、點掉原本選著的字、點連結或按鈕、點留言區，都不算。
  var QUIET = 'a[href], button, input, textarea, select, label, summary, audio, video, iframe, ' +
    '[contenteditable=""], [contenteditable="true"], .mc-side, .mc-other';
  var SLOP = 4;          // 按下到放開，滑鼠移動超過這麼多 px 就當成拖曳
  var CLICK_WAIT = 350;  // 等這麼久才收層：這段時間內再按一次（連點兩下選字）就不收
  var press = null;      // 最近一次按下：位置、當時有沒有選著字
  var backTimer = 0;
  var settling = 0;      // 剛收過層、過場還沒跑完的截止時間：這段時間內文上的點擊不算

  function hasSelection() {
    var sel = window.getSelection && window.getSelection();
    return !!sel && String(sel) !== '';
  }
  function areaTarget(ev) {
    var node = ev.target;
    if (!node || !node.closest || !panes.length) return null;
    // 收層的過場中，離開的那一層不收滑鼠，點擊會落到它下面的層：不算
    if (Date.now() < settling) return null;
    if (node.closest(QUIET)) return null;
    var sec = node.closest('.sp-pane');
    if (sec) {
      var p = paneOf(sec);
      if (!p || !sec.classList.contains('is-behind') || !p.body.contains(node)) return null;
      // 按在這一層的捲軸上不算
      if (node === p.body && ev.clientX - p.body.getBoundingClientRect().left >= p.body.clientWidth) return null;
      return paths().slice(0, panes.indexOf(p) + 1);
    }
    // 原文：夠寬、沒被蓋住的時候才點得到
    if (node.closest('.sp-stack') || html.classList.contains('sp-covered')) return null;
    return node.closest('.post') ? [] : null;
  }
  function isPlainClick(ev) {
    if (!press || press.selected || ev.detail > 1) return false;
    if (Math.abs(ev.clientX - press.x) > SLOP || Math.abs(ev.clientY - press.y) > SLOP) return false;
    return !hasSelection();
  }
  function backLater(target) {
    clearTimeout(backTimer);
    var then = paths();
    backTimer = setTimeout(function () {
      // 等的這段時間層變了（鍵盤開了新的一層、按了上一頁…）就不收
      if (same(paths(), then)) go(target);
    }, CLICK_WAIT);
  }
  document.addEventListener('mousedown', function (ev) {
    clearTimeout(backTimer);
    press = ev.button === 0 ? { x: ev.clientX, y: ev.clientY, selected: hasSelection() } : null;
  }, true);

  document.addEventListener('click', function (ev) {
    if (ev.defaultPrevented || ev.button !== 0) return;
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    var a = ev.target.closest && ev.target.closest('a[href]');
    if (!a) {
      if (!panes.length) return;
      var back = titleTarget(ev.target);
      if (back) {
        if (!hasSelection() && ev.detail <= 1) go(back);
        return;
      }
      if (!isPlainClick(ev)) return;
      back = areaTarget(ev);
      if (back) backLater(back);
      return;
    }
    var from = paneOf(a);

    // 滑開的文章裡的頁內錨點（註腳之類）：在那一層裡面捲，不動原文
    if (from && a.closest('.sp-article')) {
      var raw = a.getAttribute('href');
      var u = null;
      try { u = new URL(a.href, location.href); } catch (e) {}
      if (raw.charAt(0) === '#' || (u && u.origin === location.origin && u.pathname === from.path && u.hash)) {
        ev.preventDefault();
        scrollInPane(from, raw.charAt(0) === '#' ? raw : u.hash, true);
        return;
      }
    }

    var depth = from ? panes.indexOf(from) + 1 : 0;   // 連結在第幾層（0＝原文）
    var cur = paths();
    var out = extLink(a);
    if (out) {
      if (depth >= MAX_LAYERS) return;
      ev.preventDefault();
      // 在這一層右邊開站外側頁（原本在它右邊的先收掉）；已經開著同一個就不動
      go(cur.slice(0, depth).concat(out), { origin: a, label: a.textContent.trim() });
      return;
    }

    var url = postLink(a);
    if (!url) return;
    var path = url.pathname;
    var at = cur.indexOf(path);
    var target;
    if (path === rootPath) {
      if (!from) return;            // 原文裡連到自己：照一般連結
      target = [];                  // 滑開的文章連回原文：全部收起來
    } else if (at === -1) {
      target = cur.slice(0, depth).concat(path);      // 在這一層右邊開一層（原本在它右邊的先收掉）
    } else if (at === depth - 1) {
      return;                       // 文章連到自己：照一般連結
    } else {
      target = cur.slice(0, at + 1);                  // 已經開著：回到那一層
    }
    if (target.length > MAX_LAYERS) return;
    ev.preventDefault();
    go(target, { origin: a, hash: url.hash, label: a.textContent.trim() });
  });

  // 滑鼠移到、手指碰到、或鍵盤走到連結時先把那一篇讀回來，點下去就不用等。
  var warmTimer = 0;
  var connected = {};
  function preconnect(href) {
    var origin = new URL(href).origin;
    if (connected[origin]) return;
    connected[origin] = true;
    var l = el('link');
    l.rel = 'preconnect';
    l.href = origin;
    document.head.appendChild(l);
  }
  function warm(ev) {
    var a = ev.target.closest && ev.target.closest('a[href]');
    var out = extLink(a);
    if (out) {
      // 要嵌的先連上對方；出預覽卡的先把資料要回來，點下去就不用等
      if (a.hasAttribute('data-sp-embed')) preconnect(out);
      else if (ev.type !== 'mouseover') preview(out);
      else { clearTimeout(warmTimer); warmTimer = setTimeout(function () { preview(out); }, 80); }
      return;
    }
    var url = postLink(a);
    if (!url || url.pathname === rootPath) return;
    clearTimeout(warmTimer);
    if (ev.type === 'mouseover') warmTimer = setTimeout(function () { load(url.pathname); }, 80);
    else load(url.pathname);
  }
  document.addEventListener('mouseover', warm);
  document.addEventListener('focusin', warm);
  document.addEventListener('touchstart', warm, { passive: true });

  document.addEventListener('keydown', function (ev) {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.getAttribute && ev.target.getAttribute('role') === 'button') {
      var back = titleTarget(ev.target);
      if (back) { ev.preventDefault(); go(back); }
      return;
    }
    // （焦點在站外側頁裡面時，按鍵是送給那個網頁的，這裡收不到 Esc；要收掉就按頂列的「←」或點原文）
    if (ev.key !== 'Escape' || !panes.length || ev.defaultPrevented) return;
    if (ev.target.closest && ev.target.closest('.mc-write')) return; // 留言輸入區自己會處理 Esc
    go(paths().slice(0, -1));
  });

  window.addEventListener('popstate', function () {
    clearTimeout(backing);
    backing = 0;
    var y = rootY;
    sync(pathsFromURL(), true);
    keepScroll(y, releaseScroll);
  });
  // 開著層離開這一頁時，把原文讀到哪裡記在這筆紀錄上，回來還原層的時候一起還原。
  window.addEventListener('pagehide', function () {
    if (!panes.length) return;
    try {
      var st = history.state || {};
      history.replaceState({ sp: true, prev: st.prev || null, y: window.pageYOffset }, '');
    } catch (e) {}
  });

  var resizeQueued = false;
  function relay() {
    if (resizeQueued || !panes.length) return;
    resizeQueued = true;
    requestAnimationFrame(function () {
      resizeQueued = false;
      instantly(lay);
    });
  }
  window.addEventListener('resize', relay);
  if (WIDE.addEventListener) WIDE.addEventListener('change', relay);

  html.classList.add('sp-ready');
  var initial = pathsFromURL();
  if (initial.length) {
    holdScroll();
    sync(initial, false);
    var y = history.state && history.state.y;
    if (typeof y === 'number') {
      keepScroll(y);
      window.addEventListener('load', function () { keepScroll(y); });
    }
  }
})();
