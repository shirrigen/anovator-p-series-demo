(function (root) {
  'use strict';

  const assets = 'assets/home-grid-figma/';
  const stills = 'assets/home-camera-static-v01/';
  const labels = {
    body: 'Body comp', bp: 'Pressure', oxygen: 'Oxygen', posture: 'Posture',
    shoulder: 'Shoulder', lung: 'Lung cap', grip: 'Grip', balance: 'Balance',
    agility: 'Reaction', pushups: 'Push-ups', jump: 'Leg power'
  };
  const order = Object.keys(labels);
  const mutedSource = new Set(['shoulder', 'lung', 'balance', 'pushups', 'jump']);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]
  ));
  const payload = value => esc(JSON.stringify(value));
  const image = (file, className = '') => `<img class="${className}" src="${assets + file}" alt="" draggable="false">`;
  const artwork = id => id === 'body' ? assets + 'mo-body.png' : stills + id + '.png';

  function overviewTabs(projects, selected) {
    const index = projects.findIndex(project => project.id === selected);
    const start = Math.min(Math.floor(Math.max(index, 0) / 3) * 3, Math.max(projects.length - 3, 0));
    return projects.slice(start, start + 3).map(({ id, name }) =>
      `<button type="button" class="grid-home-tab" data-action="grid-home-overview" data-overview-id="${id}"
        data-payload="${payload({ id })}" aria-label="Overview · ${esc(name)}"
        aria-pressed="${id === selected}">${labels[id]}${id === 'body' ? '.' : ''}</button>`
    ).join('');
  }

  function overview({ id, name, fields, readable }) {
    const readings = fields.map(({ label, value, unit }) => `<div class="grid-home-field">
      <dt>${esc(label)}</dt><dd><strong>${esc(value ?? '--')}</strong><small>${esc(unit)}</small></dd>
    </div>`).join('');
    const action = readable ? 'View Result' : 'Prepare';
    const entry = `<button type="button" class="grid-home-result${readable ? '' : ' grid-home-prepare'}" data-action="open-direct-project"
      data-payload="${payload({ id })}">${action}${image('result-chevron.svg')}</button>`;
    return `<h1>${esc(name)}</h1><dl class="grid-home-fields${fields.length > 1 ? ' grid-home-two-fields' : ''}">${readings}</dl>${entry}`;
  }

  function tile({ id, name, recorded, readable, status, flag }) {
    const muted = mutedSource.has(id);
    const file = recorded && muted ? `${id}-recorded.svg` : `${id}.svg`;
    const glyphClass = 'grid-home-glyph' + (!recorded && !muted ? ' grid-home-glyph-muted' : '');
    const badge = recorded && (flag === 'high' || flag === 'low')
      ? image(`flag-${flag}.svg`, 'grid-home-flag') : '';
    const action = readable ? 'View result' : 'Prepare';
    return `<button type="button" class="grid-home-project" data-action="open-direct-project"
      data-home-grid-project="${id}" data-payload="${payload({ id })}"
      aria-label="${esc([name, status, badge ? 'Flagged result' : '', action].filter(Boolean).join(' · '))}">
      <span class="grid-home-icon" aria-hidden="true">${image(file, glyphClass)}${badge}</span>
      <span class="grid-home-project-label">${labels[id]}</span>
    </button>`;
  }

  function render(model, camera) {
    const { projects, selected, network } = model;
    const rows = [];
    for (let start = 0; start < projects.length; start += 4) {
      rows.push(`<div class="grid-home-row">${projects.slice(start, start + 4).map(tile).join('')}</div>`);
    }
    const done = projects.filter(project => project.recorded).length;
    const online = network === 'online';
    const arrow = (step, caption, file) => `<button type="button" class="grid-home-arrow"
      data-action="grid-home-overview" data-payload="${payload({ step })}"
      aria-label="${caption}"${projects.length < 2 ? ' disabled' : ''}>${image(file)}</button>`;
    return `<div class="device grid-home-device"><main class="grid-home-layout" lang="en" aria-label="Measurement home">
      <div class="grid-home-art" data-project="${selected.id}" aria-hidden="true">
        <img class="grid-home-fallback" src="${artwork(selected.id)}" alt="">${camera}
      </div>
      <div class="grid-home-light" aria-hidden="true"></div>
      <header class="grid-home-services" aria-label="Brand and device services">
        <button type="button" data-action="settings" aria-label="Settings">${image('settings.svg')}</button>
        <img src="${assets}logo.svg" alt="ANOVATOR">
        <span class="grid-home-wifi${online ? '' : ' is-offline'}" role="img" aria-label="${online ? 'Wi-Fi connected' : 'Wi-Fi offline'}">
          ${image('wifi.svg')}${online ? '' : '<small>Offline</small>'}
        </span>
      </header>
      <nav class="grid-home-overview-nav" aria-label="Project overviews">
        ${arrow(-1, 'Previous overview', 'previous-overview.svg')}
        <div class="grid-home-tabs">${overviewTabs(projects, selected.id)}</div>
        ${arrow(1, 'Next overview', 'next-overview.svg')}
      </nav>
      <section class="grid-home-summary" aria-live="polite">${overview(selected)}</section>
      <nav class="grid-home-projects" aria-label="Measurement projects · ${done} of ${projects.length} recorded">${rows.join('')}</nav>
      <footer class="grid-home-footer">
        ${image('exit-arc.svg', 'grid-home-exit-arc')}
        <button type="button" data-action="project-end">Exit</button>
      </footer>
    </main></div>`;
  }

  function update(device, model) {
    const { id } = model.selected;
    const tabs = device.querySelector('.grid-home-tabs');
    const summary = device.querySelector('.grid-home-summary');
    const art = device.querySelector('.grid-home-art');
    const camera = art.querySelector('[data-home-camera]');
    const restoreFocus = tabs.contains(document.activeElement);
    tabs.innerHTML = overviewTabs(model.projects, id);
    summary.innerHTML = overview(model.selected);
    art.dataset.project = id;
    art.querySelector('.grid-home-fallback').src = artwork(id);
    if (camera) camera.dataset.homeCamera = id;
    if (restoreFocus) tabs.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    if (!root.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      summary.getAnimations().forEach(animation => animation.cancel());
      summary.animate([{ opacity: .45 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    }
  }

  root.ANOVATOR_GRID_HOME = { order, render, update };
})(window);
