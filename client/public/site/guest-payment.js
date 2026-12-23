/* Guest payment-first flow. Data is never marked paid by the browser. */
(() => {
 const bridge=window.parent?.LIVANCE_BRIDGE,host=window.parent?.LIVANCE_RAZORPAY;
 if(!bridge?.enabled||!host||!window.LIVANCE_CHECKOUT||bridge.testCheck)return;
 let busy=false, revision=0;
 document.addEventListener('input',event=>{
  if(event.target.matches('input,textarea,select'))revision++;
 },true);
 let prepared=null;
 const coupon=()=>(document.querySelector('#cp-code')?.dataset.code||'').trim().toUpperCase();
 function signature(selection,billing,customer,code){return JSON.stringify({selection,billing,customer:{name:String(customer.name||'').trim(),email:String(customer.email||'').trim().toLowerCase(),phone:String(customer.phone||'')},coupon_code:code},(_,value)=>value&&typeof value==='object'&&!Array.isArray(value)
   ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);}
 // The slowest step, creating the Razorpay order, starts as soon as the service choice
 // is known. It sends no customer details. The final details, price and consent are
 // still checked by the server when Terms are accepted.
 let early=null;
 const choice=(selection,code)=>signature({kind:selection.kind,centre:selection.centre,params:selection.params},null,{},code);
 function prewarm(selection){
  if(!bridge.guestPrepare||!selection?.kind)return;
  const code=coupon(),key=choice(selection,code);
  if(early?.key===key&&Date.now()<early.until)return;
  const attempt=crypto.randomUUID();
  const entry=early={key,attempt,until:Date.now()+900000,used:false};
  entry.token=bridge.guestPrepare({attempt,selection:{kind:selection.kind,centre:selection.centre,params:selection.params},coupon_code:code})
   .then(result=>result.prepared,()=>null);
 }
 function takeEarly(selection,code){
  if(!early||early.used||early.key!==choice(selection,code)||Date.now()>=early.until)return null;
  early.used=true;return early;
 }
 function requestPrepared(selection,billing,customer,code){
  const fingerprint=signature(selection,billing,customer,code);
  if(prepared?.fingerprint===fingerprint&&Date.now()<prepared.refreshAt)return prepared;
  const key='livance-guest-attempt:v2:'+(bridge.checkoutAvailability?.trial?'sandbox:':'')+String(bridge.checkoutAmount??'standard')+':'+fingerprint;
  let intent;try{intent=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
  let head=null;
  if(!intent?.attempt||!intent?.token){head=takeEarly(selection,code);intent={attempt:head?.attempt||crypto.randomUUID(),token:randomToken(),customer_email:customer.email.trim().toLowerCase(),customer_phone:customer.phone};sessionStorage.setItem(key,JSON.stringify(intent));}
  const send=prepared=>bridge.guestOrder({selection,billing,coupon_code:code,customer,termsAccepted:true,attempt:intent.attempt,claim_token:intent.token,...(prepared?{prepared}:{})});
  const promise=head?head.token.then(send):send();
  const entry=prepared={fingerprint,key,intent,promise,refreshAt:Infinity};
  promise.then(order=>{
   // A created order stays usable while its reservation lasts, so Pay opens without
   // another network round trip. Any other status is rechecked after a minute.
   entry.refreshAt=Date.now()+60000;
   if(order.status==='created'){entry.ready=order;entry.refreshAt=Date.now()+600000;}
   if(order.hold_until)entry.refreshAt=Math.min(entry.refreshAt,Date.parse(order.hold_until)-5000);
  },()=>{});
  promise.catch(()=>{if(prepared===entry)prepared=null;});
  return prepared;
 }
 // After Razorpay closes or fails, ask the server for the order's real status before the
 // next Pay click, so a payment that did go through is never charged again.
 function recheck(selection,billing,customer,code,entry){
  if(prepared!==entry||entry.paid)return;
  prepared=null;requestPrepared(selection,billing,customer,code);
 }
 // Prepares a server-authoritative order once the customer has checked consent.
 // Invoked on the final review step, not on every keystroke.
 function prepareGuest(selection,billing,customer){
  if(!document.querySelector('#agree')?.checked||!customer?.email||!customer?.phone||!customer?.name)return Promise.resolve(null);
  host.preload().catch(()=>{});
  const request=requestPrepared(selection,billing,customer,coupon());
  const button=document.querySelector('#pay-btn');
  if(button&&!busy){
   button.dataset.orderState='preparing';
   request.promise.then(order=>{
    if(prepared===request&&button.isConnected)button.dataset.orderState=order.status;
   },()=>{if(button.isConnected)button.dataset.orderState='retry';});
  }
  return request.promise;
 }
 const money=v=>'₹'+(Number(v||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const msg=(s,error=false)=>{const el=document.querySelector('#pay-err');if(el){el.hidden=false;el.className=error?'alert error':'small muted';el.textContent=s;}else if(error)console.error('[guest checkout]',s);};
 const store=(id,secret,email)=>{try{sessionStorage.setItem('livance-pending-claim',JSON.stringify({id,token:secret,email:String(email||'').trim().toLowerCase()}));}catch{}};
 // Mark this tab's payment only after the server confirms it was captured.
 // This prevents an accidental second payment while the customer creates an account.
 const markPaid=id=>{if(prepared)prepared.paid=true;try{sessionStorage.setItem('livance-last-paid-order',String(id));}catch{}};
 const alreadyPaid=()=>{try{const claim=JSON.parse(sessionStorage.getItem('livance-pending-claim')||'null');return Boolean(claim?.id&&claim.id===sessionStorage.getItem('livance-last-paid-order'));}catch{return false;}};
 const clearAttempt=k=>{try{sessionStorage.removeItem(k);}catch{}};
 async function startGuest(selection,billing,customer,estimate,onVerified){
  if(busy)return;
  if(alreadyPaid()&&prepared?.paid){msg('Your payment is saved.');onVerified();return;}
  if(!customer?.email||!customer?.phone||!customer?.name){msg('Fill your name, email and mobile first.',true);return;}
  const termsAccepted=document.querySelector('#agree')?.checked===true;
  if(!termsAccepted){msg('Please accept the purchase terms, privacy and refund policies before paying.',true);return;}
  const button=document.querySelector('#pay-btn'),label=button?.textContent;
  const coupon_code=coupon();
  const release=()=>{busy=false;if(button?.isConnected){button.disabled=false;button.removeAttribute('aria-busy');button.textContent=label;}};
  let verifying=false;
  const resume=()=>window.parent.location.assign('/onboarding?order='+encodeURIComponent(order.id)+'&resume=1');
  let order;
  const clickStarted=performance.now(), clickedRevision=revision;
  busy=true;if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='Checking final amount…';}
  try{
  const request=requestPrepared(selection,billing,customer,coupon_code);
  const {intent,key}=request;
   // Instant feedback on click. Razorpay SDK loads concurrently with the trusted server order.
   // Never charge with an amount constructed in the browser.
   const sdk=host.ready?.()?null:host.preload().then(()=>performance.now());
   sdk?.catch(()=>{});
   msg('Opening secure payment…');
   order=request.ready || await request.promise;
   const orderReady=performance.now();
   if(!Number.isInteger(order.amount_paise)||order.amount_paise<=0)throw Error('The server did not provide a valid amount.');
   if(bridge.checkoutAmount===100&&order.amount_paise!==100)throw Error('Price changed. Refresh before paying.');
   if(Number.isInteger(estimate)&&estimate!==order.amount_paise && !window.confirm('The confirmed price is '+money(order.amount_paise)+'. Continue?')){msg('No payment started. Review the updated total.');release();return;}
   store(order.id,intent.token,customer.email);
   if(order.status==='paid'){markPaid(order.id);clearAttempt(key);release();onVerified();return;}
   if(order.status==='authorized'){verifying=true;resume();return;}
   if(order.status==='expired'){prepared=null;clearAttempt(key);}
   if(!['created','failed'].includes(order.status))throw Error('This checkout has ended. Contact Livance before paying again.');
   const sdkReady=sdk?Math.max(clickStarted,await sdk):clickStarted;
   if(revision!==clickedRevision||button&&!button.isConnected||!document.querySelector('#agree')?.checked||coupon()!==coupon_code||prepared!==request){
    release();msg('Details changed. Please review and retry.',true);return;
   }
   if(order.hold_until&&!(Date.parse(order.hold_until)>Date.now()+5000)){
    prepared=null;clearAttempt(key);release();msg('Reservation expired. Please check availability again.',true);return;
   }
   if(button?.isConnected)button.textContent='Opening secure payment…';
   performance.mark('livance-checkout-dispatch');
   host.open({key:order.key_id,order_id:order.razorpay_order_id,amount:order.amount_paise,currency:'INR',
     name:'Livance',description:(order.key_id?.startsWith('rzp_test_')?'Test only · ':'Livance booking · ')+money(order.amount_paise),
     prefill:{name:customer.name,email:customer.email,contact:customer.phone},theme:{color:'#D9692A'},retry:{enabled:true},
     handler:async response=>{
       if(verifying)return;
       verifying=true;
       if(button){button.disabled=true;button.textContent='Verifying ₹'+order.amount_paise/100+' payment…';}
       msg('Checking payment status. Do not pay again.');
       const timer=setTimeout(resume,8000);
       try{
        const updated=await bridge.guestVerify({id:order.id,claim_token:intent.token,
         razorpay_payment_id:response.razorpay_payment_id,razorpay_order_id:response.razorpay_order_id,razorpay_signature:response.razorpay_signature});
        if(updated.status==='paid'){markPaid(order.id);clearAttempt(key);onVerified();return;}
       }catch{/* The next screen independently checks the stored order with Razorpay. */}
       finally{clearTimeout(timer)}
       resume();
     },modal:{ondismiss:()=>{if(verifying)return;msg('Checkout closed. No new payment has been started. Return here to resume, or use your email recovery link.');release();recheck(selection,billing,customer,coupon_code,request);}}},
     response=>{if(verifying)return;msg('Payment failed. '+String(response?.error?.description||'Please check your bank and retry safely.'),true);release();});
   // Diagnostic values are local only: never log customer details or tokens.
   const opened=performance.now();
   performance.measure('livance-click-to-razorpay-open',{start:clickStarted,end:opened});
   performance.measure('livance-payment-order-wait',{start:clickStarted,end:orderReady});
   performance.measure('livance-payment-sdk-wait',{start:clickStarted,end:sdkReady});
  }catch(e){msg(e.message||'Checkout unavailable; no payment was initiated.',true);release();}
 }
 function randomToken(){const b=new Uint8Array(32);crypto.getRandomValues(b);return btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
 window.LIVANCE_CHECKOUT.startGuest=startGuest;
 window.LIVANCE_CHECKOUT.prepareGuest=prepareGuest;
 window.LIVANCE_CHECKOUT.prewarm=prewarm;
})();
