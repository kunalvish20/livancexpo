import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import bridge from './live-bridge.js';
import {preloadRazorpay,openRazorpay} from './razorpay-host.js';
import siteSettings from '../../content/settings.json';
import './pixel-match.css';
// The original two HTML applications remain visually untouched. Only business actions
// are replaced with a secure Supabase/Auth/API adapter. They run in a same-origin iframe.
window.LIVANCE_BRIDGE=bridge;
window.LIVANCE_RAZORPAY=bridge.testCheck?{preload:()=>Promise.resolve(),open:()=>{throw Error('No payments in demo')}}:{preload:preloadRazorpay,open:openRazorpay,ready:()=>typeof window.Razorpay==='function'};
// Checkout SDK is preloaded while the booking form is filled, not after Pay is clicked.
if (['/checkout','/checkout-vo','/virtual-office/checkout','/book','/dedicated-seats/checkout'].includes(location.pathname)) preloadRazorpay().catch(()=>{});

// Begin loading Razorpay before the customer clicks Pay, never block site render.
// The checkout button still creates and validates the order on the server.
let checkoutWarmed=false;
function warmCheckoutOnce(){if(bridge.testCheck||checkoutWarmed)return;checkoutWarmed=true;preloadRazorpay().catch(()=>{checkoutWarmed=false;});}
window.addEventListener('pointerover',e=>{if(e.target?.closest?.('[data-payment-cta], #pay-btn, .lv-book, .btn-primary[href*="checkout"]'))warmCheckoutOnce();},{passive:true});
window.addEventListener('focusin',e=>{if(e.target?.closest?.('[data-payment-cta], #pay-btn, .lv-book'))warmCheckoutOnce();});

const admin=window.location.pathname.startsWith('/admin');
// Secure recovery code lives in the URL fragment only, never server logs.
if(window.location.hash.startsWith('#livance_claim=')){
 const match=/^#livance_claim=([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/i.exec(window.location.hash);
 if(match){try{const prior=JSON.parse(sessionStorage.getItem('livance-pending-claim')||'null');sessionStorage.setItem('livance-pending-claim',JSON.stringify({id:match[1],token:match[2],email:prior?.id===match[1]?prior.email:undefined}));}catch{}history.replaceState(null,'',location.pathname+location.search);}
}
const recovery=new URLSearchParams(location.search).has('recovery')||location.hash.includes('type=recovery');
const local=['localhost','127.0.0.1','::1'].includes(window.location.hostname);
const bookingRoute=['/virtual-office/checkout','/checkout-vo','/checkout','/book'].some(p=>window.location.pathname===p);
const policyBlocked=bookingRoute&&import.meta.env.PROD&&!local&&!(siteSettings.privacyApproved&&siteSettings.termsApproved&&siteSettings.refundApproved);
const pathname=window.location.pathname;
const params=new URLSearchParams(window.location.search);
const mapped=bridge.testCheck?'/meeting-rooms':pathname==='/virtual-office/checkout'?'/checkout-vo':pathname==='/book'?(params.get('type')==='day_pass'?'/day-pass':'/meeting-rooms'):pathname==='/user-login'?'/login':pathname;
if(pathname==='/book'){if(params.get('centre')==='delhi')params.set('centre','ghitorni');if(params.get('centre')==='gurgaon')params.set('centre','gurugram');}
const loginPreview=admin||mapped==='/login'||mapped==='/dashboard';
if(mapped==='/checkout-vo'){const plan=params.get('plan');if(!['gst','company',...(siteSettings.businessAddressCheckoutApproved?['address']:[])].includes(plan))params.delete('plan');const centre=params.get('centre');if(centre==='delhi')params.set('centre','ghitorni');else if(centre==='gurgaon')params.set('centre','gurugram');else if(!['ghitorni','gurugram'].includes(centre))params.delete('centre');}
const initialRoute=(admin?'/admin':mapped)+(params.size?'?'+params.toString():'');
window.LIVANCE_SETTINGS=siteSettings;
const source='/reference/livance-public.html'+'#'+initialRoute;
window.LIVANCE_PUBLIC_PATHS=['/','/virtual-office','/virtual-office/company-registration','/virtual-office/gst-registration','/dedicated-seats','/dedicated-desk','/workspaces','/locations','/locations/nh-8','/locations/ghitorni','/locations/cyber-city-gurugram','/locations/ghitorni-delhi','/day-pass','/meeting-rooms','/gallery','/contact','/terms','/refund-policy','/privacy-policy','/private-cabins','/hot-desks','/managed-office','/virtual-office/business-address','/virtual-office/delhi','/virtual-office/gurgaon','/about','/testimonials'];
const DemoKyc=React.lazy(()=>import('./TestCheck.jsx'));
function App(){
 const [demo,setDemo]=useState(null);
 useEffect(()=>{
  if(!bridge.testCheck)return;
  const show=e=>setDemo(e.detail);
  window.addEventListener('livance-demo-kyc',show);
  return()=>window.removeEventListener('livance-demo-kyc',show);
 },[]);
 const[error,setError]=useState('');const[notice,setNotice]=useState('');
 useEffect(()=>{document.title=admin?'Livance Admin Portal':'Livance — Flexible Workspaces';
 const fn=e=>{setNotice(e.detail);setTimeout(()=>setNotice(''),12000)};
 window.addEventListener('livance-live-error',fn);return()=>window.removeEventListener('livance-live-error',fn);
 },[]);
 if(demo)return <React.Suspense fallback={<p>Opening sandbox…</p>}><DemoKyc details={demo}/></React.Suspense>;
 if(bridge.testCheck&&!local)return <p>Demo available on localhost only.</p>;
 return <main className="livance-preview">
  {bridge.testCheck&&<div className="demo-banner" style={{background:'#1945ab',color:'white',padding:'10px',textAlign:'center',font:'600 14px system-ui'}}>Meeting room demo · No payment or reservation · Use test details</div>}
  {!bridge.enabled&&<div className="live-banner" role="status">Account service setup required — configure SUPABASE_URL and SUPABASE_ANON_KEY in the root .env.local, then restart.</div>}
  {notice&&<div className={notice==='Your payment is saved.'?'live-alert live-payment-saved':'live-alert'} role={notice==='Your payment is saved.'?'status':'alert'}>{notice}</div>}
  {policyBlocked?<div className="livance-error" role="status"><h1>Online booking is not yet enabled.</h1><p>Contact Livance for assistance while the legal policies are being approved.</p><a href="/contact">Contact Livance</a></div>:error?<div className="livance-error">Unable to load the original Livance interface. {error}</div>:
  <iframe fetchPriority="high" loading="eager" className="livance-frame" title={admin?'Livance admin':'Livance website'} src={source} onError={()=>setError('The reference HTML did not load.')} allow="clipboard-write; payment"/>}
 </main>}
if(['/client-demo','/dedicated-seats/checkout'].includes(pathname)){import('./ClientDemo.jsx').then(({default:Page})=>createRoot(document.getElementById('root')).render(<Page/>))}else if(pathname==='/virtual-office/documents'){import('./VirtualOfficeDocuments.jsx').then(({default:Page})=>createRoot(document.getElementById('root')).render(<Page/>));}else if(pathname==='/onboarding'){import('./PostPayment.jsx').then(({default:Page})=>createRoot(document.getElementById('root')).render(<Page/>));}else if(admin||recovery){if(admin)import('./admin-session.js').then(m=>m.warmAdmin());document.documentElement.classList.add('crm-mode');import('./crm.jsx');}else{createRoot(document.getElementById('root')).render(<App/>);}
