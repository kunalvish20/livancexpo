(()=>{
 const box=document.querySelector('.lv-day-booking');if(!box)return;
 const $=sel=>box.querySelector(sel),days=$('[data-lv-dp-days]'),link=$('[data-lv-dp-continue]');
 const price=Math.max(1,Number(box.dataset.dayPrice)||500),localDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
 const parts=localDate.formatToParts(new Date());const get=t=>Number(parts.find(p=>p.type===t)?.value);
 const now=new Date(Date.UTC(get('year'),get('month')-1,get('day')));
 let centre='gurugram',qty=1,selected='';
 const fmt=n=>'₹'+n.toLocaleString('en-IN');
 const inCalendar=d=>d.toISOString().slice(0,10);
 function paint(){
  const left=days.scrollLeft;days.replaceChildren();let cursor=new Date(now),added=0;
  while(added<14){if(cursor.getUTCDay()!==0){
    const iso=inCalendar(cursor),btn=document.createElement('button');btn.type='button';btn.className='lv-dp-day'+(iso===selected?' is-selected':'');
    btn.setAttribute('aria-pressed',String(iso===selected));btn.dataset.date=iso;
    const weekday=new Intl.DateTimeFormat('en-GB',{weekday:'short',timeZone:'UTC'}).format(cursor);
    const month=new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'}).format(cursor);
    btn.innerHTML='<span>'+weekday+'</span><strong>'+cursor.getUTCDate()+'</strong><span>'+month+' · Verify seats</span>';
    btn.addEventListener('click',()=>{selected=iso;paint();update()});days.append(btn);added++;
  }cursor.setUTCDate(cursor.getUTCDate()+1)}
  days.scrollLeft=left;
 }
 function update(){
   const name=centre==='gurugram'?'Cyber City, Gurugram':'Ghitorni, New Delhi';
   $('[data-lv-dp-name]').textContent=name;
   $('[data-lv-dp-count]').textContent=qty;
   $('[data-lv-dp-line]').textContent=qty+' × '+fmt(price);
   $('[data-lv-dp-sub]').textContent=fmt(price*qty);
   $('[data-lv-dp-tax]').textContent=fmt(Math.round(price*qty*.18));
   $('[data-lv-dp-total]').textContent=fmt(price*qty+Math.round(price*qty*.18));
   $('[data-lv-dp-when]').textContent=selected?new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',weekday:'short',year:'numeric',timeZone:'UTC'}).format(new Date(selected+'T00:00:00Z'))+' · 9 AM – 7 PM':'Select your day';
   link.setAttribute('aria-disabled',String(!selected));link.textContent=selected?'Continue':'Choose a day to continue';
   link.href='/book?type=day_pass&centre='+encodeURIComponent(centre)+'&date='+encodeURIComponent(selected)+'&qty='+qty;
   $('[data-lv-dp-image]').src=centre==='gurugram'?'/site/cc-open-desks.webp':'/site/gh-workspace.webp';
   $('[data-lv-dp-image]').alt=centre==='gurugram'?'Open desks in Livance Cyber City, Gurugram':'Open desks in Livance Ghitorni, Delhi';
   box.querySelectorAll('[data-lv-dp-centre]').forEach(btn=>{const on=btn.dataset.lvDpCentre===centre;btn.classList.toggle('is-selected',on);btn.setAttribute('aria-pressed',String(on))});
 }
 box.querySelectorAll('[data-lv-dp-centre]').forEach(btn=>btn.addEventListener('click',()=>{centre=btn.dataset.lvDpCentre;update()}));
 $('[data-lv-dp-minus]').addEventListener('click',()=>{qty=Math.max(1,qty-1);update()});
 $('[data-lv-dp-plus]').addEventListener('click',()=>{qty=Math.min(5,qty+1);update()});
 link.addEventListener('click',e=>{if(!selected)e.preventDefault()});
 paint();update();
})();
