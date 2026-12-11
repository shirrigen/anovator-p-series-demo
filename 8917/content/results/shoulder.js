(() => {
  'use strict';

  function angle(record, side, motion, fieldId) {
    const fromCamera = record?.sides?.[side]?.[motion];
    const field = record?.values?.find(value => value.id === fieldId && !value.pending);
    const raw = fromCamera ?? field?.value;
    if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= 180 ? value : null;
  }

  function shoulder(record, container, cards) {
    const table = document.createElement('table');
    table.className = 'rs-shoulder';
    table.setAttribute('aria-label', 'Shoulder range of motion in degrees');
    const header = table.createTHead().insertRow();
    for (const label of ['Movement', 'Left shoulder', 'Right shoulder']) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      header.append(cell);
    }
    const body = table.createTBody();
    const recorded = {left:0,right:0};
    for (const [label, motion, leftId, rightId] of [
      ['Side raise', 'side', 'la', 'ra'],
      ['Forward raise', 'forward', 'lf', 'rf']
    ]) {
      const row = body.insertRow();
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      for (const [side, id] of [['left', leftId], ['right', rightId]]) {
        const cell = row.insertCell();
        cell.dataset.side=side;
        cell.dataset.motion=motion;
        const value = angle(record, side, motion, id);
        if (value === null) {
          cell.className = 'rs-shoulder-missing';
          cell.textContent = 'Not measured';
        } else {
          recorded[side]++;
          cell.textContent = String(value);
          const unit = document.createElement('span');
          unit.className = 'rs-shoulder-unit';
          unit.textContent = '°';
          cell.append(unit);
        }
      }
    }
    const grades={};
    for(const side of ['left','right']){
      const rating=record?.ratings?.[side];
      if(recorded[side]===2 && typeof rating==='string' && rating.trim() && !window.ResultRatingPolicy?.isNormal('shoulder',rating))grades[side]=rating.trim();
    }
    if (Object.keys(grades).length && window.SpecialtyContinuity && new URLSearchParams(location.search).get('results')==='scene') {
      table.classList.add('with-rating');
      const row = body.insertRow();
      row.className='rs-assessment-row';
      const heading=document.createElement('th');
      heading.scope='row';heading.textContent='Assessment';row.append(heading);
      for (const side of ['left','right']) {
        const cell=row.insertCell();
        cell.textContent=grades[side] ?? (recorded[side]===2 ? '' : recorded[side]===1 ? 'Incomplete' : 'Not measured');
        if(grades[side])cell.className='rated';
      }
    }
    cards.replaceChildren();
    for (const side of ['left','right']) {
      const sideName = side === 'left' ? 'Left' : 'Right';
      const verb = ['Measure','Resume','Retest'][recorded[side]];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'shoulder-card';
      button.dataset.retestSide = side;
      button.setAttribute('aria-label',verb+' '+side+' shoulder');
      const image = document.createElement('img');
      image.className = 'shoulder-card-photo';
      image.src = '/anovator-p-series-demo/8917/content/results/shoulder-'+side+'.png';
      image.alt = '';
      const label = document.createElement('strong');
      label.textContent = sideName;
      const action = document.createElement('small');
      action.textContent = verb;
      const detail = document.createElement('span');
      detail.className = 'shoulder-card-detail';detail.append(action);
      const copy = document.createElement('span');
      copy.className = 'shoulder-card-copy';copy.append(label,detail);
      button.append(image,copy);
      button.addEventListener('click',()=>button.dispatchEvent(new CustomEvent('scene-retest-side',{bubbles:true,detail:{side}})));
      cards.append(button);
    }
    container.replaceChildren(table);
  }

  window.SceneResultContent ??= {};
  window.SceneResultContent.shoulder = shoulder;
})();
