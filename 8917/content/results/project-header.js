// P-1128 / 575:4647, shared by all three project flows.
window.createProjectHeader = function createProjectHeader({title,onHome,onNext,nextLabel='Continue'}) {
  if(!document.querySelector('link[data-project-status]')){
    const link=document.createElement('link');link.rel='stylesheet';
    link.href='/anovator-p-series-demo/8917/content/results/project-header.css';link.dataset.projectStatus='';document.head.append(link);
  }
  const header=document.createElement('header');
  header.className='project-status-bar'; header.setAttribute('aria-label','Project navigation');
  function button(service,label,callback){
    const node=document.createElement('button');
    node.type='button';node.dataset.service=service;node.setAttribute('aria-label',label);
    const icon=document.createElement('img');
    icon.src='/anovator-p-series-demo/8917/content/results/header-'+service+'.svg';icon.width=16;icon.height=16;icon.alt='';
    node.append(icon);node.addEventListener('click',callback);return node;
  }
  const name=document.createElement('span');name.className='project-status-title';name.textContent=title;
  header.append(button('home','Home',onHome),name,button('next',nextLabel,onNext));
  return header;
};
