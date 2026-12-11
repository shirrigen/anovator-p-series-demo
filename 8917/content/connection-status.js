/* Device readiness comes from the peripheral owner. Timers control only the
   unacknowledged-request message. Drawing the check never grants permission. */
(()=>{
  const waitingMs=8000;
  const visual='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+
    '<circle class="dc-guide" cx="12" cy="12" r="8.3"/>'+
    '<circle class="dc-signal" cx="12" cy="12" r="8.3" pathLength="100"/>'+
    '<path class="dc-mark" pathLength="1" d="m8.15 12 2.45 2.6 5.4-5.45"/>'+
    '<path class="dc-gap" d="M9.5 12h5"/><path class="dc-alert" d="M12 8.25v4.3m0 2.8v.3"/></svg>';

  window.createDeviceConnectionStatus=function(container,{label,onConnect,onChange,deferEntry=false}){
    const doc=container.ownerDocument;
    const name=label || 'Device',icon=doc.createElement('span'),copy=doc.createElement('span'),action=doc.createElement('button');
    container.classList.add('device-connection');
    container.removeAttribute('role');
    icon.className='dc-icon';icon.innerHTML=visual;
    copy.className='dc-copy';copy.setAttribute('role','status');copy.setAttribute('aria-live','polite');copy.setAttribute('aria-atomic','true');
    action.type='button';action.className='dc-action';
    container.replaceChildren(icon,copy,action);
    let state=null,observation,request=0,timer,disposed=false,visible=!deferEntry,sequence;
    const messages={checking:'Checking '+name,disconnected:name+' disconnected',connecting:'Connecting '+name+'…',
      connected:name+' connected',failed:name+' connection failed',timeout:name+' did not respond'};
    function render(next){
      if(disposed||next===state)return;
      const previous=state;
      state=next;clearTimeout(timer);
      container.dataset.state=state;
      container.dataset.connected=String(state==='connected');
      if(state==='connected'){
        sequence=previous==='checking' && observation==='connected' && request===0?'entry':'linked';
        container.dataset.confirm=visible?sequence:'waiting';
      }
      else delete container.dataset.confirm;
      copy.textContent=messages[state];
      action.hidden=!onConnect || !['checking','disconnected','failed','timeout'].includes(state);
      const caption=['failed','timeout'].includes(state)?'Retry':state==='checking'?'Check':'Connect';
      action.textContent=caption;
      action.setAttribute('aria-label',caption+' '+name);
      if(state==='connecting'){
        const id=request;
        timer=setTimeout(()=>{if(id===request && state==='connecting')render('timeout');},waitingMs);
      }
      onChange?.(state==='connected',state);
    }
    function update(input){
      if(disposed)return;
      const next=input===true?'connected':input===false?'disconnected':typeof input==='string'&&Object.hasOwn(messages,input)?input:'checking';
      if(input==='disconnected' && state!==next){++request;observation=next;render(next);return;}
      if(observation===next)return;
      observation=next;
      // A false poll while a request is outstanding is the absence of an
      // acknowledgement. An explicit failure (or a later true receipt) wins.
      if(input===false && ['connecting','failed','timeout'].includes(state))return;
      render(next);
    }
    async function connect(){
      if(disposed||!onConnect||!['checking','disconnected','failed','timeout'].includes(state))return;
      const id=++request;
      render('connecting');
      try{
        const accepted=await onConnect();
        if(accepted===false && !disposed && id===request && ['connecting','timeout'].includes(state))render('failed');
      }catch{
        if(!disposed && id===request && ['connecting','timeout'].includes(state))render('failed');
      }
    }
    action.addEventListener('click',connect);
    render('checking');
    function reveal(){
      if(disposed||visible)return;
      visible=true;
      if(state==='connected')container.dataset.confirm=sequence;
    }
    return {update,reveal,get ready(){return state==='connected';},get state(){return state;},
      destroy(){disposed=true;++request;clearTimeout(timer);action.removeEventListener('click',connect);}};
  };
})();
