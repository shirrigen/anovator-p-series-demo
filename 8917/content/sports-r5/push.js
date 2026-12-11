const asset = name => new URL('push-' + name + '.webp', import.meta.url).href;
const mounted = new WeakMap();
const phases = new Set(['ready', 'position', 'repeating', 'lost', 'release', 'result']);

function picture(name, className, alt = '') {
  return '<img class="' + className + '" src="' + asset(name) + '" alt="' + alt + '" draggable="false">';
}

function pose(variant, state, instruction, alt) {
  return '<figure class="pu5-pose pu5-' + state + '">' +
    picture(variant + '-' + state, 'pu5-model', alt) + '<figcaption>' + instruction + '</figcaption></figure>';
}

function title(heading, subtitle = '') {
  return '<header class="pu5-title"><h1>' + heading + '</h1>' +
    (subtitle ? '<p>' + subtitle + '</p>' : '') + '</header>';
}

function reps(count) {
  if (!Number.isInteger(count) || count < 0) return '';
  return '<div class="pu5-reps"><span>Valid reps</span><strong>' + count + '</strong></div>';
}

function panelContent(view, variant, count, sample) {
  if (view === 'ready') {
    return title('Push-ups', 'Movement guide') +
      pose(variant, 'high', 'Arms straight. Keep your body in one line.', 'High plank, seen from the side') +
      pose(variant, 'low', 'Bend your elbows, then press back up.', 'Lowered push-up, seen from a front-side angle');
  }
  if (view === 'position') {
    return '<div class="pu5-camera-room"></div>' + picture('marker', 'pu5-marker') +
      picture('setup-figure', 'pu5-setup', 'Side-on starting position inside the floor markers') +
      title('Set up side-on', 'Place your hands and feet inside the markers.') + '<p class="pu5-source">Simulated camera</p>';
  }
  if (view === 'result') {
    return title('Test complete', 'Push-ups') + picture('result-surface', 'pu5-result-surface') +
      reps(count) + (sample ? '<p class="pu5-source">Demo result</p>' : '');
  }
  if (view === 'release') return title('You can relax now.', 'Saving valid reps…') + reps(count);
  const states = {
    cue: ['Ready', 'Start now.', 'counted'],
    measure: ['Measuring', '', 'measure'],
    counted: ['Rep counted', '', 'counted'],
    rejected: ['Rep did not count', 'Check your form before the next rep.', 'rejected'],
    lost: ['Move back into view', 'Keep your hands and feet visible.', 'lost'],
  };
  const [heading, subtitle, actor] = states[view];
  return picture(actor, 'pu5-tracking', 'Side view with wrist, elbow, shoulder, hip, knee and ankle markers') +
    title(heading, subtitle) + reps(count) + '<p class="pu5-source">Simulated camera</p>';
}

// This adapter reads the existing host events. Its feedback dwell changes only
// the displayed example, never the timer, a sample, a result or a threshold.
export function mountPush(doc, variant = 'arc') {
  if (!doc?.body) return;
  const existing = mounted.get(doc);
  if (existing) { existing.variant = variant; existing.sync(); return existing.dispose; }
  const win = doc.defaultView;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('push.css', import.meta.url).href;
  doc.head.append(link);
  let sampleKey = '', lastSignalAt = 0, timer = 0;
  const ctx = { variant, sync, dispose };
  const observer = new win.MutationObserver(sync);
  observer.observe(doc.body, { childList: true, subtree: true });
  mounted.set(doc, ctx);
  sync();
  return dispose;

  function sync() {
    const stage = doc.querySelector('.motion-stage[data-motion-test="pushups"]');
    const phase = stage?.dataset.motionPhase;
    if (!phases.has(phase)) {
      sampleKey = '';
      win.clearTimeout(timer);
      return;
    }
    const session = win.ANOVATOR_REVIEW?.getState();
    const motion = session?.acq?.motion;
    let view = phase;
    let count = motion?.id === 'pushups' ? motion.count : null;
    // The native result can refer to a selected historical record.
    // Read its actual displayed row, independently of the current acquisition.
    let sample = false;
    if (phase === 'result') {
      const native = stage.querySelector('.motion-readout strong')?.textContent;
      count = native && /^\d+$/.test(native) ? Number(native) : null;
      sample = /demo result/i.test(stage.querySelector('.motion-status')?.textContent || '');
    }
    if (phase === 'repeating' && motion?.id === 'pushups') {
      if (count == null && !motion.samples) count = 0;
      const key = [session.acq.id, motion.version, motion.samples, motion.note].join('/');
      if (sampleKey !== key) {
        sampleKey = key;
        lastSignalAt = win.performance.now();
        win.clearTimeout(timer);
        timer = win.setTimeout(sync, 855);
      }
      const feedback = win.performance.now() - lastSignalAt < 850;
      view = feedback ? (['counted','rejected'].includes(motion.note) ? motion.note : 'cue') : 'measure';
    } else {
      sampleKey = '';
      win.clearTimeout(timer);
      if (phase === 'repeating') view = 'measure';
    }
    const direction = ctx.variant === 'plane' ? 'plane' : 'arc';
    const stamp = [view, direction, count, sample].join('/');
    let panel = stage.querySelector(':scope > .pu5-panel');
    if (panel?.dataset.stamp === stamp) return;
    if (!panel) {
      panel = doc.createElement('div');
      panel.className = 'pu5-panel';
      stage.append(panel);
    }
    panel.dataset.pushView = view;
    panel.dataset.stamp = stamp;
    panel.innerHTML = panelContent(view, direction, count, sample);
    stage.classList.add('pu5-mounted');
  }

  function dispose() {
    win.clearTimeout(timer);
    observer.disconnect();
    doc.querySelectorAll('.pu5-panel').forEach(node => node.remove());
    doc.querySelectorAll('.pu5-mounted').forEach(node => node.classList.remove('pu5-mounted'));
    link.remove();
    mounted.delete(doc);
  }
}
