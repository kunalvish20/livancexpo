// Safe, read-only preflight. Never prints credentials or attempts a live payment.
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
const file=resolve(process.cwd(),process.argv.includes('--production')?'.env.production':'.env.local');
if(!existsSync(file)){
 console.error(`Missing ${file.split('/').at(-1)}. Copy .env.example and set fresh credentials. No real secrets belong in a ZIP.`);
 process.exit(1);
}
const raw=readFileSync(file,'utf8');
const fields={};const occurrences=new Map();
for(const [i,line] of raw.split(/\r?\n/).entries()){
 const match=/^\s*(?:export\s+)?([A-Za-z_][\w]*)\s*=(.*)$/.exec(line);
 if(!match)continue;
 const [,key,v]=match;occurrences.set(key,[...(occurrences.get(key)||[]),i+1]);
 let value=v.trim();if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'")))value=value.slice(1,-1);
 fields[key]=value;
}
const errors=[],warnings=[];
for(const [name,lines] of occurrences){if(lines.length>1)errors.push(`Duplicate ${name} entries at lines ${lines.join(', ')}. Keep one.`)}
const need=(name)=>{if(!fields[name]||/^(?:YOUR_|PLACEHOLDER|CHANGE_ME|xxx)/i.test(fields[name]))errors.push(`Missing ${name}.`)};
for(const name of ['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET','SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASSWORD','EMAIL_FROM','PUBLIC_SITE_URL','CLIENT_ORIGIN'])need(name);
if(fields.SUPABASE_URL&&!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(fields.SUPABASE_URL))errors.push('SUPABASE_URL must be your Supabase project URL.');
if(fields.VITE_SUPABASE_URL&&fields.SUPABASE_URL&&fields.VITE_SUPABASE_URL!==fields.SUPABASE_URL)errors.push('Frontend and server Supabase URLs differ.');
if(fields.SUPABASE_ANON_KEY?.startsWith('sb_secret_'))errors.push('Secret key used as public anon key.');
if(fields.VITE_SUPABASE_ANON_KEY?.startsWith('sb_secret_'))errors.push('A private Supabase key must never have the VITE_ prefix.');
if(fields.SUPABASE_SERVICE_ROLE_KEY&&!(fields.SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_')||fields.SUPABASE_SERVICE_ROLE_KEY.split('.').length===3))errors.push('SUPABASE_SERVICE_ROLE_KEY does not look like a valid server-side key.');
if(fields.SMTP_USER&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.SMTP_USER)))errors.push('SMTP_USER must be an actual email mailbox, not true/false.');
if(fields.EMAIL_FROM?.startsWith('='))errors.push('EMAIL_FROM begins with an extra equals sign; use EMAIL_FROM="Livance <address>".');
if(fields.SMTP_HOST==='smtp.gmail.com'&&fields.SMTP_USER&&fields.EMAIL_FROM&&!fields.EMAIL_FROM.includes(fields.SMTP_USER))warnings.push('For personal Gmail SMTP, EMAIL_FROM should match the authenticated Gmail address (or a configured alias).');
if(fields.SMTP_HOST==='smtp.gmail.com'&&/\s/.test(fields.SMTP_PASSWORD||''))warnings.push('Remove spaces from your newly generated Gmail App Password.');
if(fields.SMTP_PORT&&!['465','587'].includes(fields.SMTP_PORT))errors.push('SMTP_PORT must be 465 or 587.');
if(fields.RESEND_API_KEY)warnings.push('RESEND_API_KEY is unused for SMTP-only delivery; remove it, and revoke any exposed old key.');
if(fields.CLIENT_ORIGIN?.endsWith('/'))errors.push('CLIENT_ORIGIN must be an origin without a trailing slash.');
try{if(fields.PUBLIC_SITE_URL){const u=new URL(fields.PUBLIC_SITE_URL);if(!['http:','https:'].includes(u.protocol)||u.search||u.hash)errors.push('PUBLIC_SITE_URL is not a clean site URL.')}}catch{errors.push('Invalid PUBLIC_SITE_URL.');}
const live=(fields.RAZORPAY_KEY_ID||'').startsWith('rzp_live_');
const sandbox=(fields.RAZORPAY_KEY_ID||'').startsWith('rzp_test_');
if(fields.RAZORPAY_PRODUCTION_ENABLED==='true'&&!live)errors.push('RAZORPAY_PRODUCTION_ENABLED=true requires live Razorpay keys.');
if(fields.RAZORPAY_TEST_MODE_ENABLED==='true'&&(fields.RAZORPAY_PRODUCTION_ENABLED==='true'||!sandbox))errors.push('Sandbox opt-in requires test keys and RAZORPAY_PRODUCTION_ENABLED=false.');
if(live&&fields.RAZORPAY_PRODUCTION_ENABLED==='true')warnings.push('LIVE PAYMENT MODE: Do not use exposed keys or click payment test without explicit approval.');
if(live&&fields.CHECKOUT_AMOUNT_INR)errors.push('A live CHECKOUT_AMOUNT_INR override changes the amount billed to every customer. Clear it for normal checkout.');
if(fields.CHECKOUT_AMOUNT_INR==='1')warnings.push('CHECKOUT_AMOUNT_INR=1 charges a real ₹1 when live payments are enabled, not a mock transaction.');
if(fields.PUBLIC_SITE_URL?.startsWith('https://livance.co.in')&&fields.CLIENT_ORIGIN?.startsWith('http://localhost:'))warnings.push('Local CLIENT_ORIGIN + production PUBLIC_SITE_URL: guest recovery links open production. Use localhost for isolated QA.');
if(live&&fields.RAZORPAY_TEST_MODE_ENABLED==='true')errors.push('Live and sandbox payment toggles cannot be enabled together.');
for(const p of ['privacy-policy','terms','refund-policy']){
 if(!existsSync(resolve('content/legal',p+'.html')))warnings.push(`Approved ${p}.html is missing; production guest checkout may remain blocked.`);
}
console.log('Livance configuration preflight (all values hidden)');
for(const item of errors)console.error('ERROR: '+item);
for(const item of warnings)console.warn('WARNING: '+item);
console.log(`${errors.length} errors, ${warnings.length} warnings. No network calls or payments made.`);
if(errors.length)process.exitCode=1;
