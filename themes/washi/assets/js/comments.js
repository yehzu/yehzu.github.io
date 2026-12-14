// 留言：讀已核准的留言、送出新留言。留言內容一律用 textContent 放進頁面。
(function () {
  'use strict';
  var root = document.getElementById('comments');
  if (!root || !window.fetch) return;

  var api = root.dataset.api.replace(/\/+$/, '') + '/comments';
  var slug = root.dataset.slug;
  var zh = root.dataset.lang !== 'en';
  var NAME_MAX = 40;
  var BODY_MAX = 2000;
  var NAME_KEY = 'comments.name';

  var list = root.querySelector('.comments-list');
  var quiet = root.querySelector('.comments-quiet');
  var form = root.querySelector('.comments-form');
  var done = root.querySelector('.comments-done');
  var note = root.querySelector('.comments-note');
  var button = form.querySelector('button');
  var emptyText = quiet.textContent;

  root.hidden = false;

  try { form.elements.name.value = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}

  // ── 日期：中文頁照站上的寫法（二〇二六年十二月十四日），英文頁 14 December 2026
  var DIGITS = '〇一二三四五六七八九';
  function zhNum(n) {
    var t = Math.floor(n / 10);
    var o = n % 10;
    return (t > 1 ? DIGITS[t] : '') + (t > 0 ? '十' : '') + (o > 0 ? DIGITS[o] : '');
  }
  function formatDate(d) {
    if (!zh) {
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    }
    var y = String(d.getFullYear()).split('').map(function (c) { return DIGITS[+c]; }).join('');
    return y + '年' + zhNum(d.getMonth() + 1) + '月' + zhNum(d.getDate()) + '日';
  }

  // 一則留言或一則站主回覆：名字、（作者標記）、日期、內文
  function entry(c, isReply) {
    var li = document.createElement('li');
    li.className = isReply ? 'comment-reply' : 'comment';

    var meta = document.createElement('p');
    meta.className = 'comment-meta';
    var name = document.createElement('span');
    name.className = 'comment-name';
    name.textContent = c.name;
    meta.appendChild(name);
    if (isReply) {
      var badge = document.createElement('span');
      badge.className = 'comment-badge';
      badge.textContent = root.dataset.tAuthor;
      meta.appendChild(badge);
    }
    var d = new Date(c.created_at);
    if (!isNaN(d)) {
      var time = document.createElement('time');
      time.className = 'comment-date';
      time.dateTime = c.created_at;
      time.textContent = formatDate(d);
      meta.appendChild(time);
    }

    var body = document.createElement('p');
    body.className = 'comment-body';
    body.textContent = c.body;

    li.appendChild(meta);
    li.appendChild(body);
    return li;
  }

  function render(comments) {
    list.textContent = '';
    comments.forEach(function (c) {
      var li = entry(c, false);
      if (c.replies && c.replies.length) {
        var replies = document.createElement('ol');
        replies.className = 'comment-replies';
        c.replies.forEach(function (r) { replies.appendChild(entry(r, true)); });
        li.appendChild(replies);
      }
      list.appendChild(li);
    });
    list.hidden = comments.length === 0;
    quiet.textContent = emptyText;
    quiet.hidden = comments.length > 0;
  }

  fetch(api + '?slug=' + encodeURIComponent(slug))
    .then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    })
    .then(function (data) { render(data.comments || []); })
    .catch(function () {
      quiet.textContent = root.dataset.tLoadFailed;
      quiet.hidden = false;
    });

  function count(s) { return Array.from(s).length; }
  function say(text) { note.textContent = text || ''; }

  form.addEventListener('input', function () { say(''); });

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var name = form.elements.name.value.trim();
    var body = form.elements.body.value.trim();
    if (!name || !body) return say(root.dataset.tRequired);
    if (count(name) > NAME_MAX) return say(root.dataset.tNameLong);
    if (count(body) > BODY_MAX) return say(root.dataset.tBodyLong);

    button.disabled = true;
    say('');
    fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: slug, name: name, body: body, website: form.elements.website.value }),
    })
      .then(function (res) {
        if (res.ok) {
          try { localStorage.setItem(NAME_KEY, name); } catch (e) {}
          form.hidden = true;
          done.hidden = false;
          done.focus({ preventScroll: true });
          return;
        }
        return res.json().catch(function () { return {}; }).then(function (data) {
          button.disabled = false;
          if (res.status === 429) return say(root.dataset.tRate);
          if (data.error === 'body_too_long') return say(root.dataset.tBodyLong);
          if (data.error === 'name_too_long') return say(root.dataset.tNameLong);
          if (data.error === 'name_required' || data.error === 'body_required') return say(root.dataset.tRequired);
          say(root.dataset.tOffline);
        });
      })
      .catch(function () {
        button.disabled = false;
        say(root.dataset.tOffline);
      });
  });
})();
