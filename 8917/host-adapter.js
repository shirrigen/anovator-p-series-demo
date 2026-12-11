/* Adapter for the G01 review host. The prototype owns all session data. */
(() => {
  'use strict';
  const original = window.ANOVATOR_GRID_HOME;
  if (!original) return;
  let currentModel;
  const requested = new URLSearchParams(location.search);
  let pendingIntent = ['select', 'open', 'result'].some(key => requested.has(key));
  function consumeIntent() {
    if (!pendingIntent) return false;
    pendingIntent = false;
    const url = new URL(location.href);
    for (const key of ['select', 'open', 'result']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
    return true;
  }
  // A link cannot interrupt a restored acquisition or spring into action
  // later, after the operator has returned from another active screen.
  document.addEventListener('DOMContentLoaded', () => {
    if (!document.querySelector('atlas-device-home')) consumeIntent();
  }, { once:true });

  // Use the result's percentage field for Muscle; the record also contains mass in kg.
  const bodySummary = [
    ['fat', 'Body fat', '%'], ['musclePercent', 'Muscle', '%'],
    ['weight', 'Weight', 'kg'], ['visceral', 'Visceral fat', '']
  ];

  function bodyFields(state, readable) {
    const record = state?.results?.body;
    const current = readable && state?.user && record && record.participantId === state.user.id && !record.needsReview;
    return bodySummary.map(([id, label, unit]) => {
      const row = current && record.values?.find(row => row.id === id && !row.pending && row.value != null);
      return {label, unit, value:row ? row.value : null};
    });
  }

  function enrich(model) {
    const state = window.ANOVATOR_REVIEW?.getState();
    const needsBody = state && !window.ANOVATOR_ENGINE.mandatoryReady(state);
    const projects = model.projects.map(project => ({
      ...project,
      locked: !!needsBody && project.id !== 'body' && !project.readable
    }));
    const selected = { ...projects.find(project => project.id === model.selected.id), ...model.selected };
    if (selected.id === 'body') selected.fields = bodyFields(state, selected.readable);
    return { ...model, projects, selected };
  }

  class AtlasDeviceHome extends HTMLElement {
    connectedCallback() {
      // The G01 shell writes a complete device with innerHTML, then resizes it.
      // Mount after that transaction so CSS, the app and its delegates exist.
      queueMicrotask(() => {
        if (!this.isConnected || this.view) return;
        this.region = document.createElement('div');
        this.region.style.cssText = 'width:100%;height:100%;position:relative';
        this.append(this.region);
        this.relay = document.createElement('button');
        this.relay.type = 'button';
        this.relay.hidden = true;
        this.append(this.relay);
        const select = id => this.dispatchAction('grid-home-overview', { id });
        const measure = id => {
          const state = window.ANOVATOR_REVIEW.getState();
          if (!this.isConnected || !currentModel.projects.some(p => p.id === id) ||
              !state.user || !state.consent || state.acq || state.stop ||
              state.privacyLocked || state.selectedHistory || state.assessmentClosing) return;
          const target = window.ANOVATOR_ENGINE.mandatoryReady(state) ? id : 'body';
          if (state.results[target]?.participantId === state.user.id) {
            this.dispatchAction('retest', { id:target, returnRoute:'result/' + target });
          } else {
            this.dispatchAction('open-direct-project', { id:target });
          }
        };
        const result = id => {
          if (currentModel.projects.some(p => p.id === id && p.readable)) {
            this.dispatchAction('view-completed', { id, direct:true });
          }
        };
        this.view = window.AtlasHome.mount(this.region, {
          model: enrich(currentModel),
          onSelect: select, onMeasure: measure, onResult: result,
          onSettings: () => this.dispatchAction('settings')
        });
        if (consumeIntent()) {
          if (requested.has('select')) select(requested.get('select'));
          if (requested.has('open')) measure(requested.get('open'));
          else if (requested.has('result')) result(requested.get('result'));
        }
      });
    }
    dispatchAction(action, payload = {}) {
      if (!this.isConnected) return;
      // The host delegates at document level. A light-DOM proxy preserves its
      // native event path while the visible UI lives inside a shadow root.
      this.relay.dataset.action = action;
      this.relay.dataset.payload = JSON.stringify(payload);
      this.relay.click();
    }
    disconnectedCallback() {
      this.view?.destroy();
      this.view = null;
    }
  }
  customElements.define('atlas-device-home', AtlasDeviceHome);
  window.ANOVATOR_GRID_HOME = {
    order: original.order,
    render(model) {
      currentModel = model;
      return '<div class="device grid-home-device"><atlas-device-home class="grid-home-layout" style="display:block"></atlas-device-home></div>';
    },
    update(element, model) {
      currentModel = model;
      element?.view?.update(enrich(model));
    }
  };
})();
