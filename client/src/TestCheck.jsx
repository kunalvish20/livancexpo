import React,{useState,useRef,useEffect} from 'react';
import {launchDigio} from './digio-web.js';
import './post-payment.css';
async function api(path,data){
 const r=await fetch('/api/v2/test-check/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 const result=await r.json();
 if(!r.ok)throw Error(result.error);
 return result;
}
export default function TestCheck({details}){
 const [agreed,agree]=useState(false),[status,setStatus]=useState('ready'),[error,showError]=useState(''),[busy,setBusy]=useState(false);
 const session=useRef(),checking=useRef(false);
 async function check(){
  if(!session.current||checking.current)return;
  checking.current=true;
  try{const r=await api('status',{token:session.current.token});setStatus(r.status);showError('');}
  catch(e){showError(e.message)}finally{checking.current=false}
 }
 useEffect(()=>{
  if(!['pending','review'].includes(status))return;
  const timer=setInterval(()=>{if(!document.hidden)check()},12000);
  return()=>clearInterval(timer);
 },[status]);
 async function start(){
  if(!agreed||busy)return;
  showError('');setBusy(true);
  try{
   session.current??=await api('start',{name:details.name,email:details.email,consent:true});
   setStatus('pending');
   await launchDigio(session.current,check);
  }catch(e){showError(e.message)}finally{setBusy(false)}
 }
 return <main className="onboarding-shell"><header className="onboarding-header"><a className="onboarding-logo" href="/">Livance.</a>Meeting room demo</header>
 <article className="onboarding-card"><p className="onboarding-label">TEST CHECK · NO CHARGE</p>
 <h1>{status==='verified'?'Sandbox identity verified':'DigiLocker verification'}</h1>
 <p>{details.centre} · {details.date} · {details.start}:00</p>
 <p>Demo payment skipped. No seat reserved, invoice issued or account linked.</p>
 {status!=='verified'&&status!=='rejected'&&<>
 <label className="digio-check"><input type="checkbox" checked={agreed} disabled={busy||!!session.current} onChange={e=>agree(e.target.checked)}/> I consent to sending the demo name and email to the Digio sandbox. Use test identities only.</label>
 <div className="digio-buttons"><button disabled={busy||!agreed} onClick={start}>{busy?'Opening…':session.current?'Reopen Digio':'Start Digio verification'}</button>
 {session.current&&<button className="outline" onClick={check}>Check status</button>}</div></>}
 {status!=='ready'&&<p role="status">Sandbox status · {status}</p>}
 {error&&<p role="alert" className="onboarding-error">{error}</p>}
 <a href="/test-check">Restart demo</a></article></main>
}
