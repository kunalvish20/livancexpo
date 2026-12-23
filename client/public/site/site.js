(() => {
  // Warm only the booking application when someone expresses intent to book.
  // Do not load this heavy iframe application on every SEO page view.
  let warmedBooking=false;
  function warmBooking(){
    if(warmedBooking||navigator.connection?.saveData)return;
    warmedBooking=true;
    for(const [href,as] of [['/reference/livance-public.html','document'],['/site/guest-payment.js','script'],['/site/razorpay-checkout.js','script']]){
      const hint=document.createElement('link');hint.rel='prefetch';hint.as=as;hint.href=href;document.head.append(hint);
    }
    const connection=document.createElement('link');
    connection.rel='preconnect';connection.href='https://checkout.razorpay.com';document.head.append(connection);
  }
  for(const type of ['pointerover','focusin','touchstart']){
    document.addEventListener(type,event=>{
      if(event.target.closest?.('form[action="/book"],a[href^="/book"],a[href^="/checkout"],a[href^="/virtual-office/checkout"]'))warmBooking();
    },{passive:true});
  }
  const local=['localhost','127.0.0.1','::1'].includes(location.hostname);
  if(local)document.documentElement.classList.add('local-preview');
  const page=document.querySelector('main')?.dataset.page||location.pathname;
  const routes=new Set(['/','/virtual-office','/virtual-office/company-registration','/virtual-office/gst-registration','/virtual-office/business-address','/virtual-office/gurgaon','/virtual-office/delhi','/workspaces','/dedicated-seats','/private-cabins','/hot-desks','/managed-office','/meeting-rooms','/day-pass','/locations','/locations/nh-8','/locations/ghitorni','/gallery','/contact','/about','/testimonials']);
  // Allow one anonymous public destination to render ahead on deliberate intent.
  // No admin, payment, query parameters, or member data in speculation rules.
  let hint;
  function warmPublic(event){
    const link=event.target.closest?.('a[href]');
    if(!link||link.target||link.hasAttribute('download')||navigator.connection?.saveData||
       /2g/.test(navigator.connection?.effectiveType||''))return;
    const url=new URL(link.href,location.href);
    if(url.origin!==location.origin||url.search||url.hash||url.pathname===location.pathname||
       !routes.has(url.pathname)||hint?.dataset.path===url.pathname)return;
    hint?.remove();
    if(HTMLScriptElement.supports?.('speculationrules')){
      hint=document.createElement('script');
      hint.type='speculationrules';
      hint.textContent=JSON.stringify({prerender:[{source:'list',urls:[url.pathname]}]});
    }else{
      hint=document.createElement('link');
      hint.rel='prefetch';hint.as='document';hint.href=url.href;
    }
    hint.dataset.path=url.pathname;
    document.head.append(hint);
  }
  for(const type of ['pointerenter','focusin','touchstart']){
    document.addEventListener(type,event=>{
      if(type==='pointerenter'&&!event.target.matches?.('a[href]'))return;
      warmPublic(event);
    },{capture:true,passive:true});
  }
  window.addEventListener('pageshow',()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    if(nav)performance.measure('livance-public-navigation',{start:nav.activationStart||0,end:performance.now()});
  },{once:true});
  const services={'virtual-office':'Virtual office','virtual-office-company-registration':'Virtual office','virtual-office-gst-registration':'Virtual office','business-address':'Virtual office','workspace':'','dedicated-seat':'Dedicated seat','meeting-room':'Meeting room','day-pass':'Day pass','private-cabin':'Private cabin or team office','hot-desk':'Hot desk','managed-office':'Managed office','site-visit':'Site visit'};
  const needServices={'Virtual office':'virtual-office','Dedicated seat':'dedicated-seat','Private cabin or team office':'private-cabin','Hot desk':'hot-desk','Day pass':'day-pass','Meeting room':'meeting-room','Managed office':'managed-office','Site visit':'site-visit'};
  const centreValue=x=>['delhi','gurgaon','not-sure'].includes(x)?x:'';
  const serviceValue=x=>Object.hasOwn(services,x)?x:'';
  const pageValue=x=>routes.has(x)?x:'/contact';
  // GA4 is opt-in at build time. Never send raw query strings or form field contents.
  const ga=document.documentElement.dataset.ga4;
  window.dataLayer=window.dataLayer||[];
  function gtag(){window.dataLayer.push(arguments);}
  function startAnalytics(){
  if(!local&&/^G-[A-Z0-9]+$/.test(ga||'')){
    window.gtag=gtag;gtag('js',new Date());gtag('config',ga,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+page,page_referrer:''});
    gtag('event','page_view',{page_location:location.origin+page,page_title:document.title,page_referrer:''});
    const script=document.createElement('script');script.async=true;script.src='https://www.googletagmanager.com/gtag/js?id='+ga;document.head.append(script);
  }
  }
  if(document.prerendering)document.addEventListener('prerenderingchange',startAnalytics,{once:true});
  else startAnalytics();
  const events=new Set(['enquiry_form_start','enquiry_form_submit','form_submit_success','call_click','whatsapp_click','checkout_click','directions_click']);
  function track(event,params={}){
    if(!events.has(event))return;
    const safe={page_path:pageValue(page),page_location:location.origin+pageValue(page),page_referrer:'',source_page:pageValue(params.source_page||page),...(serviceValue(params.service)?{service:serviceValue(params.service)}:{}),...(centreValue(params.centre)?{centre:centreValue(params.centre)}:{})};
    window.dataLayer.push({event,...safe});if(!local&&typeof window.gtag==='function')window.gtag('event',event,safe);
  }
  const burger=document.querySelector('#burger'),mobileNav=document.querySelector('#mnav');
  function closeMobile(restore=false){if(!mobileNav)return;const wasOpen=!mobileNav.hidden;mobileNav.hidden=true;burger?.setAttribute('aria-expanded','false');document.documentElement.classList.remove('nav-locked');if(restore&&wasOpen)burger?.focus();}
  burger?.addEventListener('click',()=>{if(!mobileNav.hidden){closeMobile(true);return;}mobileNav.hidden=false;burger.setAttribute('aria-expanded','true');document.documentElement.classList.add('nav-locked');mobileNav.querySelector('summary,a')?.focus({preventScroll:true});});
  matchMedia('(min-width:1051px)').addEventListener('change',e=>{if(e.matches)closeMobile();});
  mobileNav?.addEventListener('click',e=>{if(e.target.closest('a'))closeMobile();});
  document.addEventListener('pointerdown',e=>{if(mobileNav&&!mobileNav.hidden&&!mobileNav.contains(e.target)&&!burger.contains(e.target))closeMobile();});
  document.addEventListener('keydown',e=>{if(e.key!=='Tab'||!mobileNav||mobileNav.hidden)return;const items=[burger,...mobileNav.querySelectorAll('summary,a')].filter(x=>x.getClientRects().length);const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}});
  const closeDropdowns=()=>document.querySelectorAll('.nav .menu.open').forEach(m=>{m.classList.remove('open');m.querySelector('.drop-toggle')?.setAttribute('aria-expanded','false');});
  document.querySelectorAll('.nav .drop-toggle').forEach(b=>b.addEventListener('click',()=>{const menu=b.parentElement,wasOpen=menu.classList.contains('open');closeDropdowns();if(!wasOpen){menu.classList.add('open');b.setAttribute('aria-expanded','true');}}));
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.nav .menu'))closeDropdowns();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeDropdowns();closeMobile(true);}});
  document.querySelectorAll('table').forEach(t=>{const headers=[...t.querySelectorAll('thead th')].map(h=>h.textContent.trim());t.querySelectorAll('tbody tr').forEach(row=>[...row.cells].forEach((cell,i)=>cell.dataset.label=headers[i]||(!i?'Detail':'Value')));});
  const finder=document.querySelector('[data-booking-finder]');
  if(finder){
    const tabs=[...finder.querySelectorAll('[role=tab]')], date=finder.elements.date, button=finder.querySelector('[type=submit]'), status=finder.querySelector('[role=status]');
    const today=new Date();date.min=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
    const dateField=date.closest('.booking-date');
    const calendar=document.createElement('div');
    calendar.className='booking-calendar';
    calendar.id='booking-calendar';
    calendar.hidden=true;
    calendar.setAttribute('role','dialog');
    calendar.setAttribute('aria-label','Choose a preferred date');
    calendar.innerHTML='<div class="calendar-heading"><button type="button" class="calendar-nav" data-month="prev" aria-label="Previous month">‹</button><strong class="calendar-month" aria-live="polite"></strong><button type="button" class="calendar-nav" data-month="next" aria-label="Next month">›</button></div><div class="calendar-weekdays" aria-hidden="true"><span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span></div><div class="calendar-days"></div><div class="calendar-footer"><button type="button" data-calendar-action="clear">Clear</button><button type="button" data-calendar-action="today">Today</button></div>';
    const dateTrigger=document.createElement('button');
    dateTrigger.type='button';
    dateTrigger.className='booking-date-trigger';
    dateTrigger.setAttribute('aria-haspopup','dialog');
    dateTrigger.setAttribute('aria-controls',calendar.id);
    dateTrigger.setAttribute('aria-expanded','false');
    date.type='hidden';date.required=false;
    dateField.append(dateTrigger,calendar);
    const pad=n=>String(n).padStart(2,'0');
    const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    const parse=value=>{const [year,month,day]=value.split('-').map(Number);return new Date(year,month-1,day);};
    const longDate=new Intl.DateTimeFormat('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    const shortDate=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric'});
    let shownMonth=new Date(today.getFullYear(),today.getMonth(),1);
    const updateTrigger=()=>{dateTrigger.textContent=date.value?shortDate.format(parse(date.value)):'Choose a date';dateTrigger.classList.toggle('has-date',!!date.value);};
    const renderCalendar=()=>{
      const year=shownMonth.getFullYear(),month=shownMonth.getMonth(),days=new Date(year,month+1,0).getDate();
      calendar.querySelector('.calendar-month').textContent=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric'}).format(shownMonth);
      calendar.querySelector('[data-month="prev"]').disabled=year===today.getFullYear()&&month===today.getMonth();
      const grid=calendar.querySelector('.calendar-days');grid.replaceChildren();
      for(let i=0;i<shownMonth.getDay();i++){const blank=document.createElement('span');blank.setAttribute('aria-hidden','true');grid.append(blank);}
      for(let day=1;day<=days;day++){
        const value=iso(new Date(year,month,day));
        const cell=document.createElement('button');cell.type='button';cell.textContent=day;cell.value=value;
        cell.setAttribute('aria-label',longDate.format(parse(value)));
        if(value===date.min)cell.classList.add('is-today');
        if(value===date.value){cell.classList.add('is-selected');cell.setAttribute('aria-pressed','true');}
        if(value<date.min)cell.disabled=true;
        grid.append(cell);
      }
    };
    const closeCalendar=(returnFocus=false)=>{calendar.hidden=true;dateTrigger.setAttribute('aria-expanded','false');if(returnFocus)dateTrigger.focus();};
    const openCalendar=()=>{shownMonth=date.value?new Date(parse(date.value).getFullYear(),parse(date.value).getMonth(),1):new Date(today.getFullYear(),today.getMonth(),1);renderCalendar();calendar.hidden=false;calendar.classList.remove('open-above');if(window.innerWidth>640){const bounds=calendar.getBoundingClientRect();if(bounds.bottom>window.innerHeight-12&&dateField.getBoundingClientRect().top>bounds.height+12)calendar.classList.add('open-above');}dateTrigger.setAttribute('aria-expanded','true');(calendar.querySelector('.is-selected')||calendar.querySelector('.is-today')||calendar.querySelector('.calendar-days button:not(:disabled)'))?.focus();};
    const chooseDate=value=>{date.value=value;updateTrigger();closeCalendar(true);status.textContent='';delete status.dataset.error;};
    dateTrigger.addEventListener('click',()=>calendar.hidden?openCalendar():closeCalendar(true));
    dateField.querySelector('label').addEventListener('click',e=>{e.preventDefault();dateTrigger.click();});
    calendar.addEventListener('click',e=>{const day=e.target.closest('.calendar-days button');if(day&&!day.disabled){chooseDate(day.value);return;}const month=e.target.closest('[data-month]');if(month&&!month.disabled){shownMonth=new Date(shownMonth.getFullYear(),shownMonth.getMonth()+(month.dataset.month==='next'?1:-1),1);renderCalendar();calendar.querySelector(`[data-month="${month.dataset.month}"]`).focus();return;}const action=e.target.closest('[data-calendar-action]');if(action){chooseDate(action.dataset.calendarAction==='today'?date.min:'');}});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!calendar.hidden){e.preventDefault();closeCalendar(true);}});
    document.addEventListener('pointerdown',e=>{if(!calendar.hidden&&!dateField.contains(e.target))closeCalendar();});
    updateTrigger();
    let kind='meeting';
    const select=tab=>{kind=tab.dataset.kind;tabs.forEach(t=>t.setAttribute('aria-selected',String(t===tab)));dateField.hidden=kind==='virtual'||kind==='desk';closeCalendar();button.textContent=({meeting:'Book a meeting room',day:'Book a day pass',virtual:'Explore virtual offices',desk:'Ask for price'})[kind];status.textContent='';delete status.dataset.error;};
    tabs.forEach((tab,i)=>{tab.addEventListener('click',()=>select(tab));tab.addEventListener('keydown',e=>{if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[next].focus();select(tabs[next]);});});
    finder.addEventListener('submit',e=>{e.preventDefault();delete status.dataset.error;if(!finder.reportValidity())return;const centre=finder.elements.centre.value;const day=date.value;if((kind==='meeting'||kind==='day')&&(!day||day<date.min)){status.dataset.error='true';status.textContent='Choose today or a later date.';openCalendar();return;}
      if(kind==='desk'){location.assign('/contact?'+new URLSearchParams({page:'/',service:'dedicated-seat',centre,need:'Dedicated seat'}));return;}
      if(kind==='virtual'){track('checkout_click',{source_page:'/',service:'virtual-office',centre});location.assign('/virtual-office?'+new URLSearchParams({centre}));return;}
      if(kind==='day'){location.assign('/book?'+new URLSearchParams({type:'day_pass',centre,date:day}));return;}
      location.assign('/book?'+new URLSearchParams({type:'meeting',centre,date:day}));
    });
  }
  document.addEventListener('click',e=>{const a=e.target.closest('a[data-event]');if(a)track(a.dataset.event,{centre:a.dataset.centre});});
  const query=new URLSearchParams(location.search);
  const requestedDate=page==='/contact'&&/^\d{4}-\d{2}-\d{2}$/.test(query.get('date')||'')?query.get('date'):'';
  for(const f of document.querySelectorAll('[data-enquiry]')){
    const source=pageValue(page==='/contact'?(query.get('page')||'/contact'):f.dataset.page);
    const service=serviceValue(page==='/contact'?query.get('service'):f.dataset.service);
    const centre=centreValue(page==='/contact'?query.get('centre'):f.dataset.centre);
    const need=page==='/contact'?(query.get('need')||services[service]):services[service];
    if(need&&[...f.elements.need.options].some(x=>x.value===need))f.elements.need.value=need;
    if(centre)f.elements.centre.value=centre;
    f.elements.page.value=source;f.elements.service.value=service;f.elements.source_centre.value=centre;
    const status=f.querySelector('[role=status]'),button=f.querySelector('button[type=submit]');
    const approved=document.documentElement.dataset.privacyApproved==='true';
    if(!approved&&!local){Array.from(f.elements).forEach(el=>el.disabled=true);status.textContent='Online enquiries are not yet enabled. Please call the centre.';}
    let started=false;
    const start=e=>{if(started||e.target.type==='hidden')return;started=true;track('enquiry_form_start',{source_page:source,service:service||needServices[f.elements.need.value],centre:f.elements.centre.value});};
    f.addEventListener('input',start);f.addEventListener('change',start);f.addEventListener('focusin',e=>{if(['INPUT','SELECT'].includes(e.target.tagName))start(e);});
    f.addEventListener('submit',async e=>{
      e.preventDefault();if(button.disabled||(!approved&&!local))return;delete status.dataset.error;if(!f.reportValidity())return;
      const v=Object.fromEntries(new FormData(f));const phone=v.phone.replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'');
      if(!/^\d{10}$/.test(phone)||v.name.trim().length<2){status.dataset.error='true';status.textContent='Enter a valid name and 10-digit mobile number.';return;}
      const selectedService=(services[service]===v.need?service:needServices[v.need])||service;
      button.disabled=true;button.textContent='Sending…';status.textContent='';
      const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),20000);
      try{const res=await fetch('/api/v2/enquiries',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({name:v.name.trim(),phone,email:v.email.trim(),solution:v.need,service:selectedService,sourceService:service,centre:v.centre,sourceCentre:centre,seats:v.seats||null,source,page:source,voPlan:selectedService.includes('company')?'company':selectedService.includes('gst')?'gst':selectedService==='business-address'?'address':null,message:[requestedDate?'Preferred date: '+requestedDate:'',v.timeline?'Start: '+v.timeline:'',v.budget?'Budget: '+v.budget:''].filter(Boolean).join('\n'),timeline:v.timeline,budget:v.budget,website:v.website,marketingOptIn:false,formVersion:'seo-v3'})});const data=await res.json().catch(()=>({}));if(!res.ok||!data.ok||!data.id)throw new Error(data.error||'Unable to confirm the enquiry. Please call the centre.');
        const params={source_page:source,service:selectedService,centre:v.centre};track('enquiry_form_submit',params);track('form_submit_success',params);f.reset();if(need)f.elements.need.value=need;if(centre)f.elements.centre.value=centre;f.elements.page.value=source;f.elements.service.value=service;f.elements.source_centre.value=centre;started=false;status.textContent='Thanks. Our team usually replies within 30 minutes during working hours, by call or WhatsApp.';
      }catch(error){status.dataset.error='true';status.textContent=error.name==='AbortError'?'Could not confirm submission. Please call the centre before retrying.':error.message;}finally{clearTimeout(timer);button.disabled=false;button.textContent='Send enquiry';}
    });
  }
})();
