/* Livance /virtual-office document preview. No checkout, login, or CRM changes. */
(() => {
 const root=document.querySelector('[data-livance-document-preview]');
 if(!root||root.dataset.initialized)return;
 root.dataset.initialized='true';
 const company=root.querySelector('#vo-doc-company');
 const plan=root.querySelector('#vo-doc-plan');
 const centre=root.querySelector('#vo-doc-centre');
 const tabs=[...root.querySelectorAll('[data-vo-doc-kind]')];
 const paper=root.querySelector('[data-vo-doc-paper]');
 const title=root.querySelector('#vo-doc-preview-heading');
 const note=root.querySelector('[data-vo-doc-note]');
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const names={gst:'GST Registration',company:'Company Registration',address:'Business Address'};
 const fee={gst:Number(root.dataset.voPriceGst),company:Number(root.dataset.voPriceCompany),address:Number(root.dataset.voPriceAddress)};
 const centres={
   gurugram:{city:'Gurugram',address:root.dataset.voGurugramAddress},
   ghitorni:{city:'New Delhi',address:root.dataset.voGhitorniAddress}
 };
 let docs=null,selected='lla';
 const requestedCentre=new URLSearchParams(location.search).get('centre');
 if(['delhi','ghitorni'].includes(requestedCentre)) centre.value='ghitorni';
 else if(['gurgaon','gurugram'].includes(requestedCentre)) centre.value='gurugram';
 const explain='Sample draft only. Not a signed agreement, valid NOC, issued utility bill, or property-tax certificate.';
 function inline(source,values){return escape(source)
  .replace(/\{\{(company|date|start_date|centre_address|city|signatory|term|plan|fee)\}\}/g,(_,key)=>`<span class="vo-doc-placeholder">${escape(values[key])}</span>`)
  .replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');}
 function renderMarkdown(markdown,values){
  const lines=String(markdown).split(/\r?\n/);let html='',list='';const close=()=>{if(list){html+=`</${list}>`;list='';}};
  for(let i=0;i<lines.length;i++){
   const line=lines[i].trim();if(!line){close();continue;}
   const heading=/^(#{1,4})\s+(.+)$/.exec(line);
   if(heading){close();const tag=heading[1].length<=2?'h3':'h4';html+=`<${tag}>${inline(heading[2],values)}</${tag}>`;continue;}
   const bullet=/^[-*]\s+(.+)$/.exec(line);if(bullet){if(list!=='ul'){close();list='ul';html+='<ul>';}html+=`<li>${inline(bullet[1],values)}</li>`;continue;}
   if(/^\|.+\|$/.test(line)){
    close();const rows=[];
    do{const cells=lines[i].split('|').slice(1,-1).map(c=>c.trim());if(!cells.every(c=>/^[-:\s]+$/.test(c)))rows.push(cells);i++;}while(i<lines.length&&/^\|.+\|$/.test(lines[i]));i--;
    html+='<div class="vo-doc-table-wrap"><table>'+rows.map(row=>'<tr>'+row.map(cell=>`<td>${inline(cell,values)}</td>`).join('')+'</tr>').join('')+'</table></div>';continue;
   }
   close();html+=`<p>${inline(line,values)}</p>`;
  }
  close();return html;
 }
 function render(){
  if(!docs)return;
  const active=docs.find(d=>d.centre===centre.value&&d.plan===plan.value&&d.kind===selected);
  const selectedTab=tabs.find(t=>t.dataset.voDocKind===selected);
  tabs.forEach(t=>{const active=t.dataset.voDocKind===selected;t.setAttribute('aria-selected',String(active));t.classList.toggle('is-active',active);});
  paper.setAttribute('aria-labelledby',selectedTab?.id||'vo-doc-tab-lla');
  title.textContent=selectedTab?.querySelector('strong')?.textContent||'Document preview';
  if(!active){
   paper.innerHTML='<div class="vo-doc-unavailable"><strong>Not included in this plan</strong><p>This sample is not provided for the selected service. Choose the relevant GST or Company Registration plan to preview applicable documents.</p></div>';
   note.textContent='Documents vary by plan. Only documents approved for the purchased service are issued.';
   return;
  }
  const target=centres[centre.value];
  const values={company:company.value.trim()||'Your Company Private Limited',date:'the date of signing',start_date:'the activation date',centre_address:target.address,city:target.city,signatory:'Authorised signatory',term:'11 months and 27 days',plan:names[plan.value],fee:'₹'+fee[plan.value].toLocaleString('en-IN')+' per year'};
  paper.innerHTML='<div class="vo-doc-paper-head"><div class="vo-doc-brand"><strong>Livance<span>.</span></strong><small>Livance Management Private Limited</small></div><span class="vo-doc-draft-label">Draft for preview</span></div><div class="vo-doc-paper-body">'+renderMarkdown(active.body,values)+'</div><footer class="vo-doc-paper-foot">SAMPLE PREVIEW · NOT SIGNED OR STAMPED</footer>';
  note.textContent=explain;
 }
 const draw=()=>{render();};
 for(const tab of tabs)tab.addEventListener('click',()=>{selected=tab.dataset.voDocKind;draw();paper.scrollTop=0;});
 company.addEventListener('input',draw);
 plan.addEventListener('change',()=>{if(plan.value==='address'&&selected!=='lla')selected='lla';draw();paper.scrollTop=0;});
 centre.addEventListener('change',()=>{draw();paper.scrollTop=0;});
 root.querySelector('[data-vo-print]')?.addEventListener('click',()=>{
  // Print view is explicitly watermarked, never a legally issued document.
  document.body.classList.add('vo-doc-printing');
  const release=()=>document.body.classList.remove('vo-doc-printing');
  window.addEventListener('afterprint',release,{once:true});
  window.print();
  setTimeout(release,1000);
 });
 // Keep the large draft-template catalogue off the critical page-load path.
 // The default document is rendered server-side so no blank preview appears.
 let loadPromise;
 const loadDocuments=()=>{
   if(loadPromise)return loadPromise;
   loadPromise=fetch('/site/virtual-office-docs.json',{cache:'force-cache'})
    .then(r=>{if(!r.ok)throw Error('Cannot load document drafts');return r.json();})
    .then(data=>{if(!Array.isArray(data)||data.length<20)throw Error('Incomplete document data');docs=data;render();})
    .catch(err=>{loadPromise=null;note.textContent='Document selection is temporarily unavailable. Refresh the page to retry.';console.warn('Livance document preview:',err);});
   return loadPromise;
 };
 root.addEventListener('pointerdown',loadDocuments,{once:true,passive:true});
 root.addEventListener('focusin',loadDocuments,{once:true});
 if('IntersectionObserver' in window){
   const observer=new IntersectionObserver(entries=>{
     if(entries.some(e=>e.isIntersecting)){observer.disconnect();loadDocuments();}
   },{rootMargin:'600px 0px'});
   observer.observe(root);
 }else loadDocuments();
})();
