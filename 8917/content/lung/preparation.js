export function prepareSpirometer(device,actions){
  const scene=location.pathname.startsWith('/anovator-p-series-demo/8917/') && new URLSearchParams(location.search).get('results')==='scene';
  const panel=document.createElement('section');
  panel.className='lung-preparation';
  panel.tabIndex=-1;
  panel.setAttribute('aria-label','Vital capacity preparation');
  const header=window.createProjectHeader({title:'Vital capacity',onHome:actions.home,
    nextLabel:'End session',onNext:actions.end});
  panel.innerHTML=`
    <div class="lung-prep-copy">
      <h1>Fit a clean mouthpiece.</h1>
      <p class="lung-prep-hold">Hold the cup near your mouth.</p>
      <h2>At the cue</h2>
      <p>Breathe in fully. Bring the rim to your lips and blow out steadily until empty.</p>
    </div>
    <div class="lung-device-row">
      <div class="lung-device-status"></div>
      <button type="button" class="lung-connection-settings" aria-label="Open spirometer connection settings">Settings</button>
    </div>
    <footer class="rs-capture-footer" aria-label="Preparation actions">
      <button type="button"></button><button type="button" disabled></button>
    </footer>`;
  panel.prepend(header);
  const [back,primary]=panel.querySelectorAll('footer button');
  const status=panel.querySelector('.lung-device-status');
  const settings=panel.querySelector('.lung-connection-settings');
  let framed=false,starting=false,ready=false,checkingSettings=false;
  back.textContent=actions.retest?'Cancel retest':'Exit';
  back.onclick=actions.cancel;
  if(scene){
    panel.dataset.unified='true';
    back.remove();
  }
  primary.textContent='Start';
  function gate(){
    primary.disabled=starting || !framed || !ready || actions.connection()!==true;
  }
  const connection=window.createDeviceConnectionStatus(status,{
    label:'Spirometer',deferEntry:true,
    onConnect(){
      if(panel.inert || starting)return false;
      const request=actions.connect();
      sync();
      return request;
    },
    onChange(isReady,state){ready=isReady;settings.hidden=isReady||state==='connecting';gate();}
  });
  settings.onclick=()=>{
    if(panel.inert || starting || settings.hidden)return;
    actions.check();
    checkingSettings=panel.hidden;
  };
  function sync(){
    connection.update(actions.connection());
    gate();
  }
  primary.onclick=()=>{
    if(!framed || starting || panel.inert)return;
    sync();
    if(!primary.disabled)actions.start();
  };
  function show(){
    panel.hidden=false;panel.inert=false;
    if(checkingSettings && actions.connection()===false)connection.update('disconnected');
    checkingSettings=false;sync();if(framed)connection.reveal();panel.focus({preventScroll:true});
  }
  device.append(panel);show();
  return {
    sync,show,
    settle(hasScene){panel.dataset.camera=hasScene?'settled':'unavailable';framed=true;sync();if(!panel.hidden)connection.reveal();},
    hold(){starting=true;panel.inert=true;panel.setAttribute('aria-busy','true');primary.disabled=true;primary.textContent='Starting…';},
    hide(){panel.inert=true;panel.hidden=true;},
    close(){panel.inert=true;connection.destroy();panel.remove();}
  };
}
