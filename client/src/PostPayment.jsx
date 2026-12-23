import React,{useEffect,useState} from 'react';
import {loadDigio,launchDigio} from './digio-web.js';
import bridge from './live-bridge.js';
import VoAgreementSteps from './VoAgreementSteps.jsx';
import './post-payment.css';
function retrieve(order){try{
 const match=/^#livance_onboarding=([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/i.exec(location.hash);
 if(match&&match[1]===order){sessionStorage.setItem('livance-pending-claim',JSON.stringify({id:order,token:match[2]}));history.replaceState(null,'',location.pathname+location.search);}
 const v=JSON.parse(sessionStorage.getItem('livance-pending-claim')||'null');return v?.id===order?v:null;
 }catch{return null;}}
function Steps({state,contractStep}){
 const full=state.policy?.agreement;
 const direct=!state.policy?.kyc;
 const labels=full?['Payment','KYC','Agreement','eSign','Account']:direct?['Payment','Account']:['Payment','KYC','Account'];
 const current=direct?1:state.kyc!=='verified'?1:!full?2:state.esign==='verified'||state.activation==='activated'?4:contractStep;
 return <ol className="journey" aria-label="Your progress">{labels.map((label,i)=>
  <li key={label} className={i<current?'done':''} aria-current={current===i?'step':undefined}>
   <span aria-hidden="true">{i<current?'✓':i+1}</span>{label}
  </li>)}</ol>;
}
export default function PostPayment(){
 const [contractStep,setContractStep]=useState(2);
 const query=new URLSearchParams(location.search);
 const [order]=useState(()=>{
  if(query.has('order'))return query.get('order');
  try{return JSON.parse(sessionStorage.getItem('livance-pending-claim')||'null')?.id}catch{return null}
 });
 const [recover,setRecover]=useState(query.has('resume')||!query.has('order'));
 const [progress,report]=useState('Checking your last payment…');
 const [round,retry]=useState(0);
 const [claim]=useState(()=>retrieve(order));
 const [state,setState]=useState(null),[error,setError]=useState(''),[working,setWorking]=useState(false);
 const [mail,setMail]=useState('pending');
 
 const [consent,setConsent]=useState(false);
 const sending=React.useRef(false);
 const [opening,setOpening]=useState(false);
 const [sdkError,setSdkError]=useState('');
 useEffect(()=>{
  if(consent&&state?.digioEnvironment&&state.kyc==='not_started'){
   loadDigio(state.digioEnvironment).catch(()=>{});
  }
 },[consent,state?.digioEnvironment,state?.kyc]);
 const launchLock=React.useRef(false);
 const popup=React.useRef(null);
 const inFlight=React.useRef(false),lastCheck=React.useRef(0);
 async function receipt(){
  if(sending.current)return;
  sending.current=true;setMail('sending');
  try{
   const r=await fetch('/api/v2/guest/'+encodeURIComponent(order)+'/receipt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({claim_token:claim.token})});
   if(!r.ok)throw Error();
   setMail((await r.json()).status);
  }catch{setMail('failed')}finally{sending.current=false}
 }
 async function refresh(sync=true,phase=state?.kyc){
  if(inFlight.current||!claim)return;
  inFlight.current=true;setWorking(true);setError('');
  try{
   if(sync&&['pending','review'].includes(phase)&&Date.now()-lastCheck.current>12500){
    lastCheck.current=Date.now();
    await bridge.digioStatus({attempt:state.attempt,claim_token:claim.token});
   }
   const result=await bridge.guestOnboarding(order,claim.token);
   if(result.payment!=='verified')throw Error('Waiting for payment verification.');
   setState(result);
   
  }catch(e){setError(e.message)}finally{inFlight.current=false;setWorking(false)}
 }
 useEffect(()=>{
  if(!claim||!recover)return;
  let active=true,timer;
  async function check(n){
   let stop=false;
   try{
    const row=await bridge.guestStatus(order,claim.token);
    if(!active)return;
    if(row.status==='paid'&&row.id===order){
     try{sessionStorage.setItem('livance-last-paid-order',order)}catch{}
     history.replaceState(null,'','/onboarding?order='+encodeURIComponent(order));
     setRecover(false);return;
    }
    stop=['refunded','refund_pending','cancelled_no_refund','partially_refunded','refund_failed'].includes(row.status);
    report(stop?'This payment needs support. Contact Livance with your reference.':row.status==='authorized'?'Razorpay has authorized the payment. Waiting for capture.':'Capture is not confirmed yet. Check your payment status before continuing.');
   }catch(e){
    if(!active)return;
    stop=[400,401,403,404].includes(e.status);
    report(e.status===404?'This tab cannot access that order. Open the secure receipt link or contact Livance.':e.status===503?'The payment record is unavailable. Check the server log and retry.':'Payment verification is delayed. Keep this tab open.');
   }
   if(!stop&&n<3)timer=setTimeout(()=>check(n+1),[2000,4000,8000][n]);
   else retryState(false);
  }
  retryState(true);check(0);
  return()=>{active=false;clearTimeout(timer)};
 },[recover,claim,round]);
 const [polling,retryState]=useState(true);
 useEffect(()=>{
  if(!claim){setError('Open the secure link in your receipt email or contact Livance for assistance.');return;}
  if(!recover)refresh(false);
 },[recover]);
 useEffect(()=>{if(state?.payment==='verified')receipt()},[state?.payment]);
 useEffect(()=>{
  if(!['pending','review','admin_review'].includes(state?.kyc))return;
  const tick=()=>{if(!document.hidden)refresh()};
  const timer=setInterval(tick,state.kyc==='pending'?15000:60000);
  window.addEventListener('focus',tick);document.addEventListener('visibilitychange',tick);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('focus',tick)};
 },[state?.kyc]);
 async function startKyc(){
  if(launchLock.current||inFlight.current||!state?.attempt||(!consent&&state.kyc!=='pending')||!['not_started','pending'].includes(state.kyc))return;
  launchLock.current=true;setOpening(true);setSdkError('');
  setWorking(true);inFlight.current=true;setError('');
  try{
   if(state.digioEnvironment)await loadDigio(state.digioEnvironment);
   let r;
   try{
    r=await bridge.digioStart({attempt:state.attempt,claim_token:claim.token,consent:true});
   }catch(problem){
    // Recover a completed write after a lost response without creating a second KYC.
    if(problem.status && problem.status<500)throw problem;
    const current=await bridge.guestOnboarding(order,claim.token).catch(()=>null);
    if(current?.payment==='verified'&&current.kyc!=='not_started'){
     setState(current);
     if(current.kyc==='pending')setError('Verification is saved. Reopen Digio to continue here.');
     return;
    }
    if(!problem.status)throw Error('Connection interrupted. Check status before retrying. Do not pay again.');
    throw problem;
   }
   if(r.access_token)popup.current={id:r.request_id,token:r.access_token,until:Date.now()+120000};
   else if(r.resumed&&popup.current?.id===r.request_id&&popup.current.until>Date.now())r.access_token=popup.current.token;
   if(r.status==='pending'){
    setState(s=>({...s,kyc:'pending'}));
    try{await launchDigio(r,()=>{if(!document.hidden)refresh(true,'pending')});}catch(e){setSdkError(e.message)}
   }else{
    const next=await bridge.guestOnboarding(order,claim.token);
    if(next.payment==='verified'){setState(next);}
   }
  }catch(e){setError(e.message)}finally{setOpening(false);launchLock.current=false;inFlight.current=false;setWorking(false)}
 }
 // Rooms and day passes have no KYC step. The server decides this for each service.
 const direct=state?.kyc==='not_required'&&state.activation==='ready_for_account';
 const verified=state?.kyc==='verified';
 const pending=state?.kyc==='pending';
 const info={
  not_started:consent?'Ready to start verification.':'Select the consent box to start verification.',
  pending:'Verification is pending. Complete Digio KYC and check again.',
  verified:'Identity verified.',
  review:'Digio is reviewing your submission. This page checks automatically.',
  admin_review:'Livance is reviewing your verification. No further action is needed yet.',
  rejected:'Verification was rejected. Contact Livance with your booking reference.',
  expired:'This verification link expired. Contact Livance for a new request.'
 };
 return <main className="onboarding-shell"><header className="onboarding-header"><a href="/" className="onboarding-logo">Livance<span>.</span></a><span>Secure customer onboarding</span></header>
 <article className="onboarding-card verification-card">{state?.payment==='verified'&&<><Steps state={state} contractStep={contractStep}/>
 <div className="pay-confirm"><span aria-hidden="true">✓</span><div><h1>Payment successful</h1><p className="paid-service">{state.service.replaceAll('_',' ')}</p></div><strong>₹{(state.amount/100).toLocaleString('en-IN')}</strong></div>
 {state.trial&&<p className="trial-disclosure">Real payment · Sandbox verification · No reservation</p>}
 {state.test&&<p className="trial-disclosure">Test payment · No reservation</p>}</>}
 {error&&claim&&!state&&<button disabled={working} onClick={()=>refresh(false)}>Retry secure status</button>}
 {error&&<p role="alert" className="onboarding-error">{error}</p>}
 {recover&&claim&&<><h1>Checking your payment</h1><p role="status">{progress}</p><p>Do not pay again. We’ll open the next step once Livance confirms capture.</p>
 <p className="onboarding-note">Booking reference · {order}</p>
 <button disabled={polling} onClick={()=>retry(r=>r+1)}>{polling?'Checking…':'Check payment status'}</button> <a href="/contact">Contact Livance</a></>}
 {!recover&&!state&&!error&&<p role="status">Loading your secure onboarding status…</p>}
 {state&&<><div className="mail-state" role="status">{mail==='original'?'Original payment recovered. No new charge.':mail==='disabled'?'Email is off. Keep this tab open until you finish.':mail==='sent'?'Receipt sent to your email.':mail==='failed'?'We couldn’t confirm receipt delivery. Your payment is saved.':'Receipt delivery in progress.'}
 {mail==='failed'&&<button className="onboarding-secondary" onClick={receipt}>Check receipt delivery</button>}</div>
 { direct?<section className="onboarding-direct"><h2>Sign in to see your booking</h2><p>Use the email you gave while booking. We’ll link this payment to your account.</p><a className="onboarding-account-link" href={'/user-login#livance_claim='+claim.id+'.'+claim.token}>Sign In / Create Account</a></section>:verified?(state.policy?.agreement?<VoAgreementSteps onProgress={setContractStep} trial={state.trial} onComplete={()=>setState(s=>({...s,activation:'activated'}))} order={claim.id} claim={claim.token}/>:<><h2>{state.trial?'Sandbox verification complete':'Identity verified'}</h2><p>Your Digio verification is complete. Your payment remains confirmed. Sign in or create an account to securely link your payment.</p><a className="onboarding-account-link" href={'/user-login#livance_claim='+claim.id+'.'+claim.token}>Sign In / Create Account</a></>):<section className="digio-panel">
 <h2>Verify your identity with Digio</h2>
 {sdkError&&pending&&<p role="alert">{sdkError}</p>}
 <p>Confirm your consent to open DigiLocker through Digio. Return here once you finish.</p>
 <label className="digio-check"><input id="digio-consent" type="checkbox" checked={consent||pending||verified||['review','admin_review'].includes(state.kyc)} disabled={working||state.kyc!=='not_started'} onChange={e=>setConsent(e.target.checked)}/>
 <span>I consent to identity verification through Digio for this service. Livance will keep my verified name, date of birth, gender, father’s name, address, PAN and the last 4 digits of my Aadhaar, encrypted, as my KYC record. I agree to the <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label>
 <p role="status" className={verified?'kyc-ok':''}>{opening?'Preparing secure DigiLocker verification…':working?'Checking verification…':info[state.kyc]||'Contact Livance for help with verification.'}</p>
 {!verified&&<><div className="digio-buttons">
 <button disabled={working||!(pending||state.kyc==='not_started'&&consent)} onClick={startKyc}>{opening?'Opening Digio…':pending?'Reopen Digio verification':'Start Digio verification'}</button>
 <button className="outline" disabled={working} onClick={()=>refresh()}>Check status</button>
 </div>
 <p>This page checks for updates automatically after you start.</p></>}
 </section>}
  <p className="onboarding-note">Booking reference · {order}<br/> <a href="/contact">Get help</a></p></>}
 {!state&&error&&<a href="/contact">Contact Livance</a>}
 </article></main>;
}
