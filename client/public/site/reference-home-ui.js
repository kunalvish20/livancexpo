/* Livance public homepage: reference-accurate interactions, no demo accounts or payments. */
(() => {
  'use strict';
  const root=document.querySelector('main.reference-home');
  if(!root)return;
  const tabs=[...root.querySelectorAll('.finder-tabs [role="tab"]')];
  const forms=[...root.querySelectorAll('.finder form')];
  const activeTab=(index,focus=false)=>{
    tabs.forEach((t,i)=>{const yes=i===index;t.setAttribute('aria-selected',String(yes));t.tabIndex=yes?0:-1;forms[i].hidden=!yes;});
    if(focus)tabs[index].focus({preventScroll:true});
    // On phones the row slides sideways until the chosen service sits in the middle.
    const row=tabs[index].parentElement,tab=tabs[index].getBoundingClientRect(),box=row.getBoundingClientRect();
    if(row.scrollWidth>row.clientWidth)row.scrollBy({left:tab.left+tab.width/2-box.left-box.width/2,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  };
  tabs.forEach((tab,index)=>{
    tab.type='button';tab.addEventListener('click',()=>activeTab(index));
    tab.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();activeTab(event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length,true);
    });
  });
  activeTab(0);
  const chips=[...root.querySelectorAll('[data-filter] button[data-f]')];
  const cards=[...root.querySelectorAll('[data-cat]')];
  // Phones start with three services; "More services" brings in the rest.
  const rates=root.querySelector('.rates[data-short]'),more=root.querySelector('.rates-more');
  let allServices=false;
  more?.addEventListener('click',()=>{
    allServices=true;rates.removeAttribute('data-short');rates.classList.add('is-opened');
    rates.children[3]?.focus({preventScroll:true});
  });
  const filter=group=>{
    rates?.toggleAttribute('data-short',group==='all'&&!allServices);
    chips.forEach(c=>c.setAttribute('aria-pressed',String(c.dataset.f===group)));
    cards.forEach(c=>{c.hidden=group!=='all'&&c.dataset.cat!==group;});
  };
  chips.forEach(c=>c.addEventListener('click',()=>filter(c.dataset.f)));
  const dateFields=[...root.querySelectorAll('.finder input[type="date"][data-livance-calendar]')];
  const asIso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  // The displayed date is always in India Standard Time (the centres' timezone).
  const todayIso=()=>{
    const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const get=part=>p.find(x=>x.type===part)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  };
  const asDate=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d,12);};
  const readable=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric'});
  const monthText=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric'});
  let opened=null;
  const positionCalendar=()=>{
    if(!opened || opened.panel.hidden)return;
    const {panel,trigger}=opened;
    if(!trigger.isConnected){close();return;}
    const anchor=trigger.getBoundingClientRect();
    const gap=10,margin=12;
    const viewportWidth=window.innerWidth,viewportHeight=window.innerHeight;
    // A body-level fixed popover is immune to clipped finders, overlays and CSS transforms.
    panel.style.maxHeight=Math.max(160,viewportHeight-margin*2)+'px';
    panel.style.overflowY='auto';
    const width=panel.getBoundingClientRect().width;
    const height=panel.getBoundingClientRect().height;
    const below=viewportHeight-anchor.bottom-gap-margin;
    const above=anchor.top-gap-margin;
    const preferAbove=below<height && above>below;
    const top=preferAbove?anchor.top-gap-height:anchor.bottom+gap;
    const left=viewportWidth<=700?anchor.left:anchor.right-width;
    panel.style.top=Math.round(Math.max(margin,Math.min(top,viewportHeight-height-margin)))+'px';
    panel.style.left=Math.round(Math.max(margin,Math.min(left,viewportWidth-width-margin)))+'px';
    panel.dataset.placement=preferAbove?'top':'bottom';
  };
  const close=(restoreFocus=false)=>{
    if(!opened)return;
    const {panel,trigger,wrap}=opened;
    panel.hidden=true;
    panel.removeAttribute('data-placement');
    trigger.setAttribute('aria-expanded','false');
    // Return the popover to its owner so React/DOM teardown never leaves it behind.
    if(wrap.isConnected)wrap.append(panel);
    opened=null;
    if(restoreFocus&&trigger.isConnected)trigger.focus();
  };
  document.addEventListener('pointerdown',e=>{
    if(opened&&!opened.wrap.contains(e.target)&&!opened.panel.contains(e.target))close();
  });
  document.addEventListener('focusin',e=>{
    if(opened&&!opened.wrap.contains(e.target)&&!opened.panel.contains(e.target))close();
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened){e.preventDefault();close(true);}});
  window.addEventListener('scroll',positionCalendar,true);
  window.addEventListener('resize',positionCalendar);
  window.visualViewport?.addEventListener('resize',positionCalendar);
  window.visualViewport?.addEventListener('scroll',positionCalendar);
  for(const input of dateFields){
    const wrap=document.createElement('span');wrap.className='livance-date-picker';
    input.parentNode.insertBefore(wrap,input);wrap.append(input);
    const start=todayIso();input.value=input.value>=start?input.value:start;input.min=start;input.type='hidden';
    const trigger=document.createElement('button');trigger.type='button';trigger.className='livance-date-trigger';trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
    trigger.innerHTML='<span class="livance-date-label"></span><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 10h18"/></svg>';
    const label=trigger.querySelector('.livance-date-label');const sync=()=>{label.textContent=readable.format(asDate(input.value));};
    sync();wrap.append(trigger);
    const panel=document.createElement('div');panel.className='livance-date-popup';panel.id='livance-calendar-'+Math.random().toString(36).slice(2);trigger.setAttribute('aria-controls',panel.id);panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Choose a booking date');panel.hidden=true;
    panel.innerHTML='<div class="livance-calendar-header"><button type="button" class="livance-month-prev" aria-label="Previous month">‹</button><strong class="livance-month-title"></strong><button type="button" class="livance-month-next" aria-label="Next month">›</button></div><div class="livance-weekdays" aria-hidden="true">'+['Mo','Tu','We','Th','Fr','Sa','Su'].map(x=>`<span>${x}</span>`).join('')+'</div><div class="livance-calendar-days" role="group" aria-label="Select date"></div><div class="livance-calendar-bottom"><button type="button" class="livance-date-today">Today</button><span>India Standard Time</span></div>';
    wrap.append(panel);
    let shown=asDate(input.value);shown.setDate(1);
    const draw=()=>{
      const min=todayIso();panel.querySelector('.livance-month-title').textContent=monthText.format(shown);
      const days=panel.querySelector('.livance-calendar-days');days.replaceChildren();
      const leading=(shown.getDay()+6)%7, count=new Date(shown.getFullYear(),shown.getMonth()+1,0).getDate();
      for(let i=0;i<leading;i++){const blank=document.createElement('span');blank.className='livance-calendar-blank';days.append(blank);}
      for(let day=1;day<=count;day++){
        const d=new Date(shown.getFullYear(),shown.getMonth(),day,12),iso=asIso(d);
        const b=document.createElement('button');b.type='button';b.className='livance-calendar-day';b.textContent=day;b.dataset.date=iso;b.disabled=iso<min;b.setAttribute('aria-label',readable.format(d));
        if(iso===input.value){b.classList.add('selected');b.setAttribute('aria-current','date');}
        if(iso===min)b.classList.add('today');
        b.addEventListener('click',()=>{input.value=iso;input.dispatchEvent(new Event('change',{bubbles:true}));sync();close(true);});
        days.append(b);
      }
      panel.querySelector('.livance-month-prev').disabled=asIso(new Date(shown.getFullYear(),shown.getMonth()+1,0))<min;
    };
    panel.querySelector('.livance-month-prev').onclick=()=>{shown=new Date(shown.getFullYear(),shown.getMonth()-1,1);draw();positionCalendar();};
    panel.querySelector('.livance-month-next').onclick=()=>{shown=new Date(shown.getFullYear(),shown.getMonth()+1,1);draw();positionCalendar();};
    panel.querySelector('.livance-date-today').onclick=()=>{input.value=todayIso();shown=asDate(input.value);shown.setDate(1);sync();close(true);};
    trigger.onclick=()=>{if(opened?.wrap===wrap){close(true);return;}close();shown=asDate(input.value);shown.setDate(1);draw();document.body.append(panel);panel.hidden=false;trigger.setAttribute('aria-expanded','true');opened={wrap,panel,trigger};positionCalendar();(panel.querySelector('.selected:not(:disabled)')||panel.querySelector('.today:not(:disabled)')||panel.querySelector('.livance-calendar-day:not(:disabled)'))?.focus();};
    input.form?.addEventListener('submit',e=>{if(!input.value||input.value<todayIso()){e.preventDefault();trigger.focus();trigger.click();}});
  }
})();
