(function () {
  var doc = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var sp = document.getElementById('sp');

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
  function frame() {
    ticking = false;
    var y = window.pageYOffset || doc.scrollTop || 0;
    var max = (doc.scrollHeight - window.innerHeight) || 1;
    if (sp) sp.style.transform = 'scaleX(' + Math.min(y / max, 1).toFixed(4) + ')';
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
  function card(l, i) {
    var a = document.createElement('article');
    a.className = 'unit reveal in';
    a.style.setProperty('--d', (i * 0.08) + 's');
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
    body.appendChild(h3); body.appendChild(ul); body.appendChild(price); body.appendChild(tag);
    a.appendChild(box); a.appendChild(body);
    return a;
  }
  function render(rows) {
    if (!grid) return;
    var list = (rows || []).filter(function (l) { return l && l.status === 'published'; }).slice(0, 9);
    grid.innerHTML = '';
    list.forEach(function (l, i) { grid.appendChild(card(l, i)); });
    if (empty) empty.hidden = list.length > 0;
    collect();
    frame();
  }
  function load() {
    if (!grid || !window.fetch) return;
    fetch(API + '/listings', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { render(j && j.listings); })
      .catch(function () { if (empty) empty.hidden = false; });
  }
  load();
})();
