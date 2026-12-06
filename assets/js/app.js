/* LitStore 2.1 — логіка сайту. */

/* ── Каталог і фільтри ── */
const { renderCatalog } = (() => {
/** Catalog state lives in the URL; ephemeral author-search and drawer state stay local. */
const catalogInstances = new WeakMap();

function renderCatalog(ctx) {
  const { app, books, state, esc, money, icon, grid } = ctx;
  catalogInstances.get(app)?.();
  const controller = new AbortController();
  const listen = (target, event, handler, options = {}) => target.addEventListener(event, handler, { ...options, signal: controller.signal });
  const compare = (a, b) => String(a).localeCompare(String(b), 'uk');
  const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('uk-UA').replace(/[’ʼ`]/g, "'").trim();
  const genres = [...new Set(books.map(book => book.genre))].sort(compare);
  const authors = [...new Set(books.map(book => book.author))].sort(compare);
  const toPrice = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const prices = books.map(book => Number(book.price)).filter(Number.isFinite);
  const bounds = { min: prices.length ? toPrice(Math.min(...prices)) : 0, max: prices.length ? toPrice(Math.max(...prices)) : 1000 };
  // A one-price catalog still needs a nonzero native range track.
  if (bounds.max <= bounds.min) bounds.max = bounds.min + 1;
  const sorts = [
    ['default', 'За замовчуванням'], ['newest', 'Спочатку новинки'],
    ['asc', 'Ціна: від нижчої'], ['desc', 'Ціна: від вищої'],
    ['title', 'Назва: А–Я'], ['popular', 'За кількістю відгуків'],
  ];
  const sortKeys = new Set(sorts.map(([value]) => value));
  const clamp = (value, min = bounds.min, max = bounds.max) => Math.max(min, Math.min(max, value));
  const priceValue = (raw, fallback) => raw === null || raw === '' || !Number.isFinite(Number(raw)) ? fallback : clamp(toPrice(raw));
  const readURL = () => {
    const params = new URLSearchParams(window.location.search);
    const min = priceValue(params.get('min'), bounds.min);
    const max = priceValue(params.get('max'), bounds.max);
    return {
      q: (params.get('q') || '').trim(),
      genres: new Set(params.getAll('genre').map(value => value.trim()).filter(Boolean)),
      authors: new Set(params.getAll('author').map(value => value.trim()).filter(Boolean)),
      min: Math.min(min, max), max: Math.max(min, max),
      stock: ['1', 'true', 'on'].includes(params.get('stock')),
      sort: sortKeys.has(params.get('sort')) ? params.get('sort') : 'default',
    };
  };
  let filters = readURL();
  let expandedAuthors = false;
  let rangeTransaction = false;
  let lastResultSignature = null;
  let lastChipMarkup = null;
  let drawerOpen = false;
  let returnFocus = null;
  let oldBodyOverflow = '';
  let customDrag = null;
  const inerted = new Map();
  const mobile = window.matchMedia('(max-width: 900px)');
  const word = count => count % 10 === 1 && count % 100 !== 11 ? 'книга' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'книги' : 'книг';
  const facetOptions = (values, key) => values.map((value, index) => `<label class="catalog-option" data-facet-row="${key}" data-value="${esc(value)}">
    <input type="checkbox" name="${key}" value="${esc(value)}" id="catalog-${key}-${index}">
    <span class="catalog-option-name">${esc(value)}</span><span class="catalog-option-count" data-option-count aria-hidden="true">0</span>
  </label>`).join('');

  app.innerHTML = `<div class="wrap section catalog-page">
    <div class="catalog-intro">
      <nav class="catalog-breadcrumb" aria-label="Навігаційний шлях"><a href="index.html">Головна</a><span aria-hidden="true">${icon('chevron-right')}</span><span aria-current="page">Каталог</span></nav>
      <div class="catalog-intro-row"><div><span class="eyebrow">Ваша наступна історія</span><h1>Каталог книг<span class="catalog-heading-dot" aria-hidden="true">.</span></h1><p class="muted">Знайомі автори. Нові відкриття. Книги, до яких хочеться повертатися.</p></div><div class="catalog-total"><strong>${books.length}</strong><span>${word(books.length)} у каталозі<br>${genres.length} жанрів для відкриттів</span></div></div>
    </div>
    <div class="catalog-backdrop" data-catalog-action="close-filters" hidden></div>
    <div class="catalog-layout">
      <aside id="catalog-filters" class="catalog-filters" aria-labelledby="catalog-filters-title" tabindex="-1">
        <div class="catalog-filter-heading"><h2 id="catalog-filters-title">Фільтри <span data-filter-badge hidden></span></h2><button type="button" class="catalog-text-button catalog-desktop-reset" data-catalog-action="clear">Скинути</button><button type="button" class="icon-button catalog-drawer-close" data-catalog-action="close-filters" aria-label="Закрити фільтри">${icon('close')}</button></div>
        <div class="catalog-filter-scroll">
          <fieldset class="catalog-facet"><legend class="catalog-sr-only">Жанри</legend><h3 aria-hidden="true">Жанр <span data-selected-count="genre"></span></h3><div class="catalog-option-list">${facetOptions(genres, 'genre')}</div></fieldset>
          <fieldset class="catalog-facet"><legend class="catalog-sr-only">Автори</legend><h3 aria-hidden="true">Автор <span data-selected-count="author"></span></h3>
            <label class="catalog-author-search">${icon('search')}<span class="catalog-sr-only">Знайти автора у списку</span><input type="search" id="catalog-author-search" autocomplete="off" placeholder="Знайти автора" aria-controls="catalog-author-list"></label>
            <div id="catalog-author-list" class="catalog-option-list catalog-author-list">${facetOptions(authors, 'author')}</div>
            <p id="catalog-author-empty" class="catalog-author-empty" hidden>Такого автора немає у списку.</p>
            <button type="button" class="catalog-text-button catalog-show-authors" data-catalog-action="toggle-authors" aria-expanded="false" aria-controls="catalog-author-list">Показати всіх <span>(${authors.length})</span>${icon('chevron-down')}</button>
          </fieldset>
          <fieldset class="catalog-facet catalog-price-facet"><legend class="catalog-sr-only">Діапазон ціни у гривнях</legend><h3 aria-hidden="true">Ціна, грн</h3>
            <div class="catalog-price-fields"><label><span>Від</span><div><input type="number" id="catalog-price-min" min="${bounds.min}" max="${bounds.max}" step="0.01" inputmode="decimal" aria-label="Ціна від, грн"><span aria-hidden="true">₴</span></div></label><span class="catalog-price-dash" aria-hidden="true">—</span><label><span>До</span><div><input type="number" id="catalog-price-max" min="${bounds.min}" max="${bounds.max}" step="0.01" inputmode="decimal" aria-label="Ціна до, грн"><span aria-hidden="true">₴</span></div></label></div>
            <div class="catalog-price-range"><div class="catalog-range-track"><span></span></div><input type="range" id="catalog-range-min" min="${bounds.min}" max="${bounds.max}" step="0.01" aria-label="Мінімальна ціна"><input type="range" id="catalog-range-max" min="${bounds.min}" max="${bounds.max}" step="0.01" aria-label="Максимальна ціна"></div>
            <div class="catalog-price-bounds" aria-hidden="true"><span>${money(bounds.min)}</span><span>${money(bounds.max)}</span></div>
          </fieldset>
          <fieldset class="catalog-facet catalog-stock-facet"><legend class="catalog-sr-only">Наявність</legend><label class="catalog-option"><input type="checkbox" id="catalog-stock" name="stock"><span class="catalog-option-name">Лише в наявності</span><span class="catalog-option-count" data-stock-count aria-hidden="true"></span></label></fieldset>
        </div>
        <div class="catalog-drawer-footer"><button type="button" class="btn btn-outline" data-catalog-action="clear">Очистити</button><button type="button" class="btn" data-catalog-action="close-filters" id="catalog-apply-filters">Показати книги</button></div>
      </aside>
      <section class="catalog-results" aria-label="Книги в каталозі">
        <div class="catalog-toolbar"><div class="catalog-result-meta"><p id="catalog-result-count" role="status" aria-live="polite" aria-atomic="true"></p><span class="muted">із ${books.length} у каталозі</span></div><div class="catalog-toolbar-controls"><button type="button" class="btn btn-outline catalog-open-filters" data-catalog-action="open-filters" aria-controls="catalog-filters" aria-expanded="false">${icon('filter')}<span>Фільтри</span><span data-filter-badge hidden></span></button><label class="catalog-sort"><span class="catalog-sr-only">Сортувати книги</span><select id="catalog-sort">${sorts.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select>${icon('chevron-down')}</label></div></div>
        <div id="catalog-active-filters" class="catalog-active-filters" aria-label="Активні фільтри" hidden></div>
        <div id="catalog-results-grid"></div>
        <p class="catalog-results-end" id="catalog-results-end"></p>
      </section>
    </div>
  </div>`;

  const $ = selector => app.querySelector(selector);
  const panel = $('#catalog-filters');
  const backdrop = $('.catalog-backdrop');
  const openButton = $('.catalog-open-filters');
  const authorSearch = $('#catalog-author-search');
  const authorList = $('#catalog-author-list');
  const authorRows = [...app.querySelectorAll('[data-facet-row="author"]')];
  const genreRows = [...app.querySelectorAll('[data-facet-row="genre"]')];
  const minField = $('#catalog-price-min');
  const maxField = $('#catalog-price-max');
  const minRange = $('#catalog-range-min');
  const maxRange = $('#catalog-range-max');
  const range = $('.catalog-price-range');
  const chipContainer = $('#catalog-active-filters');
  const countFilters = () => filters.genres.size + filters.authors.size + Number(Boolean(filters.q)) + Number(filters.stock) + Number(filters.min !== bounds.min || filters.max !== bounds.max);

  function matches(book, omit = '') {
    return (!filters.q || normalize(`${book.title} ${book.author}`).includes(normalize(filters.q)))
      && (omit === 'genre' || !filters.genres.size || filters.genres.has(book.genre))
      && (omit === 'author' || !filters.authors.size || filters.authors.has(book.author))
      && Number(book.price) >= filters.min && Number(book.price) <= filters.max
      && (omit === 'stock' || !filters.stock || book.available);
  }

  function updateAuthorList() {
    const query = normalize(authorSearch.value);
    let matched = 0;
    authorRows.forEach((row, index) => {
      const match = normalize(row.dataset.value).includes(query);
      if (match) matched++;
      row.hidden = !match || (!query && !expandedAuthors && index >= 6 && !filters.authors.has(row.dataset.value));
    });
    authorList.classList.toggle('is-expanded', expandedAuthors || Boolean(query));
    $('#catalog-author-empty').hidden = matched > 0;
    const toggle = $('.catalog-show-authors');
    toggle.hidden = Boolean(query) || authors.length <= 6;
    toggle.setAttribute('aria-expanded', String(expandedAuthors));
    toggle.innerHTML = `${expandedAuthors ? 'Згорнути список' : 'Показати всіх'} <span>(${authors.length})</span>${icon('chevron-down')}`;
  }

  function updatePriceControls() {
    minField.value = filters.min;
    maxField.value = filters.max;
    minRange.value = filters.min;
    maxRange.value = filters.max;
    minRange.setAttribute('aria-valuemax', filters.max);
    maxRange.setAttribute('aria-valuemin', filters.min);
    minRange.setAttribute('aria-valuetext', money(filters.min));
    maxRange.setAttribute('aria-valuetext', money(filters.max));
    minRange.style.zIndex = filters.min === bounds.max ? '3' : '2';
    maxRange.style.zIndex = filters.min === bounds.max ? '2' : '3';
    range.style.setProperty('--price-start', `${(filters.min - bounds.min) / (bounds.max - bounds.min) * 100}%`);
    range.style.setProperty('--price-end', `${(filters.max - bounds.min) / (bounds.max - bounds.min) * 100}%`);
  }

  function updateChips() {
    const chips = [];
    if (filters.q) chips.push(['q', '', `Пошук: ${filters.q}`]);
    filters.genres.forEach(value => chips.push(['genre', value, value]));
    filters.authors.forEach(value => chips.push(['author', value, value]));
    if (filters.min !== bounds.min || filters.max !== bounds.max) chips.push(['price', '', `${money(filters.min)} — ${money(filters.max)}`]);
    if (filters.stock) chips.push(['stock', '', 'В наявності']);
    const markup = chips.map(([key, value, label]) => `<button type="button" class="catalog-filter-chip" data-remove-filter="${key}" data-value="${esc(value)}" aria-label="Прибрати фільтр: ${esc(label)}"><span>${esc(label)}</span>${icon('close')}</button>`).join('') + (chips.length ? '<button type="button" class="catalog-text-button catalog-clear-all" data-catalog-action="clear">Очистити все</button>' : '');
    chipContainer.hidden = !chips.length;
    if (markup === lastChipMarkup) return;
    const focused = document.activeElement;
    const oldButtons = [...chipContainer.querySelectorAll('button')];
    const focusedIndex = oldButtons.indexOf(focused);
    chipContainer.innerHTML = markup;
    lastChipMarkup = markup;
    if (focusedIndex !== -1) {
      const nextButtons = [...chipContainer.querySelectorAll('button')];
      const target = nextButtons[Math.min(focusedIndex, nextButtons.length - 1)] || (mobile.matches ? openButton : $('#catalog-sort'));
      target.focus({ preventScroll: true });
    }
  }

  function writeURL(mode) {
    if (!mode) return;
    const url = new URL(window.location.href);
    ['q', 'genre', 'author', 'min', 'max', 'stock', 'sort'].forEach(key => url.searchParams.delete(key));
    if (filters.q) url.searchParams.set('q', filters.q);
    [...filters.genres].sort(compare).forEach(value => url.searchParams.append('genre', value));
    [...filters.authors].sort(compare).forEach(value => url.searchParams.append('author', value));
    if (filters.min !== bounds.min) url.searchParams.set('min', String(filters.min));
    if (filters.max !== bounds.max) url.searchParams.set('max', String(filters.max));
    if (filters.stock) url.searchParams.set('stock', '1');
    if (filters.sort !== 'default') url.searchParams.set('sort', filters.sort);
    if (url.href !== window.location.href) window.history[mode === 'replace' ? 'replaceState' : 'pushState']({ litCatalog: true }, '', url);
  }

  function update(historyMode = '') {
    const results = books.filter(book => matches(book));
    results.sort((a, b) => {
      if (filters.sort === 'asc') return a.price - b.price || a.id - b.id;
      if (filters.sort === 'desc') return b.price - a.price || a.id - b.id;
      if (filters.sort === 'newest') return b.year - a.year || b.id - a.id;
      if (filters.sort === 'title') return compare(a.title, b.title) || a.id - b.id;
      if (filters.sort === 'popular') return (state.reviews[b.id]?.length || 0) - (state.reviews[a.id]?.length || 0) || a.id - b.id;
      return a.id - b.id;
    });
    const genreCounts = new Map(genres.map(value => [value, 0]));
    const authorCounts = new Map(authors.map(value => [value, 0]));
    books.forEach(book => {
      if (matches(book, 'genre')) genreCounts.set(book.genre, genreCounts.get(book.genre) + 1);
      if (matches(book, 'author')) authorCounts.set(book.author, authorCounts.get(book.author) + 1);
    });
    [[genreRows, filters.genres, genreCounts], [authorRows, filters.authors, authorCounts]].forEach(([rows, selected, counts]) => rows.forEach(row => {
      const count = counts.get(row.dataset.value) || 0;
      const input = row.querySelector('input');
      input.checked = selected.has(row.dataset.value);
      input.disabled = count === 0 && !input.checked;
      row.classList.toggle('is-unavailable', input.disabled);
      row.querySelector('[data-option-count]').textContent = count;
    }));
    $('[data-selected-count="genre"]').textContent = filters.genres.size ? filters.genres.size : '';
    $('[data-selected-count="author"]').textContent = filters.authors.size ? filters.authors.size : '';
    $('[data-stock-count]').textContent = books.filter(book => book.available && matches(book, 'stock')).length;
    $('#catalog-stock').checked = filters.stock;
    $('#catalog-sort').value = filters.sort;
    const activeCount = countFilters();
    app.querySelectorAll('[data-filter-badge]').forEach(badge => { badge.textContent = activeCount; badge.hidden = !activeCount; });
    app.querySelectorAll('[data-catalog-action="clear"]').forEach(button => { button.disabled = !activeCount; });
    $('#catalog-result-count').textContent = `${results.length} ${word(results.length)}`;
    $('#catalog-apply-filters').textContent = `Показати ${results.length} ${word(results.length)}`;
    $('#catalog-results-end').textContent = results.length ? `Ви переглядаєте ${results.length} з ${books.length} книг` : '';
    const signature = results.map(book => book.id).join(',');
    if (signature !== lastResultSignature) {
      $('#catalog-results-grid').innerHTML = results.length ? grid(results) : `<div class="empty-state catalog-empty"><span class="catalog-empty-icon">${icon('search')}</span><h2>Поки що жодної книги</h2><p>Спробуйте інший жанр, автора або ширший діапазон ціни.</p><button type="button" class="btn" data-catalog-action="clear">Очистити фільтри</button></div>`;
      lastResultSignature = signature;
    }
    updatePriceControls();
    updateAuthorList();
    updateChips();
    const globalSearch = document.querySelector('form[action="catalog.html"] input[name="q"]');
    if (globalSearch) globalSearch.value = filters.q;
    writeURL(historyMode);
  }

  function setRange(key, raw, isDrag = false) {
    const next = clamp(toPrice(raw), key === 'min' ? bounds.min : filters.min, key === 'max' ? bounds.max : filters.max);
    if (!Number.isFinite(next) || next === filters[key]) { updatePriceControls(); return; }
    filters[key] = next;
    update(isDrag && rangeTransaction ? 'replace' : 'push');
    if (isDrag) rangeTransaction = true;
  }

  function restoreOutside() {
    inerted.forEach((previous, node) => { node.inert = previous; });
    inerted.clear();
  }

  function closeDrawer(restoreFocus = true) {
    if (drawerOpen) {
      drawerOpen = false;
      document.body.style.overflow = oldBodyOverflow;
      restoreOutside();
    }
    panel.classList.remove('is-open');
    backdrop.hidden = true;
    openButton.setAttribute('aria-expanded', 'false');
    panel.removeAttribute('aria-modal');
    panel.removeAttribute('role');
    panel.inert = mobile.matches;
    if (mobile.matches) panel.setAttribute('aria-hidden', 'true'); else panel.removeAttribute('aria-hidden');
    if (restoreFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }

  function openDrawer() {
    if (!mobile.matches || drawerOpen) return;
    returnFocus = document.activeElement;
    drawerOpen = true;
    oldBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.inert = false;
    panel.removeAttribute('aria-hidden');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.classList.add('is-open');
    backdrop.hidden = false;
    openButton.setAttribute('aria-expanded', 'true');
    // Inert every branch outside the dialog, including the global header/footer.
    let branch = panel;
    while (branch.parentElement) {
      [...branch.parentElement.children].forEach(sibling => {
        if (sibling === branch || sibling === backdrop || sibling.matches('script, style, link')) return;
        inerted.set(sibling, sibling.inert);
        sibling.inert = true;
      });
      branch = branch.parentElement;
      if (branch === document.body) break;
    }
    $('.catalog-drawer-close').focus({ preventScroll: true });
  }

  listen(app, 'click', event => {
    const chip = event.target.closest('[data-remove-filter]');
    if (chip) {
      if (chip.dataset.removeFilter === 'genre') filters.genres.delete(chip.dataset.value);
      if (chip.dataset.removeFilter === 'author') filters.authors.delete(chip.dataset.value);
      if (chip.dataset.removeFilter === 'q') filters.q = '';
      if (chip.dataset.removeFilter === 'stock') filters.stock = false;
      if (chip.dataset.removeFilter === 'price') { filters.min = bounds.min; filters.max = bounds.max; }
      update('push');
      return;
    }
    const action = event.target.closest('[data-catalog-action]')?.dataset.catalogAction;
    if (action === 'open-filters') openDrawer();
    if (action === 'close-filters') closeDrawer();
    if (action === 'toggle-authors') { expandedAuthors = !expandedAuthors; updateAuthorList(); }
    if (action === 'clear') {
      const trigger = event.target.closest('[data-catalog-action]');
      filters = { q: '', genres: new Set(), authors: new Set(), min: bounds.min, max: bounds.max, stock: false, sort: filters.sort };
      authorSearch.value = '';
      expandedAuthors = false;
      rangeTransaction = false;
      update('push');
      if (trigger?.disabled && document.activeElement === trigger) (drawerOpen ? $('#catalog-apply-filters') : $('#catalog-sort')).focus({ preventScroll: true });
    }
  });

  listen(app, 'change', event => {
    const target = event.target;
    if (target.name === 'genre' || target.name === 'author') {
      const selected = target.name === 'genre' ? filters.genres : filters.authors;
      target.checked ? selected.add(target.value) : selected.delete(target.value);
      update('push');
    } else if (target.id === 'catalog-stock') {
      filters.stock = target.checked;
      update('push');
    } else if (target.id === 'catalog-sort') {
      filters.sort = target.value;
      update('push');
    } else if (target === minField || target === maxField) {
      const key = target === minField ? 'min' : 'max';
      setRange(key, target.value === '' ? bounds[key] : target.value);
    } else if (target === minRange || target === maxRange) {
      setRange(target === minRange ? 'min' : 'max', target.value, true);
      rangeTransaction = false;
    }
  });
  listen(authorSearch, 'input', updateAuthorList);
  [minField, maxField].forEach(input => listen(input, 'keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const key = input === minField ? 'min' : 'max';
    setRange(key, input.value === '' ? bounds[key] : input.value);
  }));
  [minRange, maxRange].forEach(input => {
    listen(input, 'pointerdown', () => { rangeTransaction = false; });
    listen(input, 'input', () => setRange(input === minRange ? 'min' : 'max', input.value, true));
  });
  // Native range thumbs handle pointer/touch/keyboard drags. The rail also accepts taps.
  const trackValue = clientX => {
    const rect = range.getBoundingClientRect();
    const inset = mobile.matches ? 12 : 10;
    const fraction = clamp((clientX - rect.left - inset) / Math.max(1, rect.width - inset * 2), 0, 1);
    return toPrice(bounds.min + fraction * (bounds.max - bounds.min));
  };
  listen(range, 'pointerdown', event => {
    if (event.target === minRange || event.target === maxRange || event.button > 0) return;
    const value = trackValue(event.clientX);
    const key = Math.abs(value - filters.min) < Math.abs(value - filters.max) || (filters.min === filters.max && value < filters.min) ? 'min' : 'max';
    customDrag = { key, pointerId: event.pointerId };
    rangeTransaction = false;
    event.preventDefault();
    range.setPointerCapture(event.pointerId);
    (key === 'min' ? minRange : maxRange).focus({ preventScroll: true });
    setRange(key, value, true);
  });
  listen(range, 'pointermove', event => { if (customDrag?.pointerId === event.pointerId) setRange(customDrag.key, trackValue(event.clientX), true); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(eventName => listen(range, eventName, event => {
    if (customDrag?.pointerId !== event.pointerId) return;
    customDrag = null;
    rangeTransaction = false;
  }));
  listen(document, 'keydown', event => {
    if (!drawerOpen) return;
    if (event.key === 'Escape') { event.preventDefault(); closeDrawer(); return; }
    // Some Linux/WebKit keyboard layouts report Shift+Tab as an unidentified key.
    if (event.key !== 'Tab' && event.code !== 'Tab') return;
    const focusable = [...panel.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]')].filter(node => node.getClientRects().length && !node.closest('[hidden]'));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first) { event.preventDefault(); panel.focus(); }
    else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  listen(document, 'focusin', event => { if (drawerOpen && !panel.contains(event.target)) $('.catalog-drawer-close').focus({ preventScroll: true }); });
  listen(mobile, 'change', () => closeDrawer(false));
  listen(window, 'popstate', () => { filters = readURL(); rangeTransaction = false; update(); });

  const cleanup = () => {
    closeDrawer(false);
    controller.abort();
    catalogInstances.delete(app);
  };
  catalogInstances.set(app, cleanup);
  closeDrawer(false);
  update();
  return cleanup;
}

  return { renderCatalog };
})();

/* ── Особистий кабінет і адміністрування ── */
const { renderAccount, renderAdmin } = (() => {
/* Personal accounts are a local demonstration, not server-side authentication. */

const accountFor = ctx => ctx.accounts.find(account => account.id === ctx.state.session) || null;
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const quantity = value => Math.max(0, Math.floor(number(value)));
const isAdmin = account => account?.role === 'admin';
const normalize = value => String(value ?? '').normalize('NFKC').replace(/[’ʼ`]/g, "'").toLocaleLowerCase('uk-UA').trim();

function save(ctx, key) {
  try {
    return ctx.persist(key) !== false;
  } catch {
    ctx.toast('Не вдалося зберегти зміни. Перевірте доступ до сховища браузера.');
    return false;
  }
}

function dateLabel(value) {
  if (!value) return 'Дату не вказано';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? 'Дату не вказано' : date.toLocaleDateString('uk-UA', {day: 'numeric', month: 'long', year: 'numeric'});
}

function visibleOrders(ctx, account) {
  return (Array.isArray(ctx.state.orders) ? ctx.state.orders : [])
    .filter(order => order && typeof order === 'object')
    .filter(order => (order.ownerId || 'buyer') === account.id)
    .slice()
    .sort((left, right) => (new Date(right.date).valueOf() || 0) - (new Date(left.date).valueOf() || 0));
}

function safeNext(account) {
  const next = new URLSearchParams(location.search).get('next');
  if (isAdmin(account)) return next === 'admin.html' ? next : null;
  return ['checkout.html', 'admin.html', 'cart.html', 'favorites.html'].includes(next) ? next : null;
}

function breadcrumbs(ctx, title) {
  return `<nav class="account-breadcrumbs" aria-label="Навігаційний ланцюжок"><a href="index.html">Головна</a>${ctx.icon('chevron-right')}<span>${ctx.esc(title)}</span></nav>`;
}

function chooseAccount(ctx, switching = false) {
  const {app, esc, icon} = ctx;
  document.title = 'Особистий кабінет — LitStore';
  app.innerHTML = `<div class="wrap section account-entry">
    ${breadcrumbs(ctx, 'Особистий кабінет')}
    <div class="account-entry-intro">
      <span class="eyebrow">ВАШ ПРОСТІР У LITSTORE</span>
      <h1 tabindex="-1">${switching ? 'Оберіть акаунт.' : 'Добре, що ви тут.'}</h1>
      <p>${switching ? 'Перемикайтеся між читачем і адміністратором, щоб спробувати обидві ролі.' : 'Улюблені книги, ваші замовлення та нові історії — усе в одному місці.'}</p>
    </div>
    <div class="account-role-grid">
      ${ctx.accounts.map(account => {
        const admin = isAdmin(account);
        const active = account.id === ctx.state.session;
        return `<article class="account-role-card${admin ? ' account-role-admin' : ''}">
          <div class="account-role-top"><span class="account-role-symbol">${icon(admin ? 'shield' : 'user')}</span><span class="account-demo-tag">${active ? 'Поточний акаунт' : 'ДЕМОАКАУНТ'}</span></div>
          <h2>${admin ? 'Адміністратор' : 'Покупець'}</h2>
          <p>${admin ? 'Керуйте каталогом книгарні: оновлюйте ціни та кількість примірників.' : 'Збирайте власну книжкову полицю. Зберігайте улюблене та оформлюйте замовлення.'}</p>
          <ul class="account-role-features">
            ${(admin ? ['Ціни та запаси всіх книг', 'Пошук і керування змінами каталогу', 'Миттєве перемикання на покупця'] : ['Особистий кабінет читача', 'Історія ваших замовлень', 'Обране та зручний кошик']).map(text => `<li>${icon('check')}<span>${text}</span></li>`).join('')}
          </ul>
          <div class="account-role-identity"><strong data-account-name="${esc(account.id)}">${esc(account.name)}</strong><span>${esc(account.email)}</span></div>
          <button class="btn${admin ? ' btn-outline' : ''} account-role-button" type="button" data-account-login="${esc(account.id)}">${active ? 'Повернутися до кабінету' : `Увійти як ${admin ? 'адміністратор' : 'покупець'}`}${icon('arrow-right')}</button>
        </article>`;
      }).join('')}
    </div>
    <p class="account-entry-note">${icon('shield')}Демонстраційні акаунти. Пароль і реєстрація не потрібні.</p>
    ${switching ? '<button type="button" class="account-back-link" id="account-cancel-switch">Повернутися до кабінету</button>' : ''}
  </div>`;

  app.querySelectorAll('[data-account-login]').forEach(button => {
    button.addEventListener('click', () => {
      const id = button.dataset.accountLogin;
      if (!ctx.accounts.some(account => account.id === id)) return;
      const previous = ctx.state.session;
      ctx.state.session = id;
      if (!save(ctx, 'session')) {
        ctx.state.session = previous;
        return;
      }
      ctx.badge();
      const next = safeNext(accountFor(ctx));
      if (next && (next !== 'admin.html' || isAdmin(accountFor(ctx)))) {
        location.href = next;
        return;
      }
      ctx.render();
      window.scrollTo({top: 0, behavior: 'instant'});
      ctx.toast(id === 'admin' ? 'Ви увійшли як адміністратор' : 'Вітаємо у вашому кабінеті');
      ctx.app.querySelector('h1')?.focus({preventScroll: true});
    });
  });
  app.querySelector('#account-cancel-switch')?.addEventListener('click', () => ctx.render());
  if (switching) app.querySelector('h1')?.focus({preventScroll: true});
}

function sidebar(ctx, account, active) {
  const {esc, icon} = ctx;
  const links = isAdmin(account) ? [
    ['admin', 'admin.html', 'settings', 'Керування магазином', null]
  ] : [
    ['overview', 'account.html', 'grid', 'Огляд кабінету', null],
    ['orders', 'account.html?tab=orders', 'package', 'Мої замовлення', visibleOrders(ctx, account).length],
    ['favorites', 'favorites.html', 'heart', 'Обране', ctx.state.fav.length]
  ];
  return `<aside class="account-sidebar" aria-label="Розділи кабінету">
    <div class="account-profile">
      <div class="account-avatar" data-account-initials="${esc(account.id)}" aria-hidden="true">${esc(account.initials)}</div>
      <div class="account-profile-copy"><span class="account-role-label">${isAdmin(account) ? 'Адміністратор' : 'Читач LitStore'}</span><h2 data-account-name="${esc(account.id)}">${esc(account.name)}</h2><p>${esc(account.email)}</p></div>
    </div>
    <nav class="account-menu" aria-label="Особистий кабінет">${links.map(([key, href, glyph, label, count]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span>${count !== null ? `<span class="account-menu-count">${count}</span>` : ''}</a>`).join('')}</nav>
    <div class="account-session-actions"><button type="button" id="account-switch">${icon('user')}<span>Змінити акаунт</span></button><button type="button" id="account-logout">${icon('logout')}<span>Вийти</span></button></div>
    <p class="account-sidebar-note">Демоакаунт · без реєстрації</p>
  </aside>`;
}

function bindSessionActions(ctx) {
  ctx.app.querySelector('#account-switch')?.addEventListener('click', () => {
    if (document.body.dataset.page === 'admin') {
      location.href = 'account.html?choose=1';
    } else {
      chooseAccount(ctx, true);
      window.scrollTo({top: 0, behavior: 'smooth'});
    }
  });
  ctx.app.querySelector('#account-logout')?.addEventListener('click', () => {
    const previous = ctx.state.session;
    ctx.state.session = null;
    if (!save(ctx, 'session')) {
      ctx.state.session = previous;
      return;
    }
    ctx.badge();
    if (document.body.dataset.page === 'admin') {
      location.href = 'account.html';
    } else {
      ctx.render();
      ctx.toast('Ви вийшли з акаунта');
      ctx.app.querySelector('h1')?.focus({preventScroll: true});
    }
  });
}

function orderCard(ctx, order, account, expanded = false) {
  const {esc, money, icon} = ctx;
  const items = Array.isArray(order.items) ? order.items.filter(item => item && typeof item === 'object') : [];
  const itemCount = items.reduce((sum, item) => sum + quantity(item.qty), 0);
  const id = String(order.id ?? '—');
  const delivery = order.delivery ? esc(order.delivery) : '';
  const customer = order.customer && typeof order.customer === 'object' ? order.customer : null;
  const statuses = new Map([['accepted', 'Прийнято'], ['pending', 'Прийнято'], ['completed', 'Виконано'], ['canceled', 'Скасовано'], ['Прийнято', 'Прийнято']]);
  return `<details class="account-order"${expanded ? ' open' : ''}>
    <summary>
      <span class="account-order-icon">${icon('package')}</span>
      <span class="account-order-info"><strong>Замовлення №${esc(id)}</strong><span>${dateLabel(order.date)}<span aria-hidden="true"> · </span>${itemCount} шт.</span></span>
      <span class="account-order-status">${statuses.get(order.status) || 'Прийнято'}</span>
      <strong class="account-order-total">${money(number(order.total))}</strong>
      <span class="account-order-chevron">${icon('chevron-down')}</span>
    </summary>
    <div class="account-order-details">
      <div class="account-order-items">${items.map(item => {
        const book = ctx.books.find(book => book.id === Number(item.bookId || item.id)) || ctx.books.find(book => book.title === item.title);
        const title = esc(item.title || 'Книга');
        return `<div class="account-order-item">
          ${book ? `<a href="product.html?id=${book.id}" class="account-order-cover" tabindex="-1" aria-hidden="true"><img src="${esc(book.image)}" alt="" loading="lazy" width="40" height="58"></a>` : `<span class="account-order-cover account-order-placeholder">${icon('book')}</span>`}
          <div class="account-order-item-title">${book ? `<a href="product.html?id=${book.id}">${title}</a>` : `<span>${title}</span>`}<small>${quantity(item.qty)} × ${money(number(item.price))}</small></div>
          <strong>${money(quantity(item.qty) * number(item.price))}</strong>
        </div>`;
      }).join('')}</div>
      ${(delivery || customer) ? `<dl class="account-order-meta">${customer?.name ? `<div><dt>Одержувач</dt><dd>${esc(customer.name)}</dd></div>` : ''}${isAdmin(account) && customer?.email ? `<div><dt>Email</dt><dd>${esc(customer.email)}</dd></div>` : ''}${delivery ? `<div><dt>Доставка</dt><dd>${delivery}</dd></div>` : ''}</dl>` : ''}
      <p class="account-order-demo">Демонстраційне замовлення. Оплата та відправлення не здійснюються.</p>
    </div>
  </details>`;
}

function ordersEmpty(ctx) {
  return `<div class="account-empty"><span class="account-empty-icon">${ctx.icon('package')}</span><h2>Ваша перша історія попереду.</h2><p>Оформіть демонстраційне замовлення — і воно з’явиться тут разом з усіма деталями.</p><a class="btn" href="catalog.html">Знайти свою книгу${ctx.icon('arrow-right')}</a></div>`;
}

function overview(ctx, account, orders) {
  const {icon, esc} = ctx;
  const favoriteCount = Array.isArray(ctx.state.fav) ? ctx.state.fav.length : 0;
  const cartCount = Object.values(ctx.state.cart || {}).reduce((sum, value) => sum + quantity(value), 0);
  const stats = [
    {value: orders.length, label: 'ваших замовлень', icon: 'package', href: 'account.html?tab=orders'},
    {value: favoriteCount, label: 'книг в обраному', icon: 'heart', href: 'favorites.html'},
    {value: cartCount, label: 'книг у кошику', icon: 'bag', href: 'cart.html'}
  ];
  return `<div class="account-content-heading"><span class="eyebrow">ОСОБИСТИЙ КАБІНЕТ</span><h1 class="account-greeting" tabindex="-1">Вітаємо, <span data-account-name="${esc(account.id)}">${esc(account.name)}</span>!</h1><p>Тут зберігаються ваші замовлення та книги, до яких хочеться повернутися.</p></div>
    <div class="account-stats">${stats.map(stat => `<a class="account-stat" href="${stat.href}"><span class="account-stat-top">${icon(stat.icon)}${icon('arrow-right')}</span><strong>${stat.value}</strong><span>${stat.label}</span></a>`).join('')}</div>
    <section class="account-personal" aria-labelledby="account-personal-heading"><div class="account-personal-heading"><h2 id="account-personal-heading">Особисті дані</h2><p>Ім’я, яке відображається у вашому акаунті.</p></div><form id="account-profile-form" class="account-profile-form" novalidate><div class="account-name-field"><label for="account-profile-name">Ваше ім’я</label><input id="account-profile-name" name="name" type="text" autocomplete="name" required maxlength="${esc(ctx.profileNameMax || 80)}" value="${esc(account.name)}" data-profile-autofill="buyer" data-profile-value="${esc(account.name)}" data-profile-dirty="false" aria-describedby="account-profile-status"></div><button class="btn" type="submit">Зберегти</button><p id="account-profile-status" class="account-profile-status" role="status" aria-live="polite" aria-atomic="true"></p></form></section>
    <section class="account-feature"><div><span class="eyebrow">ЩЕ ОДНА ГАРНА КНИГА</span><h2>Наступна історія<br>вже чекає на вас.</h2><p>Українська й світова література для вашої книжкової полиці.</p><a class="btn account-feature-button" href="catalog.html">Відкрити каталог${icon('arrow-right')}</a></div><div class="account-feature-art" aria-hidden="true">${icon('book')}<span>LIT<br>STORE</span></div></section>
    <div class="account-subheading"><h2>Останні замовлення</h2>${orders.length ? '<a href="account.html?tab=orders">Переглянути всі</a>' : ''}</div>
    ${orders.length ? orders.slice(0, 2).map(order => orderCard(ctx, order, account)).join('') : `<div class="account-recent-empty">${icon('package')}<div><h3>Тут поки що тихо</h3><p>Ваші оформлені замовлення з’являться в цьому розділі.</p></div><a href="catalog.html" class="account-text-link">До каталогу${icon('arrow-right')}</a></div>`}`;
}

function bindProfileForm(ctx) {
  const form = ctx.app.querySelector('#account-profile-form');
  if (!form) return;
  const input = form.querySelector('#account-profile-name');
  const status = form.querySelector('#account-profile-status');
  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    status.textContent = '';
    delete status.dataset.state;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    let result;
    try {
      result = ctx.saveBuyerName(input.value);
    } catch {
      result = {ok: false, message: 'Не вдалося зберегти ім’я. Спробуйте ще раз.'};
    }
    if (!result?.ok) {
      status.textContent = result?.message || 'Не вдалося зберегти ім’я. Спробуйте ще раз.';
      status.dataset.state = 'error';
      input.setAttribute('aria-invalid', 'true');
      input.focus({preventScroll: true});
      return;
    }
    input.value = result.name;
    input.defaultValue = result.name;
    input.dataset.profileValue = result.name;
    input.dataset.profileDirty = 'false';
    input.removeAttribute('aria-invalid');
    status.textContent = 'Ім’я збережено.';
    status.dataset.state = 'success';
  });
}

function renderAccount(ctx) {
  const account = accountFor(ctx);
  const params = new URLSearchParams(location.search);
  if (!account || params.get('choose') === '1') {
    if (params.has('choose')) {
      params.delete('choose');
      history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
    }
    chooseAccount(ctx, Boolean(account));
    return;
  }
  if (isAdmin(account)) {
    // Old reader links must also open the administrator's management workspace.
    for (const key of ['tab', 'placed', 'next']) params.delete(key);
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
    document.title = 'Керування магазином — LitStore';
    return renderAdmin(ctx);
  }
  document.title = 'Особистий кабінет — LitStore';
  const tab = params.get('tab') === 'orders' ? 'orders' : 'overview';
  const orders = visibleOrders(ctx, account);
  const content = tab === 'orders'
    ? `<div class="account-content-heading"><span class="eyebrow">ВАША ЧИТАЦЬКА ІСТОРІЯ</span><h1 tabindex="-1">Мої замовлення<span class="account-title-count">${orders.length}</span></h1><p>Книги, дати й деталі — усе збережено тут.</p></div>${orders.length ? `<div class="account-orders-list">${orders.map(order => orderCard(ctx, order, account)).join('')}</div>` : ordersEmpty(ctx)}`
    : overview(ctx, account, orders);
  ctx.app.innerHTML = `<div class="wrap section account-page">${breadcrumbs(ctx, 'Особистий кабінет')}<div class="account-layout">${sidebar(ctx, account, tab)}<div class="account-content">${content}</div></div></div>`;
  bindSessionActions(ctx);
  bindProfileForm(ctx);
}

function adminAllowed(ctx) {
  // A removed/null session must not fall back to a stale in-memory admin role.
  const storedSession = ctx.storage.get('session', null);
  const storedAccount = ctx.accounts.find(account => account.id === storedSession);
  if (isAdmin(accountFor(ctx)) && isAdmin(storedAccount)) return true;
  ctx.state.session = storedAccount?.id || null;
  ctx.badge();
  renderAdmin(ctx);
  ctx.toast('Для керування магазином увійдіть як адміністратор');
  return false;
}

function renderAdmin(ctx) {
  const account = accountFor(ctx);
  const {app, esc, icon} = ctx;
  if (!isAdmin(account)) {
    app.innerHTML = `<div class="wrap section account-gate">${breadcrumbs(ctx, 'Керування магазином')}<div class="account-empty"><span class="account-empty-icon">${icon('shield')}</span><span class="eyebrow">ПРОСТІР АДМІНІСТРАТОРА</span><h1>Потрібен акаунт адміністратора.</h1><p>Увійдіть у демонстраційний акаунт адміністратора, щоб змінювати ціни й кількість книг.</p><a class="btn" href="account.html?choose=1&amp;next=admin.html">Обрати акаунт${icon('arrow-right')}</a><a href="catalog.html" class="account-back-link">Повернутися до каталогу</a></div></div>`;
    return;
  }

  app.innerHTML = `<div class="wrap section account-page">${breadcrumbs(ctx, 'Керування магазином')}<div class="account-layout">${sidebar(ctx, account, 'admin')}<div class="account-content admin-content">
    <div class="account-content-heading"><span class="eyebrow">ПРОСТІР АДМІНІСТРАТОРА</span><h1 tabindex="-1">Керування магазином</h1><p>Оновлюйте ціни й запаси. Кількість 0 означає «Немає в наявності».</p></div>
    <div class="admin-summary" id="admin-summary" aria-live="polite"></div>
    <div class="admin-toolbar"><label class="admin-search">${icon('search')}<input id="admin-search" type="search" placeholder="Назва книги або автор" aria-label="Знайти книгу для редагування" maxlength="120"></label><select id="admin-view" aria-label="Показати книги"><option value="all">Усі книги</option><option value="changed">Лише змінені</option><option value="unavailable">Немає в наявності</option></select></div>
    <div class="admin-table-wrap"><table class="admin-table"><caption class="account-sr-only">Каталог: редагування цін і кількості примірників</caption><thead><tr><th scope="col">Книга</th><th scope="col">Ціна, ₴</th><th scope="col">Кількість, шт.</th><th scope="col"><span class="account-sr-only">Скинути зміни книги</span></th></tr></thead><tbody id="admin-books"></tbody></table><div id="admin-no-results" class="admin-no-results" hidden>За вашим запитом книг не знайдено.</div></div>
    <div class="admin-bottom"><p><span id="admin-visible-count"></span><span>Зміни зберігаються в цьому браузері.</span></p><button class="btn btn-outline" type="button" id="admin-restore">${icon('refresh')}Скинути всі зміни</button></div>
  </div></div></div>`;

  const body = app.querySelector('#admin-books');
  const search = app.querySelector('#admin-search');
  const view = app.querySelector('#admin-view');
  const original = id => ctx.baseBooks.find(book => book.id === Number(id));
  const changed = book => {
    const base = original(book.id);
    return Boolean(base && (book.price !== base.price || book.stock !== base.stock));
  };

  function updateSummary() {
    const modified = ctx.books.filter(changed).length;
    const availableTitles = ctx.books.filter(book => book.stock > 0).length;
    const copies = ctx.books.reduce((sum, book) => sum + quantity(book.stock), 0);
    app.querySelector('#admin-summary').innerHTML = `<span><strong>${ctx.books.length}</strong> назв у каталозі</span><span><strong>${availableTitles}</strong> назв у наявності</span><span><strong>${copies.toLocaleString('uk-UA')}</strong> примірників</span><span><strong>${modified}</strong> змінено</span>`;
    app.querySelector('#admin-restore').disabled = !modified;
  }

  function renderRows() {
    const query = normalize(search.value);
    const filtered = ctx.books.filter(book => normalize(`${book.title} ${book.author}`).includes(query) && (view.value !== 'changed' || changed(book)) && (view.value !== 'unavailable' || book.stock === 0));
    body.innerHTML = filtered.map(book => `<tr data-admin-row="${book.id}" class="${changed(book) ? 'is-modified' : ''}">
      <td class="admin-book-cell"><a href="product.html?id=${book.id}" class="admin-book-cover" tabindex="-1" aria-hidden="true"><img src="${esc(book.image)}" alt="" width="37" height="54" loading="lazy"></a><div><a href="product.html?id=${book.id}">${esc(book.title)}</a><small>${esc(book.author)}</small><span class="admin-modified-label">Змінено</span></div></td>
      <td class="admin-price-cell" data-label="Ціна, ₴"><label class="account-sr-only" for="admin-price-${book.id}">Ціна книги «${esc(book.title)}»</label><input id="admin-price-${book.id}" data-admin-price="${book.id}" type="number" min="0" max="1000000" step="0.01" value="${number(book.price)}" required inputmode="decimal"></td>
      <td class="admin-stock-cell" data-label="Кількість, шт."><label class="account-sr-only" for="admin-stock-${book.id}">Кількість примірників книги «${esc(book.title)}»</label><input id="admin-stock-${book.id}" data-admin-stock="${book.id}" type="number" min="0" max="999999" step="1" value="${quantity(book.stock)}" required inputmode="numeric" aria-describedby="admin-stock-state-${book.id}"><span id="admin-stock-state-${book.id}" class="admin-stock-status${book.stock > 0 ? '' : ' is-empty'}" data-admin-stock-text>${book.stock > 0 ? 'У наявності' : 'Немає'}</span></td>
      <td class="admin-reset-cell"><button class="icon-button admin-reset-one" data-admin-reset="${book.id}" type="button" aria-label="Скинути зміни книги «${esc(book.title)}»" title="Повернути початкові дані"${changed(book) ? '' : ' disabled'}>${icon('refresh')}</button></td>
    </tr>`).join('');
    app.querySelector('#admin-no-results').hidden = filtered.length > 0;
    app.querySelector('#admin-visible-count').textContent = `Показано ${filtered.length} із ${ctx.books.length} книг`;
    updateSummary();
  }

  function commit(id, changes) {
    if (!adminAllowed(ctx)) return false;
    ctx.refreshInventory?.();
    const book = ctx.books.find(book => book.id === Number(id));
    const base = original(id);
    if (!book || !base) return false;
    const previousOverrides = ctx.state.overrides;
    const updates = {...changes};
    const updatesStock = Object.hasOwn(updates, 'stock');
    if (updatesStock) updates.available = updates.stock > 0;
    const previousValues = {};
    const override = {...(previousOverrides?.[id] || {})};
    for (const [property, value] of Object.entries(updates)) {
      previousValues[property] = book[property];
      if (value === base[property]) delete override[property];
      else override[property] = value;
    }
    // A stock override carries its derived availability as one atomic pair.
    if (updatesStock) {
      if (updates.stock === base.stock) {
        delete override.stock;
        delete override.available;
      } else {
        override.stock = updates.stock;
        override.available = updates.available;
      }
    }
    const overrides = {...(previousOverrides || {})};
    if (Object.keys(override).length) overrides[id] = override;
    else delete overrides[id];
    ctx.state.overrides = overrides;
    Object.assign(book, updates);
    if (!save(ctx, 'overrides')) {
      ctx.state.overrides = previousOverrides;
      Object.assign(book, previousValues);
      return false;
    }
    return true;
  }

  search.addEventListener('input', renderRows);
  view.addEventListener('change', renderRows);
  body.addEventListener('input', event => {
    if (event.target.matches('[data-admin-price], [data-admin-stock]')) {
      event.target.setCustomValidity('');
      event.target.removeAttribute('aria-invalid');
    }
  });
  body.addEventListener('change', event => {
    const input = event.target;
    if (input.matches('[data-admin-price]')) {
      const price = input.valueAsNumber;
      if (!Number.isFinite(price) || price < 0 || price > 1000000) {
        input.setCustomValidity('Вкажіть ціну від 0 до 1 000 000 ₴.');
        input.setAttribute('aria-invalid', 'true');
        input.reportValidity();
        return;
      }
      const rounded = Math.round((price + Number.EPSILON) * 100) / 100;
      if (!commit(input.dataset.adminPrice, {price: rounded})) {
        input.value = ctx.books.find(book => book.id === Number(input.dataset.adminPrice))?.price ?? '';
        return;
      }
      input.value = rounded;
    } else if (input.matches('[data-admin-stock]')) {
      const stock = input.valueAsNumber;
      if (!Number.isInteger(stock) || stock < 0 || stock > 999999) {
        input.setCustomValidity('Вкажіть цілу кількість від 0 до 999 999.');
        input.setAttribute('aria-invalid', 'true');
        input.reportValidity();
        return;
      }
      if (!commit(input.dataset.adminStock, {stock})) {
        input.value = ctx.books.find(book => book.id === Number(input.dataset.adminStock))?.stock ?? '';
        return;
      }
      input.value = stock;
      const status = input.closest('td').querySelector('[data-admin-stock-text]');
      status.textContent = stock > 0 ? 'У наявності' : 'Немає';
      status.classList.toggle('is-empty', stock === 0);
    } else return;

    const row = input.closest('[data-admin-row]');
    const book = ctx.books.find(book => book.id === Number(row.dataset.adminRow));
    // Reflect a newer stock/price read during commit without discarding this edit.
    for (const [selector, value] of [['[data-admin-price]', book.price], ['[data-admin-stock]', book.stock]]) {
      const field = row.querySelector(selector);
      if (field !== input && !field.hasAttribute('aria-invalid')) field.value = value;
    }
    const status = row.querySelector('[data-admin-stock-text]');
    status.textContent = book.stock > 0 ? 'У наявності' : 'Немає';
    status.classList.toggle('is-empty', book.stock === 0);
    row.classList.toggle('is-modified', changed(book));
    row.querySelector('[data-admin-reset]').disabled = !changed(book);
    updateSummary();
    if ((view.value === 'changed' && !changed(book)) || (view.value === 'unavailable' && book.stock > 0)) {
      renderRows();
      view.focus({preventScroll: true});
    }
    ctx.badge();
    ctx.toast('Зміни збережено');
  });

  body.addEventListener('click', event => {
    const button = event.target.closest('[data-admin-reset]');
    if (!button || !adminAllowed(ctx)) return;
    const id = button.dataset.adminReset;
    const base = original(id);
    if (!base) return;
    if (!commit(id, {price: base.price, stock: base.stock})) return;
    renderRows();
    (body.querySelector(`#admin-price-${id}`) || view).focus({preventScroll: true});
    ctx.toast('Початкові дані книги відновлено');
  });

  app.querySelector('#admin-restore').addEventListener('click', () => {
    if (!adminAllowed(ctx)) return;
    const previous = ctx.state.overrides;
    ctx.state.overrides = {};
    if (!save(ctx, 'overrides')) {
      ctx.state.overrides = previous;
      return;
    }
    ctx.books.forEach(book => {
      const base = original(book.id);
      if (base) {
        book.price = base.price;
        book.stock = base.stock;
        book.available = base.stock > 0;
      }
    });
    renderRows();
    search.focus({preventScroll: true});
    ctx.toast('Початкові ціни та кількість відновлено');
  });

  renderRows();
  bindSessionActions(ctx);
}

  return { renderAccount, renderAdmin };
})();

/* ── Спільний інтерфейс, книги, кошик і замовлення ── */
/* LitStore 2.1: the demo works locally and does not require registration. */
const $ = (selector, parent = document) => parent.querySelector(selector);
const app = $('#app');
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = value => `${Number(value).toLocaleString('uk-UA', { maximumFractionDigits: 2 })} ₴`;
const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`lit-${key}`)) ?? fallback; } catch { return fallback; } },
  set(key, value) {
    try { localStorage.setItem(`lit-${key}`, JSON.stringify(value)); return true; }
    catch { toast('Браузер не дозволяє зберегти зміни. Вони залишаться до закриття сторінки.'); return false; }
  },
};
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const objectData = key => { const value = storage.get(key, {}); return isObject(value) ? value : {}; };
const arrayData = key => { const value = storage.get(key, []); return Array.isArray(value) ? value : []; };
// One fallback for a new browser; a name saved in the buyer's profile takes precedence.
const DEFAULT_BUYER_NAME = 'Олександр Читач';
const PROFILE_NAME_MAX = 80;
const normalizeProfileName = value => typeof value === 'string' ? value.normalize('NFC').replace(/\s+/gu, ' ').trim() : '';
function profileNameError(name) {
  if (!name) return 'Вкажіть ім’я покупця.';
  if (name.length > PROFILE_NAME_MAX) return `Ім’я має містити не більше ${PROFILE_NAME_MAX} символів.`;
  if (/[\u0000-\u001f\u007f-\u009f]/u.test(name)) return 'Приберіть службові символи з імені.';
  return '';
}
function readBuyerProfile() {
  const saved = storage.get('buyer-profile', null);
  const name = normalizeProfileName(isObject(saved) ? saved.name : '');
  return profileNameError(name) ? null : { name };
}
function nameInitials(name) {
  const words = normalizeProfileName(name).split(' ').filter(Boolean);
  const first = Array.from(words[0] || '')[0] || '';
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : '';
  return `${first}${last}`.toLocaleUpperCase('uk-UA');
}
let buyerProfile = readBuyerProfile();
const accounts = [
  { id: 'buyer', role: 'buyer', email: 'reader@litstore.demo',
    get name() { return buyerProfile?.name || DEFAULT_BUYER_NAME; },
    get initials() { return nameInitials(this.name); } },
  { id: 'admin', role: 'admin', name: 'Адміністратор LitStore', email: 'admin@litstore.demo', initials: 'LS' },
];
const state = {
  cart: objectData('cart'), fav: [...new Set(arrayData('fav').map(Number))],
  orders: arrayData('orders').filter(order => isObject(order) && Array.isArray(order.items)),
  reviews: objectData('reviews'), overrides: objectData('overrides'), session: storage.get('session', null),
};
if (!accounts.some(account => account.id === state.session)) state.session = null;
let books = [], baseBooks = [], cleanupPage, toastTimer;
const persist = key => storage.set(key, state[key]);
const book = id => books.find(item => item.id === Number(id));
const currentAccount = () => accounts.find(account => account.id === state.session);
function profileAutofill(source, name) {
  return `data-profile-autofill="${source}" data-profile-value="${esc(name)}" data-profile-dirty="false"`;
}
function syncProfileUI() {
  for (const [attribute, property] of [['data-account-name', 'name'], ['data-account-initials', 'initials']]) {
    document.querySelectorAll(`[${attribute}]`).forEach(element => {
      const account = accounts.find(account => account.id === element.getAttribute(attribute));
      if (account) element.textContent = account[property];
    });
  }
  document.querySelectorAll('[data-profile-autofill]').forEach(input => {
    const account = input.dataset.profileAutofill === 'current' ? currentAccount() : accounts.find(account => account.id === input.dataset.profileAutofill);
    const name = account?.name || '';
    if (input.dataset.profileDirty !== 'true' && input.value === input.dataset.profileValue) {
      input.value = name;
      input.defaultValue = name;
    }
    input.dataset.profileValue = name;
  });
  badge();
}
function refreshBuyerProfile() {
  buyerProfile = readBuyerProfile();
  syncProfileUI();
}
function saveBuyerName(value) {
  if (state.session !== 'buyer' || storage.get('session', null) !== 'buyer') {
    return { ok: false, message: 'Щоб змінити ім’я, увійдіть в акаунт покупця.' };
  }
  const name = normalizeProfileName(value), message = profileNameError(name);
  if (message) return { ok: false, message };
  const profile = { name };
  try { localStorage.setItem('lit-buyer-profile', JSON.stringify(profile)); }
  catch { return { ok: false, message: 'Не вдалося зберегти ім’я. Перевірте доступ до сховища браузера й спробуйте ще раз.' }; }
  buyerProfile = profile;
  syncProfileUI();
  return { ok: true, name };
}
const cartItems = () => Object.entries(state.cart).filter(([id]) => book(id));
const total = () => cartItems().reduce((sum, [id, qty]) => sum + book(id).price * qty, 0);
const DEFAULT_STOCK = 10;
const MAX_STOCK = 999999;
const validStock = value => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_STOCK;
const availableToAdd = item => Math.max(0, item.stock - (state.cart[item.id] || 0));
const sanitizeCart = value => Object.fromEntries(Object.entries(value).filter(([id, qty]) => book(id) && Number.isInteger(qty) && qty > 0).map(([id, qty]) => [id, Math.min(MAX_STOCK, qty)]));

function applyInventory() {
  for (const item of books) {
    const base = baseBooks.find(original => original.id === item.id);
    const override = isObject(state.overrides[item.id]) ? state.overrides[item.id] : {};
    // Numeric stock is authoritative; older boolean availability remains readable.
    const stock = validStock(override.stock) ? override.stock
      : typeof override.available === 'boolean' ? (override.available ? base.stock || DEFAULT_STOCK : 0) : base.stock;
    Object.assign(item, { stock, available: stock > 0,
      price: typeof override.price === 'number' && Number.isFinite(override.price) && override.price >= 0 ? override.price : base.price });
  }
}
function refreshInventory() {
  state.overrides = objectData('overrides');
  applyInventory();
  state.cart = sanitizeCart(objectData('cart'));
  state.orders = arrayData('orders').filter(order => isObject(order) && Array.isArray(order.items));
  const session = storage.get('session', null);
  state.session = accounts.some(account => account.id === session) ? session : null;
}
function stockProblem() {
  const entry = cartItems().find(([id, qty]) => qty > book(id).stock);
  if (!entry) return '';
  const [id, qty] = entry, item = book(id);
  return item.stock ? `«${item.title}»: доступно ${item.stock} шт., у кошику ${qty}. Зменште кількість.`
    : `«${item.title}» більше немає в наявності. Приберіть книгу з кошика.`;
}
const checkoutSignature = () => JSON.stringify(cartItems().map(([id, qty]) => [id, qty, book(id).price]));

function saveCheckout(order) {
  const overrides = { ...state.overrides };
  for (const [id, qty] of cartItems()) {
    const stock = book(id).stock - qty;
    overrides[id] = { ...(isObject(overrides[id]) ? overrides[id] : {}), stock, available: stock > 0 };
  }
  const next = { overrides, orders: [order, ...state.orders], cart: {}, session: state.session || 'buyer' };
  const previous = new Map(), written = [];
  try {
    for (const key of Object.keys(next)) previous.set(key, localStorage.getItem(`lit-${key}`));
    for (const [key, value] of Object.entries(next)) {
      localStorage.setItem(`lit-${key}`, JSON.stringify(value));
      written.push(key);
    }
  } catch {
    let restored = true;
    for (const key of written.reverse()) {
      try {
        const value = previous.get(key);
        if (value === null) localStorage.removeItem(`lit-${key}`);
        else localStorage.setItem(`lit-${key}`, value);
      } catch { restored = false; }
    }
    toast(restored ? 'Не вдалося зберегти замовлення. Кошик і залишки не змінено.' : 'Не вдалося завершити збереження. Оновіть сторінку й перевірте кошик та історію.');
    return false;
  }
  Object.assign(state, next);
  applyInventory();
  return true;
}

const paths = {
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
  heart: '<path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z"/>',
  bag: '<path d="M5 7h14l1 14H4L5 7Z"/><path d="M8 8V6a4 4 0 0 1 8 0v2"/>',
  user: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  moon: '<path d="M20.8 13a8.8 8.8 0 0 1-9.8-9.8A9 9 0 1 0 20.8 13Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  'arrow-right': '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  'arrow-left': '<path d="M20 12H4m6-6-6 6 6 6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  filter: '<path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 3v6m8 0v6m-6 0v6"/>',
  check: '<path d="m5 12 4 4L19 6"/>', minus: '<path d="M5 12h14"/>', plus: '<path d="M5 12h14M12 5v14"/>',
  book: '<path d="M12 6C9 3.5 5 3.5 2 4v15c3-.5 7-.5 10 2 3-2.5 7-2.5 10-2V4c-3-.5-7-.5-10 2Zm0 0v15"/>',
  package: '<path d="m12 2 10 5-10 5L2 7l10-5ZM2 7v10l10 5 10-5V7M12 12v10M7 4.5l10 5V15"/>',
  shield: '<path d="M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4Z"/><path d="m8 12 3 3 5-6"/>',
  logout: '<path d="M9 4H4v16h5m6-12 4 4-4 4M9 12h10"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 3-1 3-3 1-2 3 2 2-1 3 3 2 1 3h4l1-3 3-1 3-2-1-3 2-2-2-3-3-1-1-3H9Z"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14v6Z"/>',
  refresh: '<path d="M20 8a8.5 8.5 0 1 0 0 8M20 3v5h-5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2 2 9.3l6.9-1L12 2Z"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
};
function icon(name) {
  return `<svg class="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.book}</svg>`;
}
function toast(message) {
  const el = $('#toast'); if (!el) return;
  el.textContent = message; el.classList.add('is-visible');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('is-visible'), 3200);
}
function badge() {
  const count = Object.values(state.cart).reduce((sum, qty) => sum + qty, 0);
  for (const [selector, value] of [['#count', count], ['#favcount', state.fav.length]]) {
    const el = $(selector); el.textContent = value; el.hidden = !value;
  }
  $('#cart-link').setAttribute('aria-label', `Кошик: ${count} книг`);
  $('#favorites-link').setAttribute('aria-label', `Обране: ${state.fav.length} книг`);
  const account = currentAccount(), link = $('#account-link');
  link.setAttribute('aria-label', account ? `Особистий кабінет — ${account.name}` : 'Особистий кабінет');
  link.title = account ? `${account.name} · особистий кабінет` : 'Особистий кабінет';
  link.classList.toggle('is-signed-in', !!account);
}
function syncTheme() {
  const dark = document.documentElement.dataset.theme === 'dark', button = $('#theme');
  button.innerHTML = icon(dark ? 'sun' : 'moon');
  button.setAttribute('aria-label', dark ? 'Увімкнути світлу тему' : 'Увімкнути темну тему');
  button.title = button.getAttribute('aria-label');
}
function shell() {
  const activePage = page === 'product' ? 'catalog' : page;
  $('#site-header').innerHTML = `
    <div class="top-note"><div class="wrap"><span>Книги, що залишаються з вами.</span><span>Українська та світова література</span></div></div>
    <div class="wrap header-inner">
      <button class="icon-button menu-toggle" id="menu-toggle" aria-label="Відкрити меню" aria-expanded="false" aria-controls="main-nav">${icon('menu')}</button>
      <a class="logo" href="index.html" aria-label="LitStore — головна">litstore<span>.</span></a>
      <nav class="main-nav" id="main-nav" aria-label="Головна навігація">${[['index', 'Головна'], ['catalog', 'Каталог'], ['contacts', 'Контакти']].map(([key, label]) => `<a href="${key}.html" ${activePage === key ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
      <form action="catalog.html" class="header-search" role="search"><input type="search" name="q" id="site-search" placeholder="Назва книги або автор" aria-label="Пошук книг та авторів" list="suggest" autocomplete="off" value="${page === 'catalog' ? esc(params.get('q') || '') : ''}"><datalist id="suggest"></datalist><button type="submit" class="icon-button" aria-label="Знайти книгу">${icon('search')}</button></form>
      <div class="header-actions"><a class="icon-button" id="favorites-link" href="favorites.html" aria-label="Обране" title="Обране">${icon('heart')}<span class="counter" id="favcount" hidden></span></a><a class="icon-button" id="cart-link" href="cart.html" aria-label="Кошик" title="Кошик">${icon('bag')}<span class="counter" id="count" hidden></span></a><a class="icon-button" id="account-link" href="account.html" aria-label="Особистий кабінет" title="Особистий кабінет">${icon('user')}</a><button class="icon-button" id="theme" type="button" aria-label="Увімкнути темну тему"></button></div>
    </div>`;
  $('#site-footer').innerHTML = `<div class="wrap footer-main"><div class="footer-brand"><a class="logo" href="index.html">litstore<span>.</span></a><p>Історії закінчуються.<br>Любов до книг — ні.</p></div><div class="footer-links"><h2>Книгарня</h2><a href="catalog.html">Каталог книг</a><a href="catalog.html?sort=newest">Новинки</a><a href="contacts.html">Про LitStore</a></div><div class="footer-links"><h2>Для читача</h2><a href="account.html">Особистий кабінет</a><a href="favorites.html">Обране</a><a href="cart.html">Кошик</a></div><div class="footer-caption">Відкрийте книгу.<br><span>Знайдіть щось своє.</span>${icon('book')}</div></div><div class="wrap footer-bottom"><span>© 2026 LitStore</span><span>Навчальний проєкт. Ціни та видання демонстраційні.</span><span>Версія 2.1</span></div>`;
  syncTheme();
  $('#theme').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('lit-theme', theme); } catch { /* Theme works for this visit. */ }
    syncTheme();
  });
  const toggleMenu = open => {
    $('#main-nav').classList.toggle('is-open', open);
    $('#menu-toggle').setAttribute('aria-expanded', String(open));
    $('#menu-toggle').setAttribute('aria-label', open ? 'Закрити меню' : 'Відкрити меню');
    $('#menu-toggle').innerHTML = icon(open ? 'close' : 'menu');
  };
  $('#menu-toggle').addEventListener('click', () => toggleMenu($('#menu-toggle').getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('#main-nav').classList.contains('is-open')) { toggleMenu(false); $('#menu-toggle').focus(); }
  });
  badge();
}
function bookReviews(item) {
  const entries = state.reviews[item.id];
  return Array.isArray(entries) ? entries.filter(r => isObject(r) && Number.isFinite(Number(r.rating)) && r.rating >= 1 && r.rating <= 5) : [];
}
function rating(item) {
  const entries = bookReviews(item);
  if (!entries.length) return '<span class="rating-empty">Ще немає відгуків</span>';
  const average = (entries.reduce((sum, r) => sum + Number(r.rating), 0) / entries.length).toFixed(1);
  return `<span class="rating">${icon('star')}<b>${average}</b><span>(${entries.length})</span></span>`;
}
function cover(item, options = {}) {
  return `<img class="book-image" src="${esc(item.image)}" alt="Обкладинка книги «${esc(item.title)}», ${esc(item.author)}" width="600" height="900" loading="${options.eager ? 'eager' : 'lazy'}" decoding="async">`;
}
function favoriteButton(item, detail = false) {
  const selected = state.fav.includes(item.id);
  return `<button type="button" class="${detail ? 'btn btn-outline favorite-detail' : 'icon-button favorite-button'} ${selected ? 'is-favorite' : ''}" data-fav="${item.id}" aria-pressed="${selected}" aria-label="${selected ? 'Прибрати з обраного' : 'Додати до обраного'}: ${esc(item.title)}" title="${selected ? 'Прибрати з обраного' : 'Додати до обраного'}">${icon('heart')}${detail ? `<span>${selected ? 'В обраному' : 'В обране'}</span>` : ''}</button>`;
}
function card(item) {
  return `<article class="book-card" data-book-id="${item.id}"><div class="book-visual"><a class="book-cover-link" href="product.html?id=${item.id}" aria-label="${esc(item.title)} — докладніше">${cover(item)}</a>${favoriteButton(item)}</div><div class="book-info"><span class="book-genre">${esc(item.genre)}</span><h3 class="book-title"><a href="product.html?id=${item.id}">${esc(item.title)}</a></h3><a class="book-author" href="catalog.html?author=${encodeURIComponent(item.author)}">${esc(item.author)}</a><div class="book-rating">${rating(item)}</div><div class="book-purchase"><div><strong class="book-price">${money(item.price)}</strong><span class="book-stock ${item.available ? '' : 'is-unavailable'}">${item.available ? 'В наявності' : 'Немає в наявності'}</span></div><button type="button" class="add-button" data-add="${item.id}" ${availableToAdd(item) ? '' : 'disabled'} aria-label="Додати до кошика: ${esc(item.title)}">${icon('bag')}<span>У кошик</span></button></div></div></article>`;
}
function emptyState(title, description, symbol = 'book', action = '<a class="btn" href="catalog.html">До каталогу →</a>') {
  return `<div class="empty-state"><div class="empty-icon">${icon(symbol)}</div><h2>${title}</h2><p>${description}</p>${action}</div>`;
}
const grid = items => items.length ? `<div class="book-grid">${items.map(card).join('')}</div>` : emptyState('Книг поки немає', 'Спробуйте інші фільтри або відкрийте весь каталог.');
function breadcrumbs(items = []) {
  return `<nav class="breadcrumbs" aria-label="Навігаційний шлях"><a href="index.html">Головна</a>${items.map(([label, href]) => `${icon('chevron-right')}${href ? `<a href="${href}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`}`).join('')}</nav>`;
}
function pageHeading(title, subtitle = '', extra = '') {
  return `<div class="page-heading"><div><h1>${title}</h1>${subtitle ? `<p class="muted">${subtitle}</p>` : ''}</div>${extra}</div>`;
}
function homePage() {
  const genres = [...new Set(books.map(item => item.genre))];
  const newest = [...books].sort((a, b) => b.year - a.year || b.id - a.id).slice(0, 8);
  app.innerHTML = `<section class="hero"><div class="wrap hero-layout"><div class="hero-copy"><span class="eyebrow">Ваша наступна улюблена книга</span><h1>Знайдіть свою<br>наступну історію<span>.</span></h1><p>Від української класики до світових пригод.<br class="desktop-only"> Книги, з якими хочеться залишитися ще на одну сторінку.</p><a class="btn hero-cta" href="catalog.html">Обрати книгу ${icon('arrow-right')}</a><div class="hero-note"><span class="hero-note-line"></span>${books.length} книг на вашій новій полиці</div></div><div class="hero-art" aria-label="Добірка української літератури"><div class="hero-orbit"></div><span class="hero-art-note">У кожній книзі — цілий світ.</span>${[books[2], books[0], books[1]].map((item, i) => `<a class="hero-book hero-book-${i + 1}" href="product.html?id=${item.id}">${cover(item, { eager: true })}</a>`).join('')}<span class="hero-edition">LITSTORE COLLECTION / 2026</span></div></div></section>
  <section class="wrap genre-section" aria-labelledby="genres-title"><div class="section-heading"><div><span class="eyebrow">З чого почнемо?</span><h2 id="genres-title">Знайдіть свій жанр</h2></div><a class="text-link" href="catalog.html">Увесь каталог ${icon('arrow-right')}</a></div><div class="genre-links">${genres.map((genre, i) => `<a href="catalog.html?genre=${encodeURIComponent(genre)}"><span class="genre-index">${String(i + 1).padStart(2, '0')}</span><span>${esc(genre)}</span><span class="genre-count">${books.filter(item => item.genre === genre).length}</span>${icon('arrow-right')}</a>`).join('')}</div></section>
  <section class="wrap new-books section" aria-labelledby="new-books-title"><div class="section-heading"><div><span class="eyebrow">Час поповнити полицю</span><h2 id="new-books-title">Новинки каталогу</h2></div><a class="text-link" href="catalog.html?sort=newest">Усі новинки ${icon('arrow-right')}</a></div>${grid(newest)}</section>
  <section class="wrap reading-banner"><div class="reading-mark">${icon('book')}</div><div><span class="eyebrow">Ваш простір читання</span><h2>Улюблені історії —<br>завжди під рукою.</h2><p>Зберігайте книги в обране та повертайтеся до своїх замовлень в особистому кабінеті.</p></div><a class="btn btn-outline" href="account.html">Мій кабінет ${icon('arrow-right')}</a></section>`;
}
function productQuantity(item) {
  const limit = availableToAdd(item);
  return `<div class="product-quantity-row"><div><label for="product-quantity">Кількість</label><div class="quantity-control product-quantity-control"><button type="button" data-product-step="-1" aria-label="Зменшити кількість книги" disabled>${icon('minus')}</button><input id="product-quantity" type="number" min="${limit ? 1 : 0}" max="${limit}" step="1" inputmode="numeric" value="${limit ? 1 : 0}" aria-describedby="product-quantity-note" ${limit ? '' : 'disabled'}><button type="button" data-product-step="1" aria-label="Збільшити кількість книги" ${limit > 1 ? '' : 'disabled'}>${icon('plus')}</button></div></div><p id="product-quantity-note" class="field-help" aria-live="polite"></p></div>`;
}
function syncPurchaseControls() {
  document.querySelectorAll('[data-add]').forEach(button => {
    const item = book(button.dataset.add);
    button.disabled = !item || availableToAdd(item) === 0;
    button.title = item?.stock > 0 && availableToAdd(item) === 0 ? 'Уся доступна кількість уже в кошику' : '';
  });
  document.querySelectorAll('.book-card').forEach(card => {
    const item = book(card.dataset.bookId);
    if (!item) return;
    $('.book-price', card).textContent = money(item.price);
    const stock = $('.book-stock', card);
    stock.textContent = item.available ? 'В наявності' : 'Немає в наявності';
    stock.classList.toggle('is-unavailable', !item.available);
  });
  const input = $('#product-quantity'), item = book(params.get('id'));
  if (!input || !item) return;
  const limit = availableToAdd(item), inCart = state.cart[item.id] || 0;
  const selected = limit ? Math.max(1, Math.min(limit, Math.floor(Number(input.value) || 1))) : 0;
  input.value = selected; input.min = limit ? 1 : 0; input.max = limit; input.disabled = !limit;
  $('[data-product-step="-1"]').disabled = selected <= 1;
  $('[data-product-step="1"]').disabled = !limit || selected >= limit;
  $('[data-product-stock]').innerHTML = item.stock ? `${icon('check')} В наявності: ${item.stock} шт.` : 'Немає в наявності';
  $('.product-price-line > strong').textContent = money(item.price);
  $('#product-quantity-note').textContent = !item.stock ? 'Цієї книги поки немає в наявності.'
    : !limit ? (inCart > item.stock ? `У кошику ${inCart} шт., доступно ${item.stock}. Перевірте кошик.` : `Усі ${item.stock} шт. уже у вашому кошику.`)
    : inCart ? `У кошику: ${inCart} шт. Можна додати ще ${limit}.` : `Оберіть від 1 до ${limit} шт.`;
}
function productPage() {
  const item = book(params.get('id'));
  if (!item) { app.innerHTML = `<div class="wrap section">${emptyState('Книгу не знайдено', 'Можливо, посилання містить помилку. Оберіть іншу історію в каталозі.')}</div>`; return; }
  document.title = `${item.title} — LitStore`;
  const entries = bookReviews(item), account = currentAccount();
  app.innerHTML = `<div class="wrap product-page">${breadcrumbs([['Каталог', 'catalog.html'], [item.title]])}<section class="product-layout"><div class="product-visual">${cover(item, { eager: true })}<span class="edition-tag">Колекція LitStore · ${String(item.id).padStart(2, '0')}</span></div><div class="product-copy"><a class="eyebrow" href="catalog.html?genre=${encodeURIComponent(item.genre)}">${esc(item.genre)}</a><h1>${esc(item.title)}</h1><a class="product-author" href="catalog.html?author=${encodeURIComponent(item.author)}">${esc(item.author)}</a><a class="product-rating" href="#reader-reviews">${rating(item)}</a><p class="product-description">${esc(item.description)}</p><div class="product-price-line"><strong>${money(item.price)}</strong><span class="availability" data-product-stock>${item.available ? `${icon('check')} В наявності: ${item.stock} шт.` : 'Немає в наявності'}</span></div>${productQuantity(item)}<div class="product-actions"><button type="button" class="btn" data-product-add data-add="${item.id}" ${availableToAdd(item) ? '' : 'disabled'}>${icon('bag')}Додати до кошика</button>${favoriteButton(item, true)}</div><dl class="book-specs"><div><dt>Автор</dt><dd>${esc(item.author)}</dd></div><div><dt>Жанр</dt><dd>${esc(item.genre)}</dd></div><div><dt>Рік видання</dt><dd>${item.year}</dd></div>${item.publisher ? `<div><dt>Видавництво</dt><dd>${esc(item.publisher)}</dd></div>` : ''}${item.pages ? `<div><dt>Кількість сторінок</dt><dd>${item.pages}</dd></div>` : ''}<div><dt>Колекція</dt><dd>LitStore / ${String(item.id).padStart(2, '0')}</dd></div></dl><p class="demo-note">${icon('info')}Демонстраційне видання з авторською обкладинкою LitStore.</p></div></section>
  <section class="reviews-section" id="reader-reviews"><div class="section-heading"><div><span class="eyebrow">Після останньої сторінки</span><h2 tabindex="-1" id="reviews-heading">Відгуки читачів <span class="heading-count">${entries.length}</span></h2></div></div><div class="reviews-layout"><div class="reviews-list">${entries.length ? entries.map(r => `<article class="review-card"><div class="review-meta"><strong>${esc(r.name)}</strong><span class="review-stars" aria-label="Оцінка ${Number(r.rating)} з 5">${'★'.repeat(Math.round(Number(r.rating)))}</span></div><p>${esc(r.text)}</p>${r.date ? `<time datetime="${esc(r.date)}">${new Date(r.date).toLocaleDateString('uk-UA')}</time>` : ''}</article>`).join('') : '<div class="review-empty"><h3>Тут може бути ваш відгук</h3><p>Розкажіть, чим запам’яталася ця книга. Ваша думка допоможе іншим читачам.</p></div>'}</div><form id="review-form" class="form-panel"><h3>Поділитися враженнями</h3><div class="form-row"><label class="field">Ваше ім’я<input name="name" required maxlength="${PROFILE_NAME_MAX}" autocomplete="nickname" value="${esc(account?.name || '')}" ${profileAutofill('current', account?.name || '')}></label><label class="field rating-field">Оцінка<select name="rating" aria-label="Оцінка книги">${[5, 4, 3, 2, 1].map(value => `<option value="${value}">${value} ★</option>`).join('')}</select></label></div><label class="field">Ваш відгук<textarea name="text" required maxlength="1000" rows="4" placeholder="Що найбільше сподобалося?"></textarea></label><button class="btn" type="submit">Залишити відгук ${icon('arrow-right')}</button><p class="field-help">Відгук буде збережено у цьому браузері.</p></form></div></section>
  <section class="section similar-books"><div class="section-heading"><div><span class="eyebrow">Продовжуйте відкривати</span><h2>На тій самій полиці</h2></div><a class="text-link" href="catalog.html?genre=${encodeURIComponent(item.genre)}">Більше книг ${icon('arrow-right')}</a></div>${grid(books.filter(other => other.genre === item.genre && other.id !== item.id).slice(0, 4))}</section></div>`;
  $('#review-form').addEventListener('submit', event => {
    event.preventDefault();
    refreshBuyerProfile();
    const data = new FormData(event.currentTarget), name = String(data.get('name')).trim(), text = String(data.get('text')).trim();
    if (!name || !text) { toast('Додайте ім’я та текст відгуку.'); return; }
    if (!Array.isArray(state.reviews[item.id])) state.reviews[item.id] = [];
    state.reviews[item.id].push({ name: name.slice(0, PROFILE_NAME_MAX), text: text.slice(0, 1000), rating: Math.max(1, Math.min(5, Math.round(Number(data.get('rating')) || 5))), date: new Date().toISOString() });
    persist('reviews'); render(); $('#reviews-heading').focus({ preventScroll: true }); toast('Дякуємо! Ваш відгук додано.');
  });
}
function favoritesPage() {
  const items = books.filter(item => state.fav.includes(item.id));
  app.innerHTML = `<div class="wrap section content-page">${breadcrumbs([['Обране']])}${pageHeading('Ваша книжкова полиця', 'Історії, які ви зберегли на потім.', `<span class="page-count">${items.length} ${items.length === 1 ? 'книга' : 'книг'}</span>`)}${items.length ? grid(items) : emptyState('Тут житимуть ваші улюблені книги', 'Натисніть на сердечко біля книги — і вона з’явиться на цій полиці.', 'heart')}</div>`;
}
function quantityControl(item, qty) {
  return `<div class="quantity-control"><button type="button" data-qty-step="${item.id}" data-step="-1" aria-label="Зменшити кількість: ${esc(item.title)}" ${qty <= 1 || !item.stock ? 'disabled' : ''}>${icon('minus')}</button><input type="number" min="1" max="${item.stock}" step="1" inputmode="numeric" value="${qty}" data-qty="${item.id}" aria-label="Кількість: ${esc(item.title)}" ${item.stock ? '' : 'disabled'}><button type="button" data-qty-step="${item.id}" data-step="1" aria-label="Збільшити кількість: ${esc(item.title)}" ${qty >= item.stock ? 'disabled' : ''}>${icon('plus')}</button></div>`;
}
function orderSummary(checkout = false) {
  const count = cartItems().reduce((sum, [, qty]) => sum + qty, 0), problem = stockProblem();
  const action = problem ? `<button class="btn" disabled>Оформити замовлення ${icon('arrow-right')}</button>` : `<a class="btn" href="checkout.html">Оформити замовлення ${icon('arrow-right')}</a>`;
  return `<aside class="order-summary"><h2>Ваше замовлення</h2><div class="summary-row"><span>Книги (${count})</span><span>${money(total())}</span></div><div class="summary-row"><span>Доставка</span><span>${checkout ? 'Демонстраційна' : 'При оформленні'}</span></div><div class="summary-total"><span>Разом</span><strong>${money(total())}</strong></div>${problem ? `<p class="stock-warning" role="status">${esc(problem)}${checkout ? ' <a href="cart.html">Перевірити кошик</a>' : ''}</p>` : ''}${checkout ? '<p class="field-help">Реальна оплата не проводиться.</p>' : `${action}<a class="continue-link" href="catalog.html">Продовжити вибирати</a>`}<p class="summary-note">${icon('shield')}Без реальних списань. Ви переглядаєте навчальний магазин.</p></aside>`;
}
function cartPage() {
  const items = cartItems();
  app.innerHTML = `<div class="wrap section content-page">${breadcrumbs([['Кошик']])}${pageHeading('Ваш кошик', 'Ще трохи — і нові історії будуть вашими.')}${items.length ? `<div class="cart-layout"><div class="cart-list">${items.map(([id, qty]) => { const item = book(id); return `<article class="cart-item"><a class="cart-cover" href="product.html?id=${item.id}">${cover(item)}</a><div class="cart-item-info"><span class="book-genre">${esc(item.genre)}</span><h2><a href="product.html?id=${item.id}">${esc(item.title)}</a></h2><p class="muted">${esc(item.author)}</p><span class="cart-unit-price">${money(item.price)} / шт.</span><span class="cart-stock">Доступно: ${item.stock} шт.</span>${qty > item.stock ? `<span class="stock-warning">${item.stock ? 'Зменште кількість до доступного залишку' : 'Тимчасово немає в наявності'}</span>` : ''}</div><div class="cart-item-controls">${quantityControl(item, qty)}<strong>${money(item.price * qty)}</strong></div><button type="button" class="icon-button cart-remove" data-remove="${id}" aria-label="Видалити з кошика: ${esc(item.title)}">${icon('close')}</button></article>`; }).join('')}</div>${orderSummary()}</div>` : emptyState('Кошик чекає на вашу історію', 'Зазирніть до каталогу — там уже є з чого обрати.', 'bag')}</div>`;
}
function checkoutPage() {
  const account = currentAccount() || accounts[0];
  if (account.role === 'admin') {
    app.innerHTML = `<div class="wrap section content-page">${breadcrumbs([['Оформлення']])}${emptyState('Оформлення в акаунті покупця', 'Щоб придбати книги, перемкніться на покупця. Книги в кошику збережено.', 'user', `<a class="btn" href="account.html?choose=1&amp;next=checkout.html">Обрати покупця ${icon('arrow-right')}</a>`)}</div>`;
    return;
  }
  app.innerHTML = `<div class="wrap section content-page">${breadcrumbs([['Кошик', 'cart.html'], ['Оформлення']])}${pageHeading('Оформлення замовлення', 'Перевірте книги та оберіть спосіб доставки.')}${cartItems().length ? `<div class="checkout-layout"><form id="checkout-form" class="form-panel checkout-form"><div class="demo-callout">${icon('info')}<div><strong>Це демонстраційне замовлення</strong><p>Тестові дані вже заповнено. Вводити справжні дані та оплачувати замовлення не потрібно.</p></div></div><h2><span class="step-number">01</span>Контактні дані</h2><div class="form-row"><label class="field">Ім’я<input name="name" required maxlength="${PROFILE_NAME_MAX}" value="${esc(account.name)}" autocomplete="name" ${profileAutofill('buyer', account.name)}></label><label class="field">Email<input name="email" type="email" required maxlength="120" value="${esc(account.email)}" autocomplete="off"></label></div><h2><span class="step-number">02</span>Спосіб доставки</h2><div class="delivery-options"><label><input type="radio" name="delivery" value="Самовивіз" checked><span><strong>Самовивіз</strong><small>З демонстраційної книгарні</small></span>${icon('book')}</label><label><input type="radio" name="delivery" value="Поштове відділення (демо)"><span><strong>Поштове відділення</strong><small>Тестовий спосіб доставки</small></span>${icon('package')}</label></div><button class="btn checkout-submit" type="submit" ${stockProblem() ? 'disabled' : ''}>Підтвердити демо-замовлення ${icon('arrow-right')}</button><p class="field-help">Замовлення з’явиться в історії особистого кабінету.</p></form>${orderSummary(true)}</div>` : emptyState('У кошику поки порожньо', 'Додайте книги, щоб оформити замовлення.', 'bag')}</div>`;
  const form = $('#checkout-form'); if (!form) return;
  const presented = checkoutSignature();
  let submitting = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || !form.isConnected) return;
    refreshBuyerProfile();
    const data = new FormData(form), name = String(data.get('name')).trim(), email = String(data.get('email')).trim();
    if (!name || !email || !form.reportValidity()) { toast('Заповніть контактні дані. Можна використати тестові.'); return; }
    const button = $('.checkout-submit', form);
    submitting = true; button.disabled = true; button.setAttribute('aria-busy', 'true');
    let completed = false;
    const placeOrder = () => {
      if (!form.isConnected) return;
      refreshInventory();
      if (currentAccount()?.role === 'admin' || !cartItems().length) { render(); return; }
      const problem = stockProblem();
      if (problem || presented !== checkoutSignature()) {
        render();
        const updated = $('#checkout-form');
        if (updated) {
          $('[name="name"]', updated).value = name;
          $('[name="email"]', updated).value = email;
          const delivery = [...updated.querySelectorAll('[name="delivery"]')].find(input => input.value === data.get('delivery'));
          if (delivery) delivery.checked = true;
        }
        toast(problem || 'Кошик або ціни оновилися. Перевірте суму й підтвердьте замовлення ще раз.');
        return;
      }
      let id = Date.now(); while (state.orders.some(order => order.id === id)) id += 1;
      const order = { id, date: new Date().toISOString(), ownerId: 'buyer', status: 'Прийнято', customer: { name: name.slice(0, PROFILE_NAME_MAX), email: email.slice(0, 120) }, delivery: String(data.get('delivery')), total: total(), items: cartItems().map(([bookId, qty]) => ({ id: Number(bookId), title: book(bookId).title, qty, price: book(bookId).price, image: book(bookId).image })) };
      if (!saveCheckout(order)) return;
      completed = true;
      location.href = `account.html?tab=orders&placed=${id}`;
    };
    try {
      // Serialize checkout across tabs when the browser supports Web Locks.
      if (navigator.locks?.request) await navigator.locks.request('litstore-checkout', placeOrder);
      else placeOrder();
    } catch {
      toast('Не вдалося оформити замовлення. Спробуйте ще раз.');
    } finally {
      submitting = false;
      if (!completed && form.isConnected) { button.disabled = Boolean(stockProblem()); button.removeAttribute('aria-busy'); }
    }
  });
}
function contactsPage() {
  app.innerHTML = `<div class="wrap section content-page about-page">${breadcrumbs([['Контакти']])}<section class="about-hero"><span class="eyebrow">Знайомтеся, LitStore</span><h1>Місце для тих,<br>хто любить читати<span>.</span></h1><p>Ми зібрали українську й світову літературу на одній полиці. Класику, до якої повертаються. Пригоди, з якими гублять відлік часу. Історії, які залишаються з нами.</p></section><div class="about-panels"><section class="about-card">${icon('book')}<h2>50 книг. Свій вибір.</h2><p>Знайдіть знайомі імена або дайте шанс новому автору. Фільтри за жанром, автором і ціною допоможуть обрати.</p><a class="text-link" href="catalog.html">Відкрити каталог ${icon('arrow-right')}</a></section><section class="about-card">${icon('user')}<h2>Простір читача</h2><p>Обране, замовлення та особистий кабінет. Увійдіть як покупець або адміністратор без реєстрації.</p><a class="text-link" href="account.html">Увійти в кабінет ${icon('arrow-right')}</a></section><section class="about-card">${icon('info')}<h2>Навчальний проєкт</h2><p>LitStore — демонстраційна книгарня. Реальні продажі, доставка, оплата та служба підтримки не здійснюються. Дані зберігаються лише у вашому браузері.</p><span class="muted">Версія 2.1 · 2026</span></section></div></div>`;
}
function render() {
  if (typeof cleanupPage === 'function') cleanupPage(); cleanupPage = null;
  const ctx = { app, books, baseBooks, state, accounts, esc, money, icon, card, grid, toast, storage, persist, render, badge, refreshInventory, saveBuyerName, profileNameMax: PROFILE_NAME_MAX };
  if (page === 'index') homePage();
  else if (page === 'catalog') cleanupPage = renderCatalog(ctx);
  else if (page === 'product') productPage();
  else if (page === 'favorites') favoritesPage();
  else if (page === 'cart') cartPage();
  else if (page === 'checkout') checkoutPage();
  else if (page === 'account') cleanupPage = renderAccount(ctx);
  else if (page === 'admin') cleanupPage = renderAdmin(ctx);
  else if (page === 'orders') location.replace('account.html?tab=orders');
  else if (page === 'contacts') contactsPage();
  else app.innerHTML = `<div class="wrap section">${emptyState('Ця сторінка загубилася між рядками', 'Сторінку не знайдено. Поверніться до каталогу, щоб продовжити пошук своєї книги.')}</div>`;
  syncProfileUI();
  syncPurchaseControls();
}
function updateFavoriteButtons(id) {
  document.querySelectorAll(`[data-fav="${id}"]`).forEach(button => {
    const selected = state.fav.includes(id);
    button.classList.toggle('is-favorite', selected); button.setAttribute('aria-pressed', String(selected));
    button.setAttribute('aria-label', `${selected ? 'Прибрати з обраного' : 'Додати до обраного'}: ${book(id)?.title || ''}`);
    button.title = selected ? 'Прибрати з обраного' : 'Додати до обраного';
    if ($('span', button)) $('span', button).textContent = selected ? 'В обраному' : 'В обране';
  });
}
function changeQuantity(id, qty, focusSelector) {
  refreshInventory();
  if (!book(id) || !state.cart[id]) return;
  const item = book(id);
  if (!item.stock) { render(); toast('Книги більше немає в наявності. Приберіть її з кошика.'); return; }
  const previous = state.cart;
  state.cart = { ...previous, [id]: Math.max(1, Math.min(item.stock, Math.floor(Number(qty) || 1))) };
  if (!persist('cart')) state.cart = previous;
  else if (Number(qty) > item.stock) toast(`Доступно ${item.stock} шт. Кількість у кошику скориговано.`);
  render();
  if (focusSelector) {
    const preferred = $(focusSelector);
    const target = preferred && !preferred.disabled ? preferred : $(`[data-qty="${id}"]`);
    target?.focus({ preventScroll: true });
  }
}
document.addEventListener('click', event => {
  const button = event.target.closest('button'); if (!button || button.disabled) return;
  if (button.dataset.productStep) {
    refreshInventory();
    const input = $('#product-quantity');
    input.value = (Number(input.value) || 1) + Number(button.dataset.productStep);
    syncPurchaseControls(); badge();
    if (button.disabled && !input.disabled) input.focus({preventScroll: true});
    return;
  }
  if (button.dataset.add) {
    refreshInventory();
    const item = book(button.dataset.add);
    if (!item?.available) { render(); toast('Книги більше немає в наявності.'); return; }
    const limit = availableToAdd(item);
    const raw = button.hasAttribute('data-product-add') ? Number($('#product-quantity').value) : 1;
    const qty = Number.isInteger(raw) && raw > 0 ? raw : 1;
    if (qty > limit) {
      syncPurchaseControls(); badge();
      toast(limit ? `Можна додати ще ${limit} шт. Перевірте обрану кількість.` : 'Уся доступна кількість уже у вашому кошику.');
      return;
    }
    const previous = state.cart;
    state.cart = { ...previous, [item.id]: (previous[item.id] || 0) + qty };
    if (!persist('cart')) { state.cart = previous; return; }
    badge(); syncPurchaseControls();
    button.classList.add('just-added'); setTimeout(() => button.classList.remove('just-added'), 650);
    toast(`«${item.title}» додано до кошика: ${qty} шт.`);
  }
  if (button.dataset.fav) {
    const id = Number(button.dataset.fav); if (!book(id)) return;
    state.fav = state.fav.includes(id) ? state.fav.filter(value => value !== id) : [...state.fav, id];
    persist('fav'); badge(); if (page === 'favorites') render(); else updateFavoriteButtons(id);
    toast(state.fav.includes(id) ? 'Книгу збережено в обраному' : 'Книгу прибрано з обраного');
  }
  if (button.dataset.remove) {
    refreshInventory();
    const previous = state.cart;
    state.cart = { ...previous }; delete state.cart[button.dataset.remove];
    if (!persist('cart')) { state.cart = previous; return; }
    render(); toast('Книгу видалено з кошика');
  }
  if (button.dataset.qtyStep) {
    refreshInventory();
    const id = button.dataset.qtyStep;
    changeQuantity(id, state.cart[id] + Number(button.dataset.step), `[data-qty-step="${id}"][data-step="${button.dataset.step}"]`);
  }
});
document.addEventListener('change', event => {
  if (event.target.matches('[data-profile-autofill]')) event.target.dataset.profileDirty = 'true';
  if (event.target.dataset.qty) changeQuantity(event.target.dataset.qty, event.target.value, `[data-qty="${event.target.dataset.qty}"]`);
  if (event.target.id === 'product-quantity') { refreshInventory(); syncPurchaseControls(); badge(); }
});
document.addEventListener('input', event => {
  if (event.target.matches('[data-profile-autofill]')) event.target.dataset.profileDirty = 'true';
});
window.addEventListener('storage', event => {
  if (event.key === 'lit-theme') { document.documentElement.dataset.theme = event.newValue === 'dark' ? 'dark' : 'light'; syncTheme(); }
  if (event.key === 'lit-session') {
    const previousSession = state.session;
    const session = storage.get('session', null); state.session = accounts.some(a => a.id === session) ? session : null;
    buyerProfile = readBuyerProfile();
    const changesCheckoutAccess = page === 'checkout' && (previousSession === 'admin' || state.session === 'admin');
    if (page === 'admin' || page === 'account' || changesCheckoutAccess) render(); else syncProfileUI();
  }
  if (event.key === 'lit-buyer-profile') refreshBuyerProfile();
  if (['lit-overrides', 'lit-cart', 'lit-orders'].includes(event.key) && books.length) {
    refreshInventory();
    if (page === 'product') { syncPurchaseControls(); badge(); }
    else render();
  }
});
shell();
fetch('data/books.json').then(response => { if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`); return response.json(); }).then(data => {
  if (!Array.isArray(data) || !data.length) throw new Error('The catalog is empty or invalid.');
  baseBooks = data.map(item => {
    const stock = validStock(item.stock) ? item.stock : item.available ? DEFAULT_STOCK : 0;
    return { ...item, stock, available: stock > 0 };
  });
  books = baseBooks.map(item => ({ ...item }));
  refreshInventory();
  state.fav = state.fav.filter(id => book(id));
  for (const item of books) state.reviews[item.id] = bookReviews(item);
  $('#suggest').innerHTML = [...new Set(books.flatMap(item => [item.title, item.author]))].map(value => `<option value="${esc(value)}"></option>`).join('');
  render();
}).catch(error => {
  console.error(error);
  app.innerHTML = `<div class="wrap section">${emptyState('Каталог поки недоступний', 'Запустіть сайт через локальний сервер або Docker, а потім оновіть сторінку.', 'info', '<button class="btn" type="button" id="retry-load">Спробувати ще раз</button>')}</div>`;
  $('#retry-load').addEventListener('click', () => location.reload());
});
