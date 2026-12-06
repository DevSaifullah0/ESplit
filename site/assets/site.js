// Marks the current page in the header and, on long documents, builds the
// "On this page" list from the section headings and follows the reader.
(function () {
  var path = location.pathname.replace(/index\.html$/, '');
  document.querySelectorAll('nav a').forEach(function (a) {
    if (path.endsWith(new URL(a.href).pathname)) a.setAttribute('aria-current', 'page');
  });

  var prose = document.querySelector('.prose');
  var heads = prose ? Array.prototype.slice.call(prose.querySelectorAll('h2')) : [];
  if (heads.length < 4) return;

  var list = document.createElement('ol');
  var links = heads.map(function (h, i) {
    if (!h.id) h.id = 'section-' + (i + 1);
    var li = document.createElement('li');
    var a = document.createElement('a');
    a.href = '#' + h.id;
    a.textContent = h.textContent.replace(/^\d+\.\s*/, '');
    li.appendChild(a);
    list.appendChild(li);
    return a;
  });

  var details = document.createElement('details');
  var summary = document.createElement('summary');
  summary.textContent = 'On this page';
  details.appendChild(summary);
  details.appendChild(list);
  var aside = document.createElement('aside');
  aside.className = 'toc';
  aside.setAttribute('aria-label', 'On this page');
  aside.appendChild(details);
  var page = document.querySelector('.page');
  var meta = prose.querySelector('h1 + p');

  // Open beside the text on wide screens; folded under the title on phones.
  var wide = window.matchMedia('(min-width: 1041px)');
  var sync = function () {
    if (wide.matches) {
      page.appendChild(aside);
      page.classList.add('has-toc');
    } else {
      prose.insertBefore(aside, meta ? meta.nextSibling : prose.firstChild);
      page.classList.remove('has-toc');
    }
    details.open = wide.matches;
  };
  sync();
  wide.addEventListener('change', sync);
  list.addEventListener('click', function (e) {
    if (e.target.tagName === 'A' && !wide.matches) details.open = false;
  });

  if (!('IntersectionObserver' in window)) return;
  var current = null;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) current = heads.indexOf(e.target);
    });
    links.forEach(function (a, i) { a.classList.toggle('on', i === current); });
  }, { rootMargin: '-80px 0px -70% 0px' });
  heads.forEach(function (h) { io.observe(h); });
})();
