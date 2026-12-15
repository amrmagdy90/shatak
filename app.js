(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // reveal on scroll
  var items = document.querySelectorAll('.reveal');
  if (reduce || !('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
    items.forEach(function (el) { io.observe(el); });
  }

  // counters
  var nums = document.querySelectorAll('.num');
  function run(el) {
    var to = parseInt(el.getAttribute('data-to'), 10) || 0;
    if (reduce) { el.textContent = to.toLocaleString('en-US'); return; }
    var dur = 1500, t0 = null;
    function step(t) {
      if (t0 === null) t0 = t;
      var p = Math.min((t - t0) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * eased).toLocaleString('en-US');
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  if ('IntersectionObserver' in window) {
    var io2 = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { run(e.target); io2.unobserve(e.target); }
      });
    }, { threshold: 0.5 });
    nums.forEach(function (n) { io2.observe(n); });
  } else {
    nums.forEach(run);
  }
  // live units: the same shared list the app publishes to
  var API = 'https://shatak-api.need-egy.workers.dev';
  var grid = document.getElementById('unitsGrid');
  var empty = document.getElementById('unitsEmpty');
  function money(n, rent) {
    var s = (n || 0).toLocaleString('en-US');
    return s + (rent ? ' جنيه / شهر' : ' جنيه');
  }
  function card(l, i) {
    var a = document.createElement('article');
    a.className = 'unit reveal in';
    a.style.setProperty('--d', (i * 0.08) + 's');
    var img = (l.photos && l.photos[0]) || '';
    var abs = /^(https?:|data:)/.test(img);
    var box = document.createElement('div');
    box.className = 'unit-img' + (abs ? ' has-img' : ' ph-box');
    if (abs) {
      var im = document.createElement('img');
      im.src = img; im.alt = ''; im.loading = 'lazy';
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
    var list = (rows || []).filter(function (l) { return l && l.status === 'published'; }).slice(0, 6);
    grid.innerHTML = '';
    list.forEach(function (l, i) { grid.appendChild(card(l, i)); });
    if (empty) empty.hidden = list.length > 0;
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
