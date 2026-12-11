// When WebGL is unavailable, bend the same pigment around its crease in strips.
// A sibling canvas is needed because a WebGL canvas cannot switch to a 2D context.
export function mountPressureFallback(canvas,source,creaseAt){
  const layer=document.createElement('canvas');
  layer.className=canvas.className;
  layer.setAttribute('aria-hidden','true');
  layer.style.mixBlendMode='screen';
  canvas.after(layer);
  const context=layer.getContext('2d');
  const image=new Image();
  let disposed=false,sample=null;

  function draw(angle,drift,values){
    sample={angle,drift,values};
    if(disposed || !context || !image.naturalWidth)return;
    const width=canvas.clientWidth||360,height=canvas.clientHeight||360;
    if(layer.width!==width)layer.width=width;
    if(layer.height!==height)layer.height=height;
    context.clearRect(0,0,width,height);
    const size=Math.min(width*.998,height*1.91);
    const left=(width-size)/2,top=(height-size)/2+.054*size;
    // Thin sampling strips preserve the specular edge through tight bends at 360 px.
    const columns=Math.min(240,Math.max(96,Math.ceil(size/1.5)));
    const strip=size/columns,sw=image.naturalWidth/columns;
    for(let i=0;i<columns;i++){
      const u=(i+.5)/columns;
      const pin=Math.sin(Math.PI*u), flex=drift*Math.pow(pin,.78);
      const phase=2*Math.PI*(u-.26)-angle;
      const shoulder=Math.exp(-Math.pow((u-.76)/.24,2));
      const leftFold=Math.exp(-Math.pow((u-.38)/.27,2));
      const seam=creaseAt(u),sourceY=seam*image.naturalHeight;
      const travel=flex*(.084*Math.sin(phase)+.012*Math.sin(2*phase+.64));
      const load=values.load*pin*(.105*shoulder-.054*leftFold);
      const foldY=top+size*(seam-travel-load+.014*values.soft);
      const upper=size*seam*(1+.11*flex*Math.cos(phase));
      const lower=size*(1-seam)*(1-.14*flex*Math.cos(phase-.8));
      const x=left+i*strip;
      context.drawImage(image,i*sw,0,sw,sourceY,x,foldY-upper,strip+.28,upper+.35);
      context.drawImage(image,i*sw,sourceY,sw,image.naturalHeight-sourceY,x,foldY,strip+.28,lower);
    }
    layer.style.filter='brightness('+values.light.toFixed(3)+') blur('+(values.soft*1.4).toFixed(2)+'px)';
  }
  image.onload=()=>{if(sample)draw(sample.angle,sample.drift,sample.values);};
  image.src=source;
  return {draw,destroy(){disposed=true;image.onload=null;layer.remove();}};
}
