(function () {
  var doc = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var sp = document.getElementById('sp');
  var TITLE = document.title;

  // reveal on scroll
  var items = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
  if (reduce || !('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  }

  // scroll motion: a progress line under the header and photos that drift as
  // the page moves. Only transform is written, and only for what is on screen.
  var moving = [];
  function collect() {
    moving = Array.prototype.slice.call(document.querySelectorAll('.unit-img img, .hero-art img'));
  }
  var ticking = false;
  var header = document.querySelector('.top');
  function frame() {
    ticking = false;
    var y = window.pageYOffset || doc.scrollTop || 0;
    var max = (doc.scrollHeight - window.innerHeight) || 1;
    if (sp) sp.style.transform = 'scaleX(' + Math.min(y / max, 1).toFixed(4) + ')';
    if (header) header.classList.toggle('solid', y > 40);
    if (reduce) return;
    var vh = window.innerHeight;
    for (var i = 0; i < moving.length; i++) {
      var el = moving[i];
      var r = el.getBoundingClientRect();
      if (r.bottom < -160 || r.top > vh + 160) continue;
      var mid = (r.top + r.height / 2) - vh / 2;
      var t = Math.max(-1, Math.min(1, mid / vh));
      el.style.setProperty('--py', (t * -14).toFixed(1) + 'px');
    }
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  frame();

  // live units: the same shared list the app publishes to
  var API = 'https://shatak-api.need-egy.workers.dev';
  var grid = document.getElementById('unitsGrid');
  var empty = document.getElementById('unitsEmpty');
  var rows = [];
  var wa = { number: '201282642152', name: 'الإدارة' };

  function money(n, rent) {
    var s = (n || 0).toLocaleString('en-US');
    return s + (rent ? ' جنيه / شهر' : ' جنيه');
  }
  // the app keeps its photos next to itself (app/photos/…), so a relative path
  // from the API has to be resolved from the site root, not from the page.
  function photoUrl(p) {
    if (!p) return '';
    if (/^(https?:|data:|blob:)/i.test(p)) return p;
    return 'app/' + String(p).replace(/^\.?\//, '');
  }
  function unitById(id) {
    for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
    return null;
  }

  // ---------- the unit card
  function card(l, i) {
    var a = document.createElement('article');
    a.className = 'unit reveal in';
    a.style.setProperty('--d', (i * 0.08) + 's');
    a.setAttribute('role', 'button');
    a.setAttribute('tabindex', '0');
    a.setAttribute('aria-label', 'تفاصيل ' + (l.title || 'الوحدة'));
    a.dataset.unit = l.id;
    var img = photoUrl((l.photos && l.photos[0]) || '');
    var box = document.createElement('div');
    box.className = 'unit-img' + (img ? ' has-img' : ' ph-box');
    if (img) {
      var im = document.createElement('img');
      im.src = img; im.alt = l.title || ''; im.loading = 'lazy'; im.decoding = 'async';
      im.onerror = function () { box.className = 'unit-img ph-box'; box.textContent = '[صورة الوحدة]'; };
      box.appendChild(im);
    } else {
      box.textContent = '[صورة الوحدة]';
    }
    var body = document.createElement('div');
    body.className = 'unit-b';
    var h3 = document.createElement('h3');
    h3.textContent = l.title || '';
    var ul = document.createElement('ul');
    [(l.size ? l.size + ' م²' : ''), (l.rooms ? l.rooms + ' غرف' : ''), (l.baths ? l.baths + ' حمام' : ''), (l.floor ? 'الدور ' + l.floor : '')]
      .filter(Boolean).forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
    var price = document.createElement('p');
    price.className = 'price';
    price.textContent = money(l.price, l.deal === 'rent');
    var tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = (l.deal === 'rent' ? 'للإيجار' : 'للبيع') + (l.area ? ' — ' + l.area : '');
    var more = document.createElement('span');
    more.className = 'unit-more';
    more.textContent = 'شوف التفاصيل ‹';
    body.appendChild(h3); body.appendChild(ul); body.appendChild(price); body.appendChild(tag); body.appendChild(more);
    a.appendChild(box); a.appendChild(body);
    a.addEventListener('click', function () { open(l.id); });
    a.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(l.id); }
    });
    return a;
  }

  // ---------- the unit page
  var view, sheet, stage, bigImg, counter, thumbs, backBtn, waBtn, back2, lastFocus = null, idx = 0, current = null;

  function buildView() {
    view = document.createElement('div');
    view.className = 'uv';
    view.id = 'unitView';
    view.hidden = true;
    view.innerHTML =
      '<div class="uv-sheet" role="dialog" aria-modal="true" aria-labelledby="uvTitle">' +
        '<div class="uv-gallery">' +
          '<div class="uv-stage">' +
            '<img class="uv-big" alt="">' +
            '<button class="uv-nav uv-prev" type="button" aria-label="الصورة السابقة">›</button>' +
            '<button class="uv-nav uv-next" type="button" aria-label="الصورة التالية">‹</button>' +
            '<span class="uv-count" dir="ltr"></span>' +
          '</div>' +
          '<div class="uv-thumbs"></div>' +
        '</div>' +
        '<div class="uv-info">' +
          '<div class="uv-top">' +
            '<button class="uv-back" type="button" aria-label="رجوع للوحدات">→ رجوع</button>' +
            '<span class="uv-badge"></span>' +
          '</div>' +
          '<h2 class="uv-title" id="uvTitle"></h2>' +
          '<p class="uv-price"></p>' +
          '<p class="uv-loc"></p>' +
          '<ul class="uv-specs"></ul>' +
          '<p class="uv-desc"></p>' +
          '<ul class="uv-feats"></ul>' +
          '<div class="uv-cta">' +
            '<a class="btn btn-wa uv-wa" href="#" target="_blank" rel="noopener">كلّم الإدارة ع الواتساب</a>' +
            '<button class="btn btn-ghost dark uv-back2" type="button">رجوع للوحدات</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(view);
    sheet = view.querySelector('.uv-sheet');
    stage = view.querySelector('.uv-stage');
    bigImg = view.querySelector('.uv-big');
    counter = view.querySelector('.uv-count');
    thumbs = view.querySelector('.uv-thumbs');
    backBtn = view.querySelector('.uv-back');
    back2 = view.querySelector('.uv-back2');
    waBtn = view.querySelector('.uv-wa');
    view.querySelector('.uv-prev').addEventListener('click', function () { show(idx - 1); });
    view.querySelector('.uv-next').addEventListener('click', function () { show(idx + 1); });
    backBtn.addEventListener('click', close);
    back2.addEventListener('click', close);
    view.addEventListener('click', function (e) { if (e.target === view) close(); });
    document.addEventListener('keydown', function (e) {
      if (view.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') show(idx + 1);
      else if (e.key === 'ArrowRight') show(idx - 1);
    });
    window.addEventListener('popstate', function () {
      var id = new URLSearchParams(location.search).get('unit');
      if (id) { var u = unitById(id); if (u) { paint(u); return; } }
      hideView();
    });
  }

  function show(n) {
    if (!current) return;
    var pics = (current.photos || []).map(photoUrl).filter(Boolean);
    if (!pics.length) return;
    idx = (n + pics.length) % pics.length;
    bigImg.src = pics[idx];
    counter.textContent = (idx + 1) + ' / ' + pics.length;
    Array.prototype.forEach.call(thumbs.children, function (t, i) {
      t.classList.toggle('on', i === idx);
    });
  }

  function paint(l) {
    current = l;
    var rent = l.deal === 'rent';
    var pics = (l.photos || []).map(photoUrl).filter(Boolean);
    if (!pics.length) pics = [''];
    idx = 0;
    bigImg.src = pics[0];
    bigImg.alt = l.title || '';
    counter.textContent = pics.length > 1 ? '1 / ' + pics.length : '';
    thumbs.innerHTML = '';
    if (pics.length > 1) {
      pics.forEach(function (p, i) {
        var t = document.createElement('button');
        t.type = 'button';
        t.className = 'uv-thumb' + (i === 0 ? ' on' : '');
        t.setAttribute('aria-label', 'صورة ' + (i + 1));
        var ti = document.createElement('img');
        ti.src = p; ti.alt = ''; ti.loading = 'lazy';
        t.appendChild(ti);
        t.addEventListener('click', function () { show(i); });
        thumbs.appendChild(t);
      });
    }
    view.querySelector('.uv-badge').textContent = rent ? 'للإيجار' : 'للبيع';
    view.querySelector('.uv-title').textContent = l.title || '';
    view.querySelector('.uv-price').textContent = money(l.price, rent);
    var loc = [l.area, l.city || l.gov].filter(Boolean).join(' — ');
    view.querySelector('.uv-loc').textContent = loc ? 'المكان: ' + loc : '';
    var specs = view.querySelector('.uv-specs');
    specs.innerHTML = '';
    [
      l.size ? l.size + ' م²' : '',
      l.rooms ? l.rooms + ' غرف' : '',
      l.baths ? l.baths + ' حمام' : '',
      l.floor ? 'الدور ' + l.floor : '',
      l.finish || '',
      l.elevator ? 'بأسانسير' : '',
      l.garage ? 'جراج' : '',
      l.ready ? 'جاهزة للتسليم' : ''
    ].filter(Boolean).forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      specs.appendChild(li);
    });
    view.querySelector('.uv-desc').textContent = l.desc || '';
    var feats = view.querySelector('.uv-feats');
    feats.innerHTML = '';
    (l.features || []).forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      feats.appendChild(li);
    });
    var msg = 'السلام عليكم، عايز أستفسر عن: ' + (l.title || '') + ' — السعر ' + money(l.price, rent) + (loc ? ' (' + loc + ')' : '');
    waBtn.href = 'https://wa.me/' + String(wa.number).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg);

    if (view.hidden) {
      lastFocus = document.activeElement;
      view.hidden = false;
      document.body.classList.add('uv-open');
      document.title = (l.title || 'وحدة') + ' | شقتك';
    }
    sheet.scrollTop = 0;
    view.scrollTop = 0;
    backBtn.focus({ preventScroll: true });
  }

  function open(id) {
    var l = unitById(id);
    if (!l) return;
    paint(l);
    var url = location.pathname + '?unit=' + encodeURIComponent(id);
    if (location.search.indexOf('unit=' + id) === -1) history.pushState({ unit: id }, '', url);
    if (typeof gtag !== 'function') { /* no analytics on this site */ }
  }

  function hideView() {
    if (!view || view.hidden) return;
    view.hidden = true;
    document.body.classList.remove('uv-open');
    document.title = TITLE;
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  function close() {
    if (!view || view.hidden) return;
    if (new URLSearchParams(location.search).get('unit')) {
      history.pushState({}, '', location.pathname);
    }
    hideView();
    var u = document.getElementById('units');
    if (u) window.scrollTo(0, u.offsetTop - 60);
  }

  function render(list) {
    rows = list || [];
    if (!grid) return;
    var shown = rows.filter(function (l) { return l && l.status === 'published'; }).slice(0, 9);
    grid.innerHTML = '';
    shown.forEach(function (l, i) { grid.appendChild(card(l, i)); });
    if (empty) empty.hidden = shown.length > 0;
    collect();
    frame();
    var want = new URLSearchParams(location.search).get('unit');
    if (want) {
      var u = unitById(want);
      if (u) paint(u);
    }
  }

  function load() {
    if (!grid || !window.fetch) return;
    fetch(API + '/listings', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { render(j && j.listings); })
      .catch(function () { if (empty) empty.hidden = false; });
  }

  buildView();
  load();
})();
