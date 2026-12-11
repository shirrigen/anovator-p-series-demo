/* P-series v2. Figma 432:8193 / 432:8524. The shared v25 stage is owned by the host. */
(() => {
  'use strict';
  const scriptURL = document.currentScript.src;
  const asset = id => new URL('assets/' + id + '.svg', scriptURL).href;
  const catalog = [
    ['body', 'Body composition', 'Body comp.', true, [['Body fat', '25.7', '%'], ['Muscle', '40.0', '%'], ['Weight', '65.8', 'kg'], ['Visceral fat', '7.0', '']]],
    ['bp', 'Blood pressure', 'Pressure', true, [['Systolic', 142, 'mmHg'], ['Diastolic', 91, 'mmHg']]],
    ['oxygen', 'Oxygen & pulse', 'Oxygen', true, [['SpO₂', 93, '%'], ['Pulse rate', 72, 'bpm']]],
    ['posture', 'Posture & dimensions', 'Posture', true, [['Waist', 81.5, 'cm'], ['Hip', 94.2, 'cm']]],
    ['shoulder', 'Shoulder mobility', 'Shoulder', false, []],
    ['lung', 'Vital capacity', 'Lung cap.', false, []],
    ['grip', 'Grip strength', 'Grip', true, [['Left hand', 28.4, 'kg'], ['Right hand', 27.1, 'kg']]],
    ['balance', 'Balance', 'Balance', false, []],
    ['agility', 'Reaction time', 'Reaction', true, [['Reaction time', 534, 'ms'], ['Responses', 5, '']]],
    ['pushups', 'Push-ups', 'Push-ups', false, []],
    ['jump', 'Leg power', 'Leg power', false, []]
  ];
  // Centres and actual ink sizes of the eleven VI pictograms on the revised board.
  const slots = [
    [39.5, 444.5, 15, 29, 470], [97, 444, 30, 22, 469], [153, 444.5, 30, 13, 469],
    [207, 445.5, 8, 29, 469], [263, 444.5, 26, 29, 469], [321, 443.5, 30, 27, 470],
    [70, 524.5, 28, 29, 549], [125.5, 524.5, 27, 29, 549], [180, 524.5, 30, 29, 548],
    [235, 524, 30, 12, 549], [290.5, 524.5, 27, 29, 549]
  ];
  const artwork = new Set(['25.7', '40.0', '65.8', '7.0']);
  const chevron = '<svg aria-hidden="true" viewBox="0 0 16 16" fill="none"><path d="m5.5 2.5 5.5 5.5-5.5 5.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const arrow = '<svg aria-hidden="true" viewBox="0 0 16 16" fill="none"><path d="M3 8h9m-4-4 4 4-4 4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function el(tag, cls, label) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (label != null) node.textContent = label;
    return node;
  }
  function image(id, cls) {
    const node = el('img', cls);
    node.src = asset(id);
    node.alt = '';
    node.draggable = false;
    return node;
  }
  function button(cls, label) {
    const node = el('button', cls);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    return node;
  }
  function mount(container, options = {}) {
    const motion = Boolean(options.motionProjects?.size);
    const given = new Map((options.projects || []).map(p => [p.id, p]));
    const projects = catalog.map(([id, name, short, recorded, values]) => {
      const p = given.get(id) || {};
      const isRecorded = p.recorded ?? recorded;
      const fields = p.fields ?? (isRecorded ? values.map(([label, value, unit]) => ({label, value, unit})) : []);
      return {...p, id, name: p.name || name, short: p.short || short, recorded: isRecorded, readable: p.readable ?? isRecorded, fields};
    });
    const byId = new Map(projects.map(p => [p.id, p]));
    const opensMeasurement = id => options.motionProjects?.has(id) && !(id === 'bp' && options.onBrowsePressure);
    const measurementLabel = p => (p.cardOpensResult ? 'View result · ' : opensMeasurement(p.id) ? 'Start ' : 'Prepare ') + p.name;
    let selected = byId.has(options.project) ? options.project : 'body';
    let phase = 'home';
    const backdrop = el('div', 'ch-backdrop');
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.append(el('div', 'ch-vi'));
    container.parentNode.insertBefore(backdrop, container.parentNode.firstChild);
    const screen = el('section', 'ch-home');
    screen.lang = 'en';
    screen.setAttribute('aria-label', 'Measurement home');
    container.append(screen);
    const shade = el('div', 'ch-shade');
    shade.setAttribute('aria-hidden', 'true');
    const header = el('header', 'ch-header');
    const logo = image('logo', 'ch-brand');
    logo.alt = 'ANOVATOR';
    const settings = button('ch-settings', 'Settings');
    settings.append(image('settings'));
    const wifi = image('wifi', 'ch-wifi');
    wifi.alt = 'Wi-Fi connected';
    header.append(logo, settings, wifi);
    const overview = el('section', 'ch-overview');
    overview.setAttribute('aria-label', 'Current overview');
    const kicker = el('div', 'ch-kicker', 'Measurements');
    const title = el('h1', 'ch-title');
    title.setAttribute('aria-live', 'polite');
    const fields = el('dl', 'ch-fields');
    const cta = button('ch-action', 'View result');
    const ctaText = el('span');
    const ctaIcon = el('i');
    ctaIcon.innerHTML = arrow;
    cta.append(ctaText, ctaIcon);
    const summary = motion ? el('div', 'ch-summary') : null;
    if (summary) {
      summary.append(kicker, title, cta);
      summary.append(el('div','ch-ratings'));
      overview.append(summary, fields);
    } else {
      overview.append(kicker, title, fields, cta);
    }
    const tests = el('section', 'ch-tests');
    tests.setAttribute('aria-label', 'All tests');
    const count = el('span', 'ch-count');
    const updateCount = () => { count.textContent = projects.filter(p => p.recorded).length + ' / ' + projects.length + ' recorded'; };
    updateCount();
    tests.append(el('h2', 'ch-all-title', 'All tests'), count);
    const grid = el('nav', 'ch-grid');
    grid.setAttribute('aria-label', options.motionProjects?.size ? 'Open a measurement' : 'Open measurement preparation');
    const cards = new Map();
    projects.forEach((p, i) => {
      const item = button('ch-project', measurementLabel(p));
      item.dataset.measure = p.id;
      const [x, y, width, height, labelY] = slots[i];
      const top = i < 6 ? 414 : 495;
      item.style.left = x + 'px';
      item.style.top = (top - 383) + 'px';
      const icon = image(p.id, 'ch-glyph');
      icon.style.cssText = 'width:' + width + 'px;height:' + height + 'px;top:' + (y - height / 2 - top) + 'px';
      const label = el('span', 'ch-project-name', p.short);
      label.style.top = (labelY - top) + 'px';
      item.append(icon, label);
      item.addEventListener('click', () => { if (phase === 'home' && !browsePressure(p.id, item)) options.onMeasure?.(p.id); });
      cards.set(p.id, item);
      grid.append(item);
    });
    tests.append(grid);
    const nav = el('nav', 'ch-nav');
    nav.setAttribute('aria-label', 'Browse project overviews');
    const prev = button('ch-prev', 'Previous overview');
    const next = button('ch-next', 'Next overview');
    prev.innerHTML = next.innerHTML = chevron;
    const tabs = el('div', 'ch-tabs');
    nav.append(prev, tabs, next);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const ink = el('i', 'ch-nav-marker');
    ink.setAttribute('aria-hidden', 'true');
    nav.append(ink);
    if (motion) screen.dataset.motionNavigation = '';
    let fieldKey = '';
    let oldTitle = null;
    const running = new Set();
    function animatePart(node, keys, timing, finish) {
      const animation = node.animate(keys, timing);
      running.add(animation);
      animation.onfinish = () => {
        running.delete(animation);
        finish?.();
      };
    }
    function clearSwitch() {
      for (const animation of running) animation.cancel();
      running.clear();
      oldTitle?.remove();
      oldTitle = null;
    }
    function preferenceChanged() { if (reduced.matches) clearSwitch(); }
    if (motion) reduced.addEventListener('change', preferenceChanged);
    function sendTitleOut(direction) {
      const style = getComputedStyle(title);
      const opacity = Number(style.opacity);
      const transform = style.transform;
      clearSwitch();
      if (opacity < .06) return;
      const copy = el('div', 'ch-old-title', title.textContent);
      copy.setAttribute('aria-hidden', 'true');
      for (const prop of ['width','font','letterSpacing','textWrap','color']) {
        copy.style[prop] = style[prop];
      }
      // Freeze the outgoing label at its old position as the new group recentres.
      copy.style.left = (summary.offsetLeft + title.offsetLeft) + 'px';
      copy.style.top = (summary.offsetTop + title.offsetTop) + 'px';
      overview.append(copy);
      oldTitle = copy;
      animatePart(copy, [
        {opacity, transform},
        {opacity:0, transform:'translateX(' + -direction * 6 + 'px)'}
      ], {duration:90, easing:'ease-in', fill:'both'}, () => {
        copy.remove();
        if (oldTitle === copy) oldTitle = null;
      });
    }
    function arrive(node, x, y, duration, delay) {
      animatePart(node, [
        {opacity:0, transform:'translate(' + x + 'px,' + y + 'px)'},
        {opacity:1, transform:'translate(0,0)'}
      ], {duration, delay, easing:'cubic-bezier(.22,.72,.22,1)', fill:'backwards'});
    }
    screen.append(shade, header, overview, tests, nav);
    function markerStop(tab) { return (tabs.offsetLeft + tab.offsetLeft) + 'px'; }
    function browsePressure(id, trigger) {
      if (id !== 'bp' || !motion || !options.onBrowsePressure) return false;
      const pressure = tabs.querySelector('[data-overview="bp"]');
      screen.toggleAttribute('data-cuff-marker', Boolean(pressure));
      if (pressure) screen.style.setProperty('--cuff-stop', markerStop(pressure));
      options.onBrowsePressure(trigger);
      return true;
    }
    function select(id) {
      if (phase !== 'home' || id === selected || !setOverview(id)) return;
      options.onSelect?.(id);
    }
    function step(by) {
      const index = projects.findIndex(p => p.id === selected);
      select(projects[(index + by + projects.length) % projects.length].id);
    }
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    tabs.addEventListener('click', event => {
      const tab = event.target.closest('[data-overview]');
      if (phase === 'home' && tab && !browsePressure(tab.dataset.overview, tab)) select(tab.dataset.overview);
    });
    nav.addEventListener('keydown', event => {
      if (phase !== 'home' || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
      if (phase === 'home') tabs.querySelector('[aria-current]')?.focus({preventScroll:true});
    });
    settings.addEventListener('click', () => { if (phase === 'home') options.onSettings?.(); });
    cta.addEventListener('click', () => {
      if (phase !== 'home') return;
      if (byId.get(selected).readable) options.onResult?.(selected);
      else if (!browsePressure(selected, cta)) options.onMeasure?.(selected);
    });
    function setOverview(id) {
      const p = byId.get(id);
      if (!p) return false;
      const idx = projects.indexOf(p);
      const oldIndex = projects.indexOf(byId.get(selected));
      const forward = (idx - oldIndex + projects.length) % projects.length;
      const direction = forward <= projects.length / 2 ? 1 : -1;
      const switchUI = motion && phase === 'home' && selected !== id && !reduced.matches;
      if (switchUI) sendTitleOut(direction);
      selected = id;
      screen.dataset.overview = id;
      screen.toggleAttribute('data-motion-overview',Boolean(options.motionProjects?.has(id)));
      if (title.textContent !== p.name) title.textContent = p.name;
      const visibleFields = (p.fields || []).filter(f => f.value != null && f.value !== '').slice(0, 4);
      const key = JSON.stringify([id, p.readable, p.status, visibleFields.map(f => [f.label,f.value,f.unit]),p.ratings]);
      if (fieldKey !== key) {
        fieldKey = key;
        fields.replaceChildren();
        if (p.readable) for (const field of visibleFields) {
          const group = el('div', 'ch-field');
          if (field.id) group.dataset.fieldId = field.id;
          const term = el('dt', '', field.label);
          const row = el('dd');
          const value = id === 'body' && Number.isFinite(Number(field.value)) ? Number(field.value).toFixed(1) : String(field.value);
          const digits = el('strong', 'ch-digits', value);
          if (id === 'body' && artwork.has(value)) {
            const outline = image('score-' + value.replace('.', '-'), 'ch-score-outline');
            digits.classList.add('ch-outlined');
            digits.append(outline);
          }
          row.append(digits);
          if (field.unit) row.append(el('small', '', field.unit === '次' ? '' : field.unit));
          group.append(term, row);
          fields.append(group);
        }
        else {
          const group = el('div', 'ch-empty');
          group.append(el('dt', '', 'Status'), el('dd', '', p.status || 'Not measured'));
          fields.append(group);
        }
        if(summary)ResultRating.overview(summary,fields,id,p.readable?p.ratings||[]:[]);
      }
      const ctaLabel = p.readable ? 'View result' : opensMeasurement(id) ? 'Start test' : 'Prepare test';
      if (ctaText.textContent !== ctaLabel) ctaText.textContent = ctaLabel;
      cta.setAttribute('aria-label', ctaLabel + ' · ' + p.name);
      for (const [key, card] of cards) card.classList.toggle('ch-shown', key === selected);
      const from = Math.min(Math.floor(idx / 3) * 3, projects.length - 3);
      const visible = projects.slice(from, from + 3);
      const turnsPage = tabs.firstChild?.dataset.overview !== visible[0].id;
      if (turnsPage) {
        const focused = tabs.contains(document.activeElement);
        tabs.replaceChildren(...visible.map(item => {
          const tab = button('ch-tab', item.name + ' overview');
          tab.dataset.overview = item.id;
          return tab;
        }));
        if (focused) tabs.querySelector('[data-overview="' + id + '"]')?.focus({preventScroll:true});
      }
      Array.from(tabs.children).forEach((tab, index) => {
        const item = visible[index];
        tab.setAttribute('aria-label', item.name + ' overview');
        if (tab.textContent !== item.short) tab.textContent = item.short;
        if (item.id === id) tab.setAttribute('aria-current', 'true');
        else tab.removeAttribute('aria-current');
      });
      nav.style.setProperty('--marker-x', markerStop(tabs.querySelector('[aria-current]')));
      if (switchUI && turnsPage) for (const item of tabs.children) arrive(item, direction * 6, 0, 180, 35);
      if (switchUI) {
        arrive(title, direction * 9, 0, 280, 102);
        Array.from(fields.children).forEach((field,i) => arrive(field, 0, 6, 260, 125 + i * 28));
      }
      return true;
    }
    function setVariant(variant) {
      screen.dataset.variant = backdrop.dataset.variant = variant === 'plane' ? 'plane' : 'arc';
    }
    function updateProjects(updates) {
      for (const patch of updates || []) {
        const p = byId.get(patch.id);
        if (!p) continue;
        Object.assign(p, patch);
        const card = cards.get(p.id);
        card.setAttribute('aria-label', measurementLabel(p));
        card.querySelector('.ch-project-name').textContent = p.short;
      }
      updateCount();
      setOverview(selected);
    }
    function setPhase(nextPhase) {
      if (!['home','leaving','away','returning'].includes(nextPhase)) return;
      phase = nextPhase;
      if (motion && nextPhase !== 'home') clearSwitch();
      screen.dataset.phase = backdrop.dataset.phase = nextPhase;
      screen.inert = nextPhase !== 'home';
      container.style.pointerEvents = nextPhase === 'home' ? '' : 'none';
      if (screen.inert && screen.contains(document.activeElement)) document.activeElement.blur();
    }
    setVariant(options.variant);
    setOverview(selected);
    setPhase('home');
    return {setOverview, setVariant, setPhase, updateProjects, focusProject(id) { if (phase === 'home') cards.get(id)?.focus({preventScroll:true}); },
      destroy() {
        if (motion) reduced.removeEventListener('change', preferenceChanged);
        clearSwitch();
        backdrop.remove(); screen.remove(); container.style.pointerEvents = '';
      }};
  }
  window.ContinuityHome = {mount};
})();
