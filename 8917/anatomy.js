/* Shoulder v25. Each transparent plate is framed in its own physical camera. */
(() => {
  'use strict';
  const base = document.currentScript.src || document.baseURI;
  const projects = ['body','bp','oxygen','posture','shoulder','lung','grip','balance','agility','pushups','jump'];
  const cache = new Map();

  function plate(id) {
    if (!cache.has(id)) {
      const image = new Image();
      const ready = new Promise((resolve, reject) => {
        image.onload = () => resolve(image);
        image.onerror = () => {
          cache.delete(id);
          reject(new Error('Missing shoulder v25 portrait: ' + id));
        };
        image.src = window.AtlasInlinePortraits?.[id] || new URL('portraits/' + id + '.webp', base).href;
      });
      cache.set(id, ready);
    }
    return cache.get(id);
  }

  function mount(canvas) {
    const painter = canvas.getContext('2d', {alpha:true});
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let selected, generation = 0, frame = 0, destroyed = false;
    let visible, transition;

    function paint(image, zoom = 1, alpha = 1) {
      painter.setTransform(canvas.width / 360, 0, 0, canvas.height / 376, 0, 0);
      painter.clearRect(0, 0, 360, 376);
      painter.imageSmoothingEnabled = true;
      painter.imageSmoothingQuality = 'high';
      painter.globalAlpha = alpha;
      // Hold the actor near the centre of the poster during the camera cut.
      painter.drawImage(image, 188 * (1 - zoom), 173 * (1 - zoom), 360 * zoom, 376 * zoom);
      painter.globalAlpha = 1;
      visible = {image, zoom, alpha};
    }

    function settle(id, image) {
      transition = null;
      paint(image);
      canvas.dataset.anatomyMode = id;
      canvas.dataset.anatomyPainted = 'true';
      const index = projects.indexOf(id);
      const next = projects[(index + 1) % projects.length];
      const previous = projects[(index + projects.length - 1) % projects.length];
      for (const neighbor of [next, previous]) plate(neighbor).catch(() => {});
    }

    function tick(now) {
      if (!transition || destroyed) return;
      const {id, image, from, start} = transition;
      const elapsed = Math.max(0, now - start);
      if (elapsed >= 345 || motion.matches) {
        settle(id, image);
        return;
      }
      // Cut on movement. Only one silhouette is visible, including between opposite views.
      if (elapsed < 85) {
        const t = elapsed / 85;
        paint(from.image, from.zoom + .012 * t, from.alpha * (1 - .42 * t));
      } else {
        const remaining = (345 - elapsed) / 260;
        paint(image, 1 + .037 * remaining ** 3, 1 - .42 * remaining ** 3);
      }
      frame = requestAnimationFrame(tick);
    }

    function resize() {
      const dpr = Math.min(3, Math.max(1, devicePixelRatio || 1));
      const w = Math.round((canvas.clientWidth || 360) * dpr);
      const h = Math.round((canvas.clientHeight || 376) * dpr);
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w;
      canvas.height = h;
      if (visible) paint(visible.image, visible.zoom, visible.alpha);
    }

    function setMode(id) {
      if (!projects.includes(id)) id = 'body';
      if (destroyed || id === selected) return;
      const token = ++generation;
      selected = id;
      cancelAnimationFrame(frame);
      transition = null;
      canvas.dataset.anatomyPainted = 'false';
      plate(id).then(image => {
        if (destroyed || token !== generation) return;
        if (!visible || motion.matches) settle(id, image);
        else {
          transition = {id, image, from:visible, start:performance.now()};
          frame = requestAnimationFrame(tick);
        }
      }).catch(() => {
        if (!destroyed && token === generation) {
          canvas.dataset.anatomyPainted = 'error';
          selected = null;
        }
      });
    }

    function onMotionChange() {
      if (motion.matches && transition) {
        cancelAnimationFrame(frame);
        settle(transition.id, transition.image);
      }
    }

    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    motion.addEventListener?.('change', onMotionChange);
    canvas.dataset.anatomySource = 'shoulder-v25';
    resize();
    return {setMode, destroy() {
      destroyed = true;
      generation++;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      motion.removeEventListener?.('change', onMotionChange);
      visible = transition = null;
    }};
  }
  window.AnovaAnatomy = Object.freeze({mount});
})();
