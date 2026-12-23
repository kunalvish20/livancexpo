import {createClient} from '@supabase/supabase-js';
import {url,anon,validUrl} from './public-config.js';
export {configured} from './public-config.js';
export const supabase=createClient(validUrl?url:'https://placeholder.supabase.co',anon.startsWith('sb_secret_')?'placeholder':anon);
export async function api(path,{method='GET',body,token}={}){const r=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=r.status===204?null:await r.json();if(!r.ok)throw Error(data?.error||'Request failed');return data}
