import {config} from 'dotenv';
import {fileURLToPath} from 'node:url';
import {resolveSupabaseEnv,missingSupabase} from './env-values.js';
// Root-relative paths work even when the command is launched from a different directory.
const fileConfig=config({path:fileURLToPath(new URL('../.env.local',import.meta.url))});
config({path:fileURLToPath(new URL('../.env',import.meta.url))});
const {url,anon,service}=resolveSupabaseEnv(process.env);
if(url)process.env.SUPABASE_URL=url;
if(anon)process.env.SUPABASE_ANON_KEY=anon;
if(service)process.env.SUPABASE_SERVICE_ROLE_KEY=service;
export const missing=missingSupabase(process.env);
export const setupMessage=()=>`Supabase setup missing or invalid: ${missing.join(', ')}. Fill the project root .env.local and restart both servers.`;

// One explicit switch for new installations. Legacy settings still work without it.
const env=process.env;
export const localEnvLoaded=!fileConfig.error;
export const dedicatedSandbox=Boolean(env.DIGIO_SANDBOX_CLIENT_ID?.trim()||env.DIGIO_SANDBOX_CLIENT_SECRET?.trim());
const usable=value=>!!value?.trim()&&!/^(?:YOUR_|<|undefined$|null$|xxxxx)/i.test(value.trim());
export function digioIssue(){
 const prefix=env.DIGIO_ENV==='sandbox'&&(dedicatedSandbox||(!env.DIGIO_CLIENT_ID&&!env.DIGIO_CLIENT_SECRET))?'DIGIO_SANDBOX_':'DIGIO_';
 const fields=['CLIENT_ID','CLIENT_SECRET'].filter(name=>!usable(env['DIGIO_'+name])).map(name=>prefix+name);
 if(fields.length)return 'Missing '+fields.join(' and ')+' in .env.local. Save and restart the API.';
 if(!usable(env.DIGIO_KYC_TEMPLATE))return 'Check the Digio workflow name in .env.local.';
 return null;
}
if(!env.RAZORPAY_MODE&&env.DIGIO_ENV==='sandbox'&&env.RAZORPAY_KEY_ID?.startsWith('rzp_live_')&&env.CHECKOUT_AMOUNT_INR==='1')env.RAZORPAY_MODE='live';
if(env.RAZORPAY_MODE){
 if(!['test','live'].includes(env.RAZORPAY_MODE))throw Error('RAZORPAY_MODE must be test or live');
 const live=env.RAZORPAY_MODE==='live';
 env.RAZORPAY_PRODUCTION_ENABLED=String(live);
 env.RAZORPAY_TEST_MODE_ENABLED=String(!live);
 env.DIGIO_ENV ||= live?'production':'sandbox';
 if(!['sandbox','production'].includes(env.DIGIO_ENV))throw Error('Invalid DIGIO_ENV');
 if(env.DIGIO_ENV==='sandbox'){
  // Select the pair together. Never mix secrets from two different pairs.
  const dedicated=Boolean(env.DIGIO_SANDBOX_CLIENT_ID?.trim()||env.DIGIO_SANDBOX_CLIENT_SECRET?.trim());
  if(dedicated){
   env.DIGIO_CLIENT_ID=env.DIGIO_SANDBOX_CLIENT_ID?.trim()||'';
   env.DIGIO_CLIENT_SECRET=env.DIGIO_SANDBOX_CLIENT_SECRET?.trim()||'';
  }
  env.DIGIO_KYC_TEMPLATE=env.DIGIO_SANDBOX_TEMPLATE?.trim()||(!dedicated&&env.DIGIO_KYC_TEMPLATE?.trim())||'DIGILOCKER_AADHAAR_PAN';
 }
 env.DIGIO_KYC_TEMPLATE ||= 'DIGILOCKER_AADHAAR_PAN';
 env.DIGIO_AGREEMENT_TEMPLATE_VERSION ||= 'v1';
 env.DIGIO_ESIGN_TEMPLATE_ID ||= env.DIGIO_ENV==='production'?'livance-approved':'livance-sandbox';
 env.LIVANCE_ATOMIC_HOLDS='true';
 if(env.PUBLIC_SITE_URL)env.CLIENT_ORIGIN=env.PUBLIC_SITE_URL.replace(/\/$/,'');
 if(env.DIGIO_ENV==='sandbox'){
  for(const centre of ['GURUGRAM','GHITORNI']){
   env['DESK_MONTHLY_INR_'+centre] ||= '100';
   env['DESK_CAPACITY_'+centre] ||= '10';
  }
 }
}
export const localRun=()=>!env.VERCEL&&env.NODE_ENV!=='production'&&/^http:\/\/(localhost|127\.0\.0\.1):5173\/?$/.test(env.PUBLIC_SITE_URL||'');
export const localRupee=()=>localRun()&&env.RAZORPAY_MODE==='live'&&env.CHECKOUT_AMOUNT_INR?.trim()==='1';

export const trial=env.RAZORPAY_MODE==='live'&&env.DIGIO_ENV==='sandbox';
// The same trial on a Vercel test link: always INR 1, separate trial tables, never on a custom domain.
export const vercelTrial=()=>env.VERCEL==='1'&&/^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/.test(env.PUBLIC_SITE_URL||'')&&env.RAZORPAY_MODE==='live'&&env.CHECKOUT_AMOUNT_INR?.trim()==='1'&&env.ALLOW_HOSTED_ONE_RUPEE==='true';
if(trial&&(!(localRupee()||vercelTrial())||env.LIVANCE_CLIENT_DEMO==='true'))throw Error('Real payment with sandbox KYC works only on localhost:5173 with CHECKOUT_AMOUNT_INR=1, or on a Vercel link with PUBLIC_SITE_URL=https://your-project.vercel.app, CHECKOUT_AMOUNT_INR=1 and ALLOW_HOSTED_ONE_RUPEE=true. Any other address needs DIGIO_ENV=production.');
// A custom domain connected to the test project must not sell anything.
export const trialHostAllowed=req=>!trial||!env.VERCEL||/^[a-z0-9-]+\.vercel\.app$/i.test(String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim());
if(trial){
 env.VO_ADMIN_APPROVAL='false';
 env.DIGIO_AGREEMENT_TEMPLATE_VERSION='v1';
 env.DIGIO_ESIGN_TEMPLATE_ID='livance-sandbox';
}
