import {configured,supabase} from './supabase.js';

// Share only the initial request, scoped to the exact access token.
let first;
function verify(token){
 return fetch('/api/v2/session',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(15000)}).then(async response=>{
  const data=await response.json();
  if(!response.ok||!data.id)throw Error(data.error||'Unable to verify account.');
  return data;
 });
}
export function warmAdmin(){
 if(configured)supabase.auth.getSession().then(({data})=>{
  const token=data.session?.access_token;
  if(token&&!first){
   first={token,promise:verify(token)};
   first.promise.catch(()=>{});
  }
 }).catch(()=>{});
}
export function verifyAdmin(token){
 const pending=first;
 first=null;
 return pending?.token===token?pending.promise:verify(token);
}
