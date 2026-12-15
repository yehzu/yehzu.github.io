// 段落留言：留言掛在各段落旁邊，平常收著，只留段首一個小點。
// 寬螢幕（左頁邊放得下）浮在段落左邊；窄螢幕與手機在段落正下方展開。
// 所有介面都在這裡建出來，留言內容一律用 textContent 放進頁面。
(function () {
  'use strict';
  var cfg = document.getElementById('mc-config');
  var prose = document.querySelector('.post-body .prose');
  if (!cfg || !prose || !window.fetch || !window.matchMedia) return;

  var t = cfg.dataset;
  var api = t.api.replace(/\/+$/, '') + '/comments';
  var slug = t.slug;
  var NAME_MAX = 40;
  var BODY_MAX = 2000;
  var NAME_KEY = 'comments.name';
  var GAP = 26;          // 相鄰兩段的留言在頁邊至少隔這麼遠
  var LEAVE_MS = 160;    // 滑鼠離開所有段落後多久收起；滑到另一段時不等，前一段立刻收
  // 左頁邊要放得下 204px 的留言欄＋40px 間距；跟 washi.css 的斷點是同一個數字。
  var WIDE = window.matchMedia('(min-width: 1380px)');
  var HOVER = window.matchMedia('(hover: hover)');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // ── 段落識別 ────────────────────────────────
  // 算的是 .prose 的直接子層 <p>（標題、清單、引言、程式碼、表格、圖片都不算；只有圖片沒有文字的 <p> 也不算）。
  // 識別＝該段純文字做 NFKC 正規化、去掉所有空白後的 64 位元雜湊（16 個十六進位字）。
  // 同一篇裡文字完全相同的段落，第二個起加上 .2、.3。同一段文字每次都得到同一個識別。
  function paraText(p) {
    var s = p.textContent || '';
    if (s.normalize) s = s.normalize('NFKC');
    return s.replace(/[\s​-‍﻿]+/g, '');
  }
  function hex8(n) { return ('0000000' + (n >>> 0).toString(16)).slice(-8); }
  function paraHash(s) {
    var h1 = 0xdeadbeef;
    var h2 = 0x41c6ce57;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return hex8(h2) + hex8(h1);
  }

  var rows = [];
  var byId = {};
  var seen = {};
  var allOpen = false;
  var other = null; // 對不上段落的留言：{ el, label, list, open }

  Array.prototype.slice.call(prose.children).forEach(function (p) {
    if (p.tagName !== 'P') return;
    var text = paraText(p);
    if (!text) return;
    var id = paraHash(text);
    seen[id] = (seen[id] || 0) + 1;
    if (seen[id] > 1) id += '.' + seen[id];

    var wrap = el('div', 'mc-row');
    wrap.setAttribute('data-para', id);
    p.parentNode.insertBefore(wrap, p);
    wrap.appendChild(p);
    var row = {
      id: id, idx: rows.length, el: wrap, p: p, comments: [],
      dot: null, side: null, list: null, entry: null, form: null,
      hover: false, pinned: false, focus: false, writing: false, done: false, doneEl: null,
    };
    rows.push(row);
    byId[id] = row;
    bind(row);
  });
  if (!rows.length) return;

  // ── 開合 ────────────────────────────────────
  function update(row) {
    var hot = row.hover || row.pinned || row.focus || row.writing || row.done;
    var open = hot || (allOpen && row.comments.length > 0);
    if (open) side(row);
    row.el.classList.toggle('is-open', open);
    row.el.classList.toggle('is-hot', hot);
    row.el.classList.toggle('is-writing', row.writing);
    // 只有一個「留言」入口的段落：入口貼在該段第一行旁邊，不跟著頁邊排位往下讓
    row.el.classList.toggle('is-lone', open && !row.comments.length && !row.writing && !row.done);
    if (row.dot) row.dot.setAttribute('aria-expanded', open ? 'true' : 'false');
    scheduleLay();
  }

  // 輸入框是空的、游標也不在裡面，才把它收回成「留言」入口；寫到一半的不動。
  function settle(row) {
    if (!row.writing || !row.form) return;
    if (row.form.contains(document.activeElement)) return;
    if (row.form.elements.body.value.trim() !== '') return;
    closeForm(row);
  }

  // 寬螢幕上同一時間只有一段是開著的：某一段成為 active（滑到、focus、點小點），
  // 其他段同步收起，不等延遲。只有寫到一半的輸入區（有游標或有字）會留著。
  var active = null;
  var leaveTimer = 0;
  function activate(row) {
    clearTimeout(leaveTimer);
    active = row;
    rows.forEach(function (other) {
      if (other === row) return;
      if (!(other.hover || other.pinned || other.focus || other.done)) return;
      other.hover = other.pinned = other.focus = false;
      clearDone(other);
      settle(other);
      update(other);
    });
  }

  // 送出後那句「收到了」收掉時，把「留言」入口還回來。
  function clearDone(row) {
    row.done = false;
    if (!row.doneEl) return;
    row.doneEl.parentNode.removeChild(row.doneEl);
    row.doneEl = null;
    row.entry.hidden = false;
  }

  function bind(row) {
    // 段落和它的頁邊區（.mc-side 是 .mc-row 的子元素，中間的空隙也算在它的範圍裡）是同一個 hover 範圍。
    row.el.addEventListener('mouseenter', function () {
      if (!WIDE.matches || !HOVER.matches) return;
      activate(row);
      row.hover = true;
      update(row);
    });
    row.el.addEventListener('mouseleave', function () {
      if (!row.hover) return;
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(function () {
        if (active === row) active = null;
        row.hover = false;
        settle(row);
        update(row);
      }, LEAVE_MS);
    });
    row.el.addEventListener('focusin', function () {
      if (!WIDE.matches) return;
      activate(row);
      row.focus = true;
      update(row);
    });
    row.el.addEventListener('focusout', function () {
      setTimeout(function () {
        if (row.el.contains(document.activeElement)) return;
        row.focus = false;
        if (!row.hover) settle(row);
        update(row);
      }, 0);
    });
    // 窄螢幕沒有頁邊可以滑：點一下段落，在段落下方開合。
    row.p.addEventListener('click', function (ev) {
      if (WIDE.matches) return;
      // 旁邊並排開著別篇文章時，點原文是「回到原文」（stacked-panes.js），不開合留言
      if (document.documentElement.classList.contains('sp-on')) return;
      if (ev.target.closest && ev.target.closest('a, button')) return;
      var sel = window.getSelection && window.getSelection();
      if (sel && String(sel) !== '') return;
      togglePin(row);
    });
  }

  function togglePin(row) {
    var open = row.el.classList.contains('is-open');
    row.pinned = !open || !row.pinned && WIDE.matches;
    if (row.pinned && WIDE.matches) activate(row);
    if (!row.pinned) {
      clearDone(row);
      settle(row);
    }
    update(row);
  }

  // ── 一段的留言欄 ────────────────────────────
  function side(row) {
    if (row.side) return row.side;
    var s = el('aside', 'mc-side');
    row.list = el('div', 'mc-list');
    s.appendChild(row.list);
    fill(row.list, row.comments);
    row.entry = el('button', 'mc-entry', t.tComment);
    row.entry.type = 'button';
    row.entry.addEventListener('click', function () { openForm(row); });
    s.appendChild(row.entry);
    row.el.appendChild(s);
    row.side = s;
    return s;
  }

  function isLatin(s) { return !/[⺀-鿿豈-﫿＀-￯]/.test(s); }

  // 讀者留言是淡墨小字，站主回覆朱紅、接在同一則下面。
  function fill(list, comments) {
    list.textContent = '';
    comments.forEach(function (c) {
      var p = el('p', 'mc-n' + (isLatin(c.body) ? ' en' : ''), c.body);
      p.appendChild(el('span', 'who', c.name));
      list.appendChild(p);
      (c.replies || []).forEach(function (r) {
        var rp = el('p', 'mc-n reply' + (isLatin(r.body) ? ' en' : ''));
        rp.appendChild(el('span', 'mc-badge', t.tAuthor));
        rp.appendChild(document.createTextNode(r.body));
        list.appendChild(rp);
      });
    });
    list.hidden = comments.length === 0;
  }

  // ── 寫留言 ──────────────────────────────────
  function openForm(row) {
    if (!row.form) buildForm(row);
    row.entry.hidden = true;
    row.form.hidden = false;
    row.writing = true;
    update(row);
    row.form.elements.body.focus({ preventScroll: true });
  }

  function closeForm(row) {
    row.form.hidden = true;
    row.entry.hidden = false;
    row.writing = false;
  }

  function count(s) { return Array.from(s).length; }

  function buildForm(row) {
    var n = row.idx;
    var form = el('form', 'mc-write');
    form.noValidate = true;

    var lab = el('label', 'lab', t.tComment);
    lab.htmlFor = 'mc-body-' + n;
    var body = el('textarea');
    body.id = 'mc-body-' + n;
    body.name = 'body';
    body.rows = 2;
    body.required = true;

    var nameRow = el('label', 'name');
    nameRow.appendChild(el('span', '', t.tName));
    var name = el('input');
    name.name = 'name';
    name.type = 'text';
    name.maxLength = NAME_MAX;
    name.autocomplete = 'nickname';
    name.required = true;
    try { name.value = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
    nameRow.appendChild(name);

    // 蜜罐：人看不到也碰不到，機器人填了後台就不存。
    var hp = el('span', 'mc-hp');
    hp.setAttribute('aria-hidden', 'true');
    var website = el('input');
    website.name = 'website';
    website.type = 'text';
    website.tabIndex = -1;
    website.autocomplete = 'off';
    hp.appendChild(website);

    var act = el('p', 'act');
    var send = el('button', 'send', t.tSend);
    send.type = 'submit';
    var hint = el('span', 'hint', t.tHint);
    hint.setAttribute('role', 'status');
    hint.setAttribute('aria-live', 'polite');
    act.appendChild(send);
    act.appendChild(hint);

    form.appendChild(lab);
    form.appendChild(body);
    form.appendChild(nameRow);
    form.appendChild(hp);
    form.appendChild(act);
    row.side.appendChild(form);
    row.form = form;

    function say(text) {
      hint.textContent = text || t.tHint;
      hint.classList.toggle('warn', !!text);
      scheduleLay();
    }

    body.addEventListener('input', function () {
      body.style.height = 'auto';
      body.style.height = body.scrollHeight + 'px';
      scheduleLay();
    });
    form.addEventListener('input', function () { if (hint.classList.contains('warn')) say(''); });
    form.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      closeForm(row);
      update(row);
      row.entry.focus({ preventScroll: true });
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var nameVal = name.value.trim();
      var bodyVal = body.value.trim();
      if (!nameVal || !bodyVal) return say(t.tRequired);
      if (count(nameVal) > NAME_MAX) return say(t.tNameLong);
      if (count(bodyVal) > BODY_MAX) return say(t.tBodyLong);

      send.disabled = true;
      say('');
      fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: slug, name: nameVal, body: bodyVal, website: website.value,
          para_id: row.id, para_idx: row.idx,
        }),
      })
        .then(function (res) {
          if (res.ok) {
            try { localStorage.setItem(NAME_KEY, nameVal); } catch (e) {}
            var done = el('p', 'mc-done', t.tReceived);
            done.tabIndex = -1;
            done.setAttribute('role', 'status');
            form.parentNode.replaceChild(done, form);
            row.form = null;
            row.writing = false;
            row.doneEl = done;
            row.done = true; // 收到的那句話留在原地，滑到別段才收
            update(row);
            done.focus({ preventScroll: true });
            return;
          }
          return res.json().catch(function () { return {}; }).then(function (data) {
            send.disabled = false;
            if (res.status === 429) return say(t.tRate);
            if (data.error === 'body_too_long') return say(t.tBodyLong);
            if (data.error === 'name_too_long') return say(t.tNameLong);
            if (data.error === 'name_required' || data.error === 'body_required') return say(t.tRequired);
            say(t.tOffline);
          });
        })
        .catch(function () {
          send.disabled = false;
          say(t.tOffline);
        });
    });
  }

  // ── 頁邊排位：相鄰段落的留言不重疊，後一則往下讓 ──
  var layQueued = false;
  function scheduleLay() {
    if (layQueued) return;
    layQueued = true;
    requestAnimationFrame(function () {
      layQueued = false;
      lay();
    });
  }
  function lay() {
    var wide = WIDE.matches;
    var last = -Infinity;
    rows.forEach(function (row) {
      var s = row.side;
      if (!s) return;
      s.style.top = '';
      if (!wide || !row.el.classList.contains('is-open') || row.el.classList.contains('is-lone')) return;
      var r = s.getBoundingClientRect();
      var y = r.top + window.pageYOffset;
      if (y < last + GAP) {
        var d = last + GAP - y;
        s.style.top = (parseFloat(getComputedStyle(s).top) + d) + 'px';
        y += d;
      }
      last = y + r.height;
    });
  }
  window.addEventListener('resize', scheduleLay);
  if (WIDE.addEventListener) WIDE.addEventListener('change', scheduleLay);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleLay);

  // ── 讀已顯示的留言，掛到各段 ─────────────────
  function pip() { return el('i', 'mc-pip'); }

  function render(comments) {
    var total = 0;
    var loose = [];
    comments.forEach(function (c) {
      total += 1 + (c.replies ? c.replies.length : 0);
      var row = c.para_id ? byId[c.para_id] : null;
      if (row) row.comments.push(c);
      else loose.push(c);
    });
    if (!total) return;

    rows.forEach(function (row) {
      if (!row.comments.length) return;
      var dot = el('button', 'mc-dot');
      dot.type = 'button';
      dot.setAttribute('aria-label', t.tParagraph);
      dot.title = t.tParagraph;
      dot.setAttribute('aria-expanded', 'false');
      dot.appendChild(pip());
      dot.addEventListener('click', function () { togglePin(row); });
      row.el.insertBefore(dot, row.p);
      row.el.classList.add('has-comments');
      row.dot = dot;
      if (row.side) fill(row.list, row.comments);
      update(row);
    });

    // 開關：標題下方，一個跟段首一樣的小點、「留言」兩個字、加總則數。點一下全部展開，再點收起。
    var head = document.querySelector('.post-head');
    if (head) {
      var toggle = el('button', 'mc-toggle');
      toggle.type = 'button';
      toggle.appendChild(pip());
      toggle.appendChild(el('span', 'mc-label', t.tToggle));
      toggle.appendChild(el('span', 'mc-count', String(total)));
      var label = function () {
        toggle.setAttribute('aria-label', allOpen ? t.tHide : t.tShow);
        toggle.title = allOpen ? t.tHide : t.tShow;
        toggle.setAttribute('aria-pressed', allOpen ? 'true' : 'false');
      };
      label();
      toggle.addEventListener('click', function () {
        allOpen = !allOpen;
        document.body.classList.toggle('mc-all', allOpen);
        label();
        if (!allOpen) rows.forEach(function (row) { row.pinned = false; });
        rows.forEach(update);
        if (other) showOther(allOpen);
      });
      head.appendChild(toggle);
    }

    // 對不上段落的留言（文章改過，或舊留言沒有段落識別）：收在文末一個很小的區塊。
    if (loose.length) {
      var box = el('section', 'mc-other');
      var btn = el('button', 'mc-other-label');
      btn.type = 'button';
      btn.appendChild(pip());
      btn.appendChild(document.createTextNode(t.tOther));
      var list = el('div', 'mc-list');
      fill(list, loose);
      list.hidden = true;
      box.appendChild(btn);
      box.appendChild(list);
      other = { el: box, btn: btn, list: list };
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', function () { showOther(list.hidden); });
      document.querySelector('.post-body').appendChild(box);
    }
  }

  function showOther(open) {
    other.list.hidden = !open;
    other.el.classList.toggle('is-open', open);
    other.btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  fetch(api + '?slug=' + encodeURIComponent(slug))
    .then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    })
    .then(function (data) { render(data.comments || []); })
    .catch(function () { /* 讀不到就維持乾淨的文章，仍然可以留言 */ });
})();
