/* Editorial process guide. No live inventory or payment actions are simulated. */
(()=>{
 const root=document.querySelector('#how-it-works .journey-inner');if(!root)return;
 const toggle=root.querySelector('.journey-switch'),tabs=[...root.querySelectorAll('[data-journey-tab]')],panels=[...root.querySelectorAll('[data-journey-panel]')];
 if(!toggle||tabs.length!==panels.length)return;
 const reduced={matches:true};
 function chooseStep(panel,index,animate=true){
  const steps=[...panel.querySelectorAll('[data-journey-step]')],previews=[...panel.querySelectorAll('[data-journey-preview]')];
  if(!steps[index]||!previews[index])return;
  steps.forEach((el,i)=>el.setAttribute('aria-pressed',String(i===index)));
  previews.forEach((el,i)=>{el.hidden=i!==index;el.getAnimations?.().forEach(a=>a.cancel());});
  panel.querySelectorAll('.journey-progress span').forEach((el,i)=>el.classList.toggle('is-current',i<=index));
  if(animate&&!reduced.matches)previews[index].animate?.([{opacity:.65,translate:'0 7px'},{opacity:1,translate:'0 0'}],{duration:420,easing:'cubic-bezier(.22,1,.36,1)'});
 }
 function chooseJourney(index){panels.forEach((panel,i)=>{panel.hidden=i!==index;tabs[i].setAttribute('aria-pressed',String(i===index));});window.LivanceEditorialMotion?.refresh();window.ScrollTrigger?.refresh();}
 panels.forEach(panel=>{panel.querySelectorAll('[data-journey-step]').forEach((button,i)=>button.addEventListener('click',()=>chooseStep(panel,i)));chooseStep(panel,0,false);});
 tabs.forEach((button,i)=>button.addEventListener('click',()=>chooseJourney(i)));
 root.classList.add('is-enhanced');toggle.hidden=false;chooseJourney(0);
})();
