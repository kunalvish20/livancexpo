// Load only on explicit request. No session tokens in URLs or browser storage.
const hosts={sandbox:'https://ext.digio.in',production:'https://app.digio.in'};
let pending,environment;
export function loadDigio(env){
 if(!Object.hasOwn(hosts,env))throw Error('Invalid verification environment.');
 if(pending&&env!==environment)throw Error('Verification settings changed. Please reload.');
 if(pending)return pending;
 environment=env;
 pending=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  const stop=()=>{clearTimeout(timer);script.remove();reject(Error('Digio could not open. Check your connection and reopen Digio here.'))};
  const timer=setTimeout(stop,15000);
  script.src=hosts[env]+'/sdk/v11/digio.js';script.async=true;script.referrerPolicy='no-referrer';
  script.onload=()=>{clearTimeout(timer);if(typeof window.Digio==='function')resolve(window.Digio);else stop()};
  script.onerror=stop;document.head.append(script);
 }).catch(e=>{pending=null;throw e});
 return pending;
}
export async function launchDigio(session,complete){
 const {request_id:id,identifier,environment:env,access_token:token}=session;
 if(!/^(KID|DID)[A-Za-z0-9_-]+$/.test(id)||!identifier)throw Error('Unable to open Digio. Check status or contact Livance.');
 const SDK=await loadDigio(env);
 let finished=false;
 const widget=new SDK({environment:env,is_iframe:true,callback:()=>{
  if(finished)return;finished=true;
  // The provider callback is only a hint. A server read determines the outcome.
  complete();
 }});
 widget.init();
 const access=typeof token==='string'?token:token?.id||token?.token_id;
 if(access)widget.submit(id,identifier,access);
 else widget.submit(id,identifier);
}
