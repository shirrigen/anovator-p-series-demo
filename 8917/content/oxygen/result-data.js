/* Result details are owned by a single acquisition. The reference example is
   explicitly installed by the review fixtures, never inferred from an SpO₂. */
(() => {
  const reference = Object.freeze({maximum:185,aerobic:'160–169',endurance:'170–176',anaerobic:'177–185'});
  const rates = Object.freeze([70,73,77,74,80,76,70,72]); // G01/H10 review beat sequence.
  function exampleTrend(){
    let at=0;
    return rates.map(bpm=>({at:at+=60000/bpm,bpm}));
  }
  function cleanTrend(points){
    if(!Array.isArray(points))return [];
    const byTime=new Map();
    for(const p of points){
      if(Number.isFinite(p?.at) && p.at>=0 && Number.isFinite(p?.bpm) && p.bpm>0)byTime.set(p.at,p.bpm);
    }
    return Array.from(byTime,([at,bpm])=>({at,bpm})).sort((a,b)=>a.at-b.at);
  }
  function range(value){
    const pair=Array.isArray(value) ? value :
      typeof value==='string' ? value.trim().match(/^(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)(?:\s*bpm)?$/i)?.slice(1).map(Number) : null;
    return pair?.length===2 && pair.every(n=>Number.isFinite(n)&&n>0) && pair[0]<=pair[1] ? pair.join('–') : null;
  }
  function read(record){
    const saved=record?.exerciseReference;
    const fields=Array.isArray(record?.values)?record.values:[];
    const field=id=>fields.find(v=>v?.id===id && !v.pending)?.value;
    const example=record?.exampleDetail===true && record?.sample===true && record.source!=='oximeter-receipt';
    const maximum=saved?.maximum ?? field('mhr');
    const numericMax=typeof maximum==='string' && /^\d+(\.\d+)?$/.test(maximum.trim()) ? Number(maximum) : maximum;
    const detail={maximum:Number.isFinite(numericMax)&&numericMax>0 ? numericMax : example ? reference.maximum : null};
    for(const id of ['aerobic','endurance','anaerobic']){
      detail[id]=range(saved?.[id] ?? field(id)) ?? (example?reference[id]:null);
    }
    let trend=cleanTrend(record?.pulseTrend);
    if(!trend.length && example)trend=exampleTrend();
    return {reference:detail,legacyZone:range(saved?.legacyZone ?? field('zone')),trend,
      average:trend.length ? Math.round(trend.reduce((sum,p)=>sum+p.bpm,0)/trend.length) : null};
  }
  globalThis.OxygenResultData={read,reference,rates,exampleTrend};
})();
