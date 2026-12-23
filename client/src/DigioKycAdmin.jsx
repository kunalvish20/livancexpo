import React,{useEffect,useMemo,useRef,useState} from 'react';
import {RefreshCw,Search,Download,X,FileText} from 'lucide-react';
import {supabase} from './supabase.js';
import './clients-kyc.css';
const when=d=>d?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(d)):'';
const money=p=>'₹'+(Number(p||0)/100).toLocaleString('en-IN');
const SERVICES={virtual_office:'Virtual office',meeting_room:'Meeting room',day_pass:'Day pass',dedicated_desk:'Dedicated desk'};
const PLANS={gst:'GST registration',company:'Company registration',address:'Business address'};
const CENTRES={gurugram:'Gurgaon (NH-8)',ghitorni:'Delhi (Ghitorni)'};
const KYC={not_required:'Not needed',not_started:'Not started',pending:'Waiting for customer',review:'Digio is reviewing',verified:'Verified',rejected:'Rejected'};
const NOW={kyc:'Waiting for KYC',approval:'Needs your approval',agreement:'Waiting for agreement',esign:'Waiting for eSign',active:'Waiting for activation',account:'Waiting for account link',complete:'Complete',closed:'Refunded or closed'};
const TABS=[['all','All'],['kyc','KYC pending'],['approval','Needs approval'],['signing','Agreement & eSign'],['complete','Complete'],['closed','Closed']];
const inTab=(x,t)=>t==='all'||(t==='signing'?['agreement','esign','active'].includes(x.stage):t==='complete'?['complete','account'].includes(x.stage):x.stage===t);
const service=x=>(SERVICES[x.kind]||x.kind||'')+(PLANS[x.plan]?' · '+PLANS[x.plan]:'');
const STORAGE={
 key_missing:'KYC details are not being saved yet. Add KYC_DATA_KEY to the server settings and restart.',
 table_missing:'KYC details are not being saved yet. Run sql/LIVANCE_COMPLETE.sql once in the Supabase SQL editor.',
 unavailable:'Saved KYC details could not be loaded. Refresh to retry.'
};
async function api(path='',method='GET',file=false){
 const {data:{session}}=await supabase.auth.getSession();if(!session)throw Error('Sign in again.');
 const r=await fetch('/api/v2/digio/admin'+path,{method,headers:{Authorization:'Bearer '+session.access_token},cache:'no-store',signal:AbortSignal.timeout(25000)});
 if(file&&r.ok)return {blob:await r.blob(),name:/filename="([^"]+)"/.exec(r.headers.get('content-disposition')||'')?.[1]||'livance-document.pdf'};
 const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Could not load client records.');return v;
}
// Reopening the section shows the last list at once while a fresh one loads. It lives in
// memory only and holds masked numbers; full details are never kept.
let last=null;
supabase.auth.onAuthStateChange((_event,session)=>{if(!session)last=null});
function exportCsv(rows){
 const cell=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
 const lines=[['Name','Email','Phone','Business','GSTIN','Service','Centre','Amount (INR)','Paid on','Payment ID','Stage','KYC','KYC verified on','Aadhaar (last 4)','PAN (last 4)'],
  ...rows.map(x=>[x.name,x.email,x.phone,x.business||x.billing.name,x.billing.gstin,service(x),CENTRES[x.centre]||x.centre,x.amount_paise/100,when(x.paid_at),x.payment_id,NOW[x.stage],KYC[x.kyc],when(x.verified_at),x.saved?.aadhaar_last4,x.saved?.pan_last4])];
 const url=URL.createObjectURL(new Blob(['\ufeff'+lines.map(l=>l.map(cell).join(',')).join('\r\n')],{type:'text/csv'}));
 const a=document.createElement('a');a.href=url;a.download='livance-clients-'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function Track({steps}){return <span className="ck-track" aria-hidden="true">{steps.map(s=><i key={s.key} className={s.state}/>)}</span>}
function Facts({items}){const shown=items.filter(([,v])=>v);return <dl className="ck-facts">{shown.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
function Documents({row,file,act,busy,reload,readOnly}){
 const get=(d,save)=>{
  // The tab is opened during the click itself, otherwise browsers block it as a pop-up.
  const tab=save?null:window.open('','_blank');
  act('doc-'+d.type,async()=>{
   try{
    const {blob,name}=await api('/'+row.id+'/documents/'+d.type,'POST',true),url=URL.createObjectURL(blob);
    if(tab&&!/zip/.test(blob.type))tab.location.replace(url);
    else{tab?.close();const a=document.createElement('a');a.href=url;a.download=name;a.click();}
    setTimeout(()=>URL.revokeObjectURL(url),120000);reload();
   }catch(e){tab?.close();throw e}
  });
 };
 if(!file)return <p role="status">Loading documents…</p>;
 return <ul className="ck-docs">{file.documents.map(d=><li key={d.type} className={d.ready?'':'waiting'}><FileText size={18} aria-hidden="true"/><div><b>{d.name}</b><span>{d.ready?when(d.at)||'Ready':'Not available yet'}</span></div>
  {d.ready&&!readOnly&&<div className="ck-actions"><button className="secondary" disabled={!!busy} onClick={()=>get(d)} aria-label={'View '+d.name}>{busy==='doc-'+d.type?'Opening…':'View'}</button><button className="secondary" disabled={!!busy} onClick={()=>get(d,true)} aria-label={'Download '+d.name}><Download size={15}/></button></div>}</li>)}</ul>;
}
function Client({row,onClose,onChange,readOnly}){
 const box=useRef(null),[details,D]=useState(null),[file,F]=useState(null),[busy,B]=useState(''),[error,E]=useState(''),[note,N]=useState(''),[link,L]=useState('');
 const reload=()=>api('/'+row.id+'/file').then(F).catch(e=>E(e.message));
 useEffect(()=>{box.current.showModal();reload();return()=>D(null)},[]);
 const act=async(name,f)=>{B(name);E('');N('');try{await f()}catch(e){E(e.message)}finally{B('')}};
 const changed=async()=>{await Promise.all([onChange(),reload()])};
 const open=()=>act('open',async()=>{D(await api('/'+row.id+'/details','POST'));reload()});
 const sync=()=>act('sync',async()=>{await api('/'+row.id+'/sync','POST');await changed()});
 const approve=()=>act('approve',async()=>{if(!confirm('Approve this verified customer for an agreement?'))return;await api('/'+row.kyc_id+'/approve','POST');await changed()});
 const reset=()=>act('reset',async()=>{if(!confirm('Start a new Digio verification for this customer? Digio may charge for it.'))return;await api('/'+row.id+'/reset','POST');N('KYC restarted. Send the customer their link to continue.');await changed()});
 const makeLink=()=>act('link',async()=>{if(!link&&!confirm('Create a private link for this customer? Any link emailed earlier will stop working.'))return;
  const url=link||(await api('/'+row.id+'/link','POST')).url;L(url);
  try{await navigator.clipboard.writeText(url);N('Link copied. Share it only with this customer.')}catch{N('Copy the link below and share it only with this customer.')}reload()});
 const a=details?.aadhaar,needsKyc=row.kyc!=='not_required',mask=(x,v)=>v?x+v:'Not yet';
 return <dialog ref={box} className="ck-panel" aria-labelledby="ck-name" onClose={onClose} onClick={e=>{if(e.target===box.current)box.current.close()}}>
  <div className="ck-panel-in">
   <header><div><h2 id="ck-name">{row.business||row.name||row.email}</h2><p>{service(row)}{CENTRES[row.centre]?', '+CENTRES[row.centre]:''}</p></div><button className="ck-icon" aria-label="Close" onClick={()=>box.current.close()}><X size={18}/></button></header>
   {error&&<p role="alert" className="alert error">{error}</p>}
   {note&&<p role="status" className="alert">{note}</p>}
   <ol className="ck-stages" aria-label="Progress">{row.steps.map(s=><li key={s.key} className={s.state}><b>{s.label}</b><span>{s.state==='done'?when(s.at)||'Done':s.state==='current'?(s.key==='kyc'?KYC[row.kyc]:'In progress'):s.state==='problem'?'Rejected':'Not yet'}</span></li>)}</ol>
   <div className="ck-cols"><div>
    <section><h3>Person</h3><div className="ck-person"><table><thead><tr><th>Name</th><th>Email</th><th>Mobile</th>{needsKyc&&<><th>PAN</th><th>Aadhaar</th><th>KYC</th></>}</tr></thead><tbody><tr>
     <td data-label="Name">{details?.name||row.name||'Not given'}</td><td data-label="Email"><a href={'mailto:'+row.email}>{row.email}</a></td><td data-label="Mobile"><a href={'tel:'+row.phone}>{row.phone}</a></td>
     {needsKyc&&<><td data-label="PAN">{details?.pan?.number||mask('XXXXXX',row.saved?.pan_last4)}</td><td data-label="Aadhaar">{mask('XXXX XXXX ',row.saved?.aadhaar_last4)}</td><td data-label="KYC"><span className={'ck-pill '+row.kyc}>{KYC[row.kyc]||row.kyc}</span></td></>}</tr></tbody></table></div>
     {details&&<Facts items={[['Name on Aadhaar',a&&details.name],['Father’s name',details.father_name],['Date of birth',details.dob],['Gender',{M:'Male',F:'Female',T:'Transgender'}[details.gender]||details.gender],['Name on PAN',details.pan?.name],['Current address',a?.current_address.full],['Permanent address',a?.permanent_address.full!==a?.current_address.full&&a?.permanent_address.full],['District, state',a&&[a.current_address.district,a.current_address.state,a.current_address.pincode].filter(Boolean).join(', ')],['Verified on',when(row.verified_at)]]}/>}
     {!needsKyc&&<p className="ck-note">This service needs only the form and payment. No KYC is taken.</p>}
     {row.kyc==='verified'&&!readOnly&&<><div className="ck-actions">{row.saved&&!details&&<button disabled={!!busy} onClick={open}>{busy==='open'?'Opening…':'Show full details'}</button>}
      {details&&<button className="secondary" onClick={()=>D(null)}>Hide details</button>}
      {!row.saved&&<button disabled={!!busy} onClick={sync}>{busy==='sync'?'Getting details…':'Get details from Digio'}</button>}</div>
      <p className="ck-note">{row.saved?'DigiLocker shares only the last 4 digits of Aadhaar. Each opening is recorded with your account and the time.':'This customer was verified, but their details are not saved here yet.'}</p></>}
     {needsKyc&&row.kyc!=='verified'&&!readOnly&&<div className="ck-actions">{row.kyc_id&&row.kyc!=='rejected'&&<button className="secondary" disabled={!!busy} onClick={sync}>{busy==='sync'?'Checking…':'Check with Digio'}</button>}
      {row.kyc_id&&row.payment_status==='paid'&&<button className="secondary" disabled={!!busy} onClick={reset}>{busy==='reset'?'Restarting…':'Restart KYC'}</button>}</div>}
     {row.needs_approval&&!readOnly&&<div className="ck-actions"><button disabled={!!busy} onClick={approve}>Approve agreement preparation</button></div>}</section>
    <section><h3>Documents</h3><Documents {...{row,file,act,busy,reload,readOnly}}/></section>
    {!row.claimed&&row.payment_status==='paid'&&!readOnly&&<section><h3>Customer’s private link</h3><p>Opens this customer’s next step, without a new payment.</p>
     <div className="ck-actions"><button className="secondary" disabled={!!busy} onClick={makeLink}>{busy==='link'?'Creating…':link?'Copy again':'Create and copy link'}</button></div>
     {link&&<input className="ck-link" readOnly value={link} aria-label="Private link" onFocus={e=>e.target.select()}/>}</section>}
   </div><div>
    <section><h3>Client</h3><Facts items={[['Business',row.business],['Billing name',row.billing.name],['GSTIN',row.billing.gstin],['Billing address',row.billing.address],['Service',service(row)],['Centre',CENTRES[row.centre]||row.centre]]}/></section>
    <section><h3>Payment</h3><Facts items={[['Amount',money(row.amount_paise)],['Status',row.payment_status.replaceAll('_',' ')],['Paid on',when(row.paid_at)],['Razorpay payment',row.payment_id],['Booking reference',row.order_id]]}/></section>
    <section><h3>Timeline</h3>{file?<ol className="ck-log">{file.timeline.map((x,i)=><li key={i}><b>{x.label}</b><span>{when(x.at)}{x.by?' by '+x.by:''}</span></li>)}</ol>:<p role="status">Loading timeline…</p>}</section>
   </div></div>
  </div></dialog>;
}
export default function DigioKycAdmin({readOnly=false}){
 const [data,R]=useState(last),[busy,B]=useState(false),[error,E]=useState(''),[tab,T]=useState('all'),[q,Q]=useState(''),[openId,O]=useState(null),[page,P]=useState(1);
 const turn=useRef(0),checked=useRef(new Set());
 async function load(){
  const mine=++turn.current;B(true);E('');
  try{const next=await api('?page='+page);if(mine!==turn.current)return;if(page===1)last=next;R(next);return next}
  catch(e){if(mine===turn.current)E(e.message)}finally{if(mine===turn.current)B(false)}
 }
 useEffect(()=>{
  let alive=true;
  load().then(async first=>{
   if(readOnly)return;
   // A customer may finish KYC and close the tab. Ask Digio about the newest few waiting
   // ones, so their status and details arrive without anyone pressing a button.
   const waiting=(first?.rows||[]).filter(x=>x.kyc_id&&['pending','review'].includes(x.kyc)&&!checked.current.has(x.id)&&Date.now()-Date.parse(x.consent_at)<7*86400000).slice(0,5);
   if(!waiting.length)return;
   waiting.forEach(x=>checked.current.add(x.id));
   const results=await Promise.allSettled(waiting.map(x=>api('/'+x.id+'/sync','POST')));
   if(alive&&results.some((r,i)=>r.status==='fulfilled'&&r.value.status!==waiting[i].kyc))load();
  });
  return()=>{alive=false;turn.current++};
 },[page]);
 const rows=data?.rows||[];
 const found=useMemo(()=>{const s=q.trim().toLowerCase();return s?rows.filter(x=>[x.name,x.email,x.phone,x.business,x.billing.name,x.billing.gstin,x.payment_id,x.order_id,x.saved?.pan_last4,x.saved?.aadhaar_last4,service(x)].join(' ').toLowerCase().includes(s)):rows},[rows,q]);
 const shown=found.filter(x=>inTab(x,tab)),current=rows.find(x=>x.id===openId);
 return <section className="ck">
  <div className="ck-head"><div><h1>Clients & KYC</h1><p>Every paid customer, with their stage and verified details.</p></div>
   <div className="ck-actions"><button className="secondary" disabled={!shown.length} onClick={()=>exportCsv(shown)}><Download size={15}/> Export list</button><button className="secondary" onClick={load} disabled={busy}><RefreshCw size={15}/> {busy?'Refreshing…':'Refresh'}</button></div></div>
  {error&&<p role="alert" className="alert error">{error}</p>}
  {STORAGE[data?.storage]&&<p role="status" className="alert">{STORAGE[data.storage]}</p>}
  <div className="ck-bar"><label className="ck-search"><Search size={16} aria-hidden="true"/><input type="search" value={q} onChange={e=>Q(e.target.value)} placeholder="Name, phone, email, GSTIN or payment ID" aria-label="Search clients"/></label>
   <div className="ck-tabs">{TABS.map(([k,name])=><button type="button" key={k} aria-pressed={tab===k} onClick={()=>T(k)}>{name} <span>{found.filter(x=>inTab(x,k)).length}</span></button>)}</div></div>
  <div className="ck-table"><table><thead><tr><th>Client</th><th>Service</th><th>Stage</th><th>Verified ID</th><th>Paid</th></tr></thead><tbody>
   {shown.map(x=><tr key={x.id} onClick={()=>O(x.id)}>
    <td data-label="Client"><button type="button" className="ck-open" onClick={e=>{e.stopPropagation();O(x.id)}}>{x.name||x.email}</button><small>{x.phone}</small><small>{x.email}</small></td>
    <td data-label="Service">{service(x)}<small>{CENTRES[x.centre]||x.centre}</small></td>
    <td data-label="Stage"><Track steps={x.steps}/><small>{x.stage==='kyc'?KYC[x.kyc]:NOW[x.stage]}</small></td>
    <td data-label="Verified ID">{x.saved?<>PAN …{x.saved.pan_last4||'none'}<small>Aadhaar …{x.saved.aadhaar_last4||'none'}</small></>:<small>{x.kyc==='verified'?'Verified, details not saved':x.kyc==='not_required'?'Not needed':'Not yet'}</small>}</td>
    <td data-label="Paid">{money(x.amount_paise)}<small>{when(x.paid_at)}</small></td></tr>)}
   {!shown.length&&<tr className="ck-empty"><td colSpan={5}>{busy&&!data?'Loading clients…':q?'No client matches this search.':'No clients in this stage.'}</td></tr>}
  </tbody></table></div>
  {(page>1||data?.more)&&<div className="ck-actions"><button className="secondary" disabled={page===1||busy} onClick={()=>P(p=>p-1)}>Newer</button><button className="secondary" disabled={!data?.more||busy} onClick={()=>P(p=>p+1)}>Older</button></div>}
  {current&&<Client readOnly={readOnly} key={current.id} row={current} onClose={()=>O(null)} onChange={load}/>}
 </section>;
}
