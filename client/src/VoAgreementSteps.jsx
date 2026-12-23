import React,{useEffect,useState,useRef} from 'react';
import {launchDigio} from './digio-web.js';
const ENDPOINT='/api/v2/agreements';
async function call(path,order,claim,extra={}){
 const response=await fetch(ENDPOINT+path,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({order_id:order,claim_token:claim,...extra})});
 if(path==='/preview'&&response.ok)return response.blob();
 const payload=await response.json().catch(()=>({}));if(!response.ok)throw Error(payload.error||'Agreement service is unavailable.');return payload;
}
export default function VoAgreementSteps({order,claim,onComplete,onProgress,trial=false}){
 const[status,setStatus]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[accepted,setAccepted]=useState(false),[reviewed,setReviewed]=useState(false);
 const[stage,setStage]=useState('');
 useEffect(()=>{
  let active=true;
  async function load(){
   const state=await call('/status',order,claim);
   if(state.configured&&!state.agreement)state.agreement=await call('/prepare',order,claim);
   if(active)setStatus(state);
  }
  load().catch(e=>{if(active)setMessage(e.message)});
  return()=>{active=false};
 },[order,claim]);
 async function preview(){
  setBusy(true);setMessage('');
  try{
   const file=await call('/preview',order,claim);
   const url=URL.createObjectURL(file);
   const link=document.createElement('a');link.href=url;link.download='Livance-agreement.pdf';link.click();
   setTimeout(()=>URL.revokeObjectURL(url),60000);setReviewed(true);
  }catch(e){setMessage(e.message)}finally{setBusy(false)}
 }
 const checking=useRef(false);
 async function execute(path,extra={}){
  if(checking.current)return;
  checking.current=path==='/verify-sign';
  setBusy(true);setMessage('');try{
  const result=await call(path,order,claim,extra);
  if(result.status==='trial_signed'){setStage('trial_signed');return;}
  if(result.status==='activated'){onComplete?.();setStage('activated');}
  else if(path==='/request-sign'){
   setStatus(s=>({...s,agreement:{...s.agreement,sign_requested:true}}));
   await launchDigio(result,()=>execute('/verify-sign'));
   return;
  }
  if(path==='/verify-sign'&&result.status==='pending')return;
  const next=await call('/status',order,claim);setStatus(next);
 }catch(e){setMessage(e.message)}finally{if(path==='/verify-sign')checking.current=false;setBusy(false)}}
 const item=status?.agreement;
 useEffect(()=>{onProgress?.(item?.activated||stage==='activated'||stage==='trial_signed'||(trial&&item?.signed)?4:item?.accepted_at?3:2)},[item,trial,stage,onProgress]);
 useEffect(()=>{
  if(stage==='trial_signed'||(trial&&item?.signed)||!item?.sign_requested||item.activated||busy||message)return;
  const timer=setTimeout(()=>{if(!document.hidden)execute('/verify-sign')},30000);
  const focus=()=>{if(!document.hidden)execute('/verify-sign')};
  document.addEventListener('visibilitychange',focus);
  return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',focus)};
 },[item,busy,message,trial,stage]);
 return <div className="vo-signing-steps"><h2>Agreement & Aadhaar eSign</h2><p>{trial?'Sandbox agreement for testing only. Signing does not activate a service.':'Review your approved service agreement, accept it explicitly, and sign using Digio.'} Payment will not be repeated.</p>
 {message&&<p className="onboarding-error" role="status">{message}</p>}
 {!status&&message&&<p>Keep your payment reference. <a href="/contact">Contact Livance</a> for help with your agreement.</p>}
 {!status&&!message&&<p>Preparing your agreement…</p>}
 {status&&!status.configured&&!item?.activated&&<div className="lv-action"><h3>Agreement pending with Livance</h3><p>Your payment and identity are verified. Keep your reference and return using your receipt email. Contact Livance to request the approved agreement.</p><a href="/contact">Contact Livance</a></div>}
 {status?.configured&&!item&&<button disabled={busy} onClick={()=>execute('/prepare')}>Prepare agreement for review</button>}
 {item&&!item.review_hash&&!item.activated&&<p>Your earlier agreement needs a Livance review. <a href="/contact">Request help</a></p>}
 {status?.configured&&item?.review_hash&&!item.accepted_at&&<><p><strong>Agreement version:</strong> {item.template_version}</p><button disabled={busy} onClick={preview}>Download your agreement for review</button><label className="onboarding-consent"><input type="checkbox" disabled={!reviewed||busy} checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> I have reviewed and accept this exact agreement version.</label><button disabled={busy||!accepted||!reviewed} onClick={()=>execute('/accept',{consent:true,hash:item.review_hash,version:item.template_version})}>Accept agreement</button></>}
 {status?.configured&&item?.accepted_at&&!item.signed&&!item.sign_requested&&<button disabled={busy} onClick={()=>execute('/request-sign')}>Request Aadhaar eSign via Digio</button>}
 {status?.configured&&item?.sign_requested&&!item.activated&&!(trial&&(item.signed||stage==='trial_signed'))&&<><p>{message?'Your signing reference is saved. If you already signed, check the signature again.':'Your Digio signing request is active. Continue in the Digio popup.'}</p><button disabled={busy} onClick={()=>execute('/request-sign')}>Reopen Digio signing</button><button disabled={busy} onClick={()=>execute('/verify-sign')}>{trial?'Check sandbox signature':'Verify Digio signing & activate'}</button></>}
 {trial&&(stage==='trial_signed'||item?.signed)&&<><p role="status">Sandbox signature verified. No service was activated.</p><a className="onboarding-account-link" href={'/user-login#livance_claim='+order+'.'+claim}>Sign In / Create Account</a></>}
 {(stage==='activated'||item?.activated)&&<><p role="status">Your service has been activated after verified Aadhaar eSign.</p><a className="onboarding-account-link" href={'/user-login#livance_claim='+order+'.'+claim}>Sign In / Create Account</a></>}
 </div>;
}
