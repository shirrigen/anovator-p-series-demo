(() => {
  const device = document.querySelector('#device');
  const layer = document.createElement('div');
  layer.className = 'measurement-finish';
  layer.hidden = true;
  layer.setAttribute('aria-hidden', 'true');
  const bloom = document.createElement('div');
  bloom.className = 'finish-bloom';
  const rim = document.createElement('div');
  rim.className = 'finish-rim';
  layer.append(bloom, rim);
  device.append(layer);
  const status = document.createElement('span');
  status.className = 'finish-announcement';
  status.setAttribute('role', 'status');
  device.append(status);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const seen = new Set();
  let active;
  function settle(finished) {
    if (!active) return;
    const {tracks, resolve, detail} = active;
    active = null;
    layer.hidden = true;
    tracks.forEach(track => track.cancel());
    status.textContent = '';
    device.dispatchEvent(new CustomEvent('measurement-finish-ended', {detail:{...detail,finished}}));
    resolve(finished);
  }
  const cancel = () => settle(false);
  function play(project, receipt) {
    if (!project || receipt == null) return Promise.resolve(false);
    const id = typeof receipt === 'object' ? receipt.revision ?? receipt.acqId ?? receipt.at : receipt;
    const key=JSON.stringify([project,receipt.participantId||'',id,receipt.at||'']);
    if (id == null || !String(id) || seen.has(key)) return Promise.resolve(false);
    seen.add(key);
    cancel();
    layer.hidden = false;
    layer.dataset.project = project;
    status.textContent = 'Measurement complete';
    const duration = reduced.matches ? 300 : 890;
    // Both reflections decay on the acquisition screen before navigation resumes.
    const light = (node, frames) => node.animate(frames, {duration, easing:'linear', fill:'both'});
    const tracks = reduced.matches ? [light(rim, [{opacity:0}, {opacity:.42,offset:.3}, {opacity:0}])] : [
      light(bloom, [{opacity:0},{opacity:.68,offset:.14},{opacity:.94,offset:.30},{opacity:.43,offset:.56},{opacity:.10,offset:.80},{opacity:0}]),
      light(rim, [{opacity:0},{opacity:.16,offset:.10},{opacity:.98,offset:.25},{opacity:.58,offset:.48},{opacity:0}])
    ];
    const detail={project,id,duration};
    return new Promise(resolve=>{
      const run=active={tracks,resolve,detail};
      if(document.hidden)tracks.forEach(track=>track.pause());
      device.dispatchEvent(new CustomEvent('measurement-finish',{detail}));
      Promise.allSettled(tracks.map(track=>track.finished)).then(()=>{if(active===run)settle(true);});
    });
  }
  document.addEventListener('visibilitychange',()=>active?.tracks.forEach(track=>document.hidden?track.pause():track.play()));
  reduced.addEventListener('change',()=>{if(reduced.matches)settle(true);});
  addEventListener('pagehide',cancel);
  window.MeasurementFinish = {play,cancel};
})();
