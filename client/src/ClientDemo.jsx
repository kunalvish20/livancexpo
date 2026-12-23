import React,{useEffect,useState} from 'react';
import bridge from './live-bridge.js';
import './post-payment.css';
export default function ClientDemo(){
 const [fixed,setFixed]=useState(false);
 const [ready,setReady]=useState(false),[error,setError]=useState(''),[price,setPrice]=useState(null),[preparing,setPreparing]=useState(false);
 useEffect(()=>{
  bridge.guestConfig().then(async config=>{
   if(location.pathname.startsWith('/dedicated-seats')?!config.enabled:!config.demo||config.mode!=='test'||!config.enabled)throw Error(config.reason||'This demo requires a separate test deployment.');
   bridge.checkoutAvailability=config;setFixed(config.fixed);bridge.checkoutAmount=config.fixed?100:null;window.LIVANCE_CHECKOUT={};
   const script=document.createElement('script');
   script.src='/site/guest-payment.js';
   script.onload=()=>window.LIVANCE_CHECKOUT.startGuest?setReady(true):setError('Check your demo configuration.');
   script.onerror=()=>setError('Reload to retry loading checkout.');
   document.head.append(script);
   window.LIVANCE_RAZORPAY.preload().catch(()=>{});
  }).catch(e=>setError(e.message));
 },[]);
 function values(){
  const f=new FormData(document.querySelector('#desk'));
  const customer={name:f.get('name').trim(),phone:f.get('phone').trim(),email:f.get('email').trim()};
  return [{kind:'dedicated_desk',centre:f.get('centre'),params:{}},{name:customer.name},customer];
 }
 async function prepare(event){
  const box=event.target,form=box.form;
  if(!box.checked||!form.reportValidity()){box.checked=false;return}
  const args=values();
  setError('');setPreparing(true);
  try{
   const order=await window.LIVANCE_CHECKOUT.prepareGuest(...args);
   if(box.checked&&JSON.stringify(values())===JSON.stringify(args))setPrice(order.amount_paise);
  }catch(e){setError(e.message);box.checked=false}
  finally{setPreparing(false)}
 }
 function pay(e){
  e.preventDefault();
  if(!price)return;
  window.LIVANCE_CHECKOUT.startGuest(...values(),price,()=>{
   const {id}=JSON.parse(sessionStorage.getItem('livance-pending-claim'));
   location.assign('/onboarding?order='+encodeURIComponent(id));
  });
 }
 const live=location.pathname.startsWith('/dedicated-seats');
 return <main className="onboarding-shell"><header className="onboarding-header"><a className="onboarding-logo" href="/">Livance<span>.</span></a>{live?'Secure checkout':'Sandbox'}</header>
 <article className="onboarding-card"><h1>{live?'Dedicated desk':'Booking demo'}</h1>{!live&&<p>Test payments only. Use fictional details and your designated test mailbox. No seats are allocated.</p>}
 {error&&<p role="alert">{error}</p>}
 {ready&&<><nav style={{display:'flex',gap:16,flexWrap:'wrap'}}><a href="/book">Meeting Room</a><a href="/book?type=day_pass">Day Pass</a><a href="/virtual-office">Virtual Office</a></nav>
 <form id="desk" onFocus={e=>{if(['name','email','phone'].includes(e.target.name))window.LIVANCE_CHECKOUT.prewarm?.({kind:'dedicated_desk',centre:e.currentTarget.elements.centre.value,params:{}})}} onSubmit={pay} onInput={e=>{if(e.target.id!=='agree'){document.querySelector('#agree').checked=false;setPrice(null)}}}>
 <p>{bridge.checkoutAvailability?.trial?'Real ₹1 payment · Sandbox KYC and eSign only. No desk is allocated.':fixed?'Dedicated desk · ₹1 special checkout. Review your plan terms before continuing.':live?'One desk · 12 months from activation. Pay the first month with GST and a refundable two-month deposit now. Remaining months billed separately.':'One desk · 12 months · sample price ₹118 including GST'}</p>
 <style>{'#desk input:not([type=checkbox]),#desk select{box-sizing:border-box;display:block;width:100%;margin:6px 0 14px;padding:12px;border:1px solid #cdd9ee;border-radius:8px;font:inherit}'}</style>
 <label>Location<select name="centre"><option value="gurugram">Gurugram</option><option value="ghitorni">New Delhi</option></select></label>
 <label>Name<input name="name" required minLength={2}/></label><label>Email<input name="email" type="email" required/></label><label>Mobile<input name="phone" type="tel" pattern="[6-9][0-9]{9}" required/></label>
 <label className="onboarding-consent"><input id="agree" required type="checkbox" onChange={e=>{setPrice(null);prepare(e)}}/> I accept the <a href="/terms" target="_blank">terms</a> and consent to identity verification after payment. Show my total.</label>
 <button id="pay-btn" disabled={!price}>{price?'Pay ₹'+price/100+(live?' securely':' in test mode'):preparing?'Getting your total…':'Confirm details above to see price'}</button><p id="pay-err" role="status" hidden/></form></>}
 </article></main>
}
