// Admin > Team: add administrators and staff, and choose what each person can open.
import React,{useEffect,useRef,useState} from 'react';
import {Plus,RefreshCw,ShieldCheck} from 'lucide-react';
import {SECTIONS,PRESETS,cleanPermissions} from '../../shared/team-access.js';
import './team-access.css';
const LEVELS=[['','No access'],['view','View'],['edit','Full']];
const when=x=>x?new Date(x).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'';
const status=m=>!m.active?['paused','Paused']:!m.joined?['waiting','Invite sent']:['on','Active'];
const summary=m=>m.role==='admin'?'Everything':SECTIONS.filter(s=>m.permissions?.[s.key]).map(s=>s.label+(m.permissions[s.key]==='view'?' (view)':'')).join(', ')||'Nothing yet';
const ACTION={added:'added',paused:'paused','changed access':'changed the access of',resumed:'resumed',removed:'removed','sent link':'sent a new link to'};

function PersonForm({person,owner,busy,onSave,onClose}){
 const [role,setRole]=useState(person?.role||'staff'),[access,setAccess]=useState(cleanPermissions(person?.permissions)),top=useRef(null);
 useEffect(()=>{top.current?.scrollIntoView({block:'nearest'});top.current?.querySelector('input')?.focus({preventScroll:true})},[]);
 const chosen=Object.keys(access).length,same=p=>JSON.stringify(cleanPermissions(p))===JSON.stringify(cleanPermissions(access));
 const submit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget));onSave({name:f.name,...(person?{}:{email:f.email}),role,permissions:access})};
 return <section className="card team-form" ref={top} aria-label={person?'Edit access':'Add a person'}>
  <div className="titlebar"><h2>{person?'Edit '+person.full_name:'Add a person'}</h2><button type="button" className="secondary" onClick={onClose}>Close</button></div>
  <form onSubmit={submit}>
   <div className="lead-form-grid"><label>Name<input name="name" required minLength={2} maxLength={100} defaultValue={person?.full_name||''} autoComplete="off"/></label>
    <label>Email<input name="email" type="email" required maxLength={254} defaultValue={person?.email||''} disabled={!!person} autoComplete="off"/></label></div>
   <fieldset className="team-roles"><legend>Role</legend>
    <label className={role==='staff'?'on':''}><input type="radio" name="role" checked={role==='staff'} onChange={()=>setRole('staff')}/><span><b>Staff</b>Opens only the sections you choose below.</span></label>
    <label className={role==='admin'?'on':''}><input type="radio" name="role" checked={role==='admin'} disabled={!owner} onChange={()=>setRole('admin')}/><span><b>Administrator</b>{owner?'Opens everything, and can add or change staff.':'Only an owner can add an administrator.'}</span></label>
   </fieldset>
   {role==='staff'&&<fieldset className="team-access"><legend>What can this person open?</legend>
    <div className="team-presets"><span>Quick start:</span>{PRESETS.map(p=><button type="button" key={p.name} className="secondary" aria-pressed={same(p.permissions)} onClick={()=>setAccess({...p.permissions})}>{p.name}</button>)}<button type="button" className="text" onClick={()=>setAccess({})}>Clear all</button></div>
    <ul>{SECTIONS.map(s=>{const now=access[s.key]||'';return <li key={s.key}><div><b id={'ta-'+s.key}>{s.label}{s.sensitive&&<em>Private data</em>}</b><small>{now==='edit'?s.view+'. '+s.edit+'.':now==='view'?s.view+'. Cannot change anything.':'Hidden from this person.'}</small></div>
     <div className="team-levels" role="radiogroup" aria-labelledby={'ta-'+s.key}>{LEVELS.map(([v,name])=><label key={name} className={now===v?'on':''}><input type="radio" name={'access-'+s.key} checked={now===v} onChange={()=>setAccess(old=>cleanPermissions({...old,[s.key]:v}))}/>{name}</label>)}</div></li>})}</ul>
   </fieldset>}
   <div className="links"><button disabled={busy||role==='staff'&&!chosen}>{busy?'Saving…':person?'Save access':'Add and send invitation'}</button>{role==='staff'&&!chosen&&<span className="muted">Choose at least one section.</span>}</div>
  </form></section>;
}

export default function TeamAccess({request}){
 const [data,D]=useState(null),[busy,B]=useState(false),[error,E]=useState(''),[notice,N]=useState(''),[form,F]=useState(null);
 const run=async f=>{B(true);E('');N('');try{await f()}catch(e){E(e.message)}finally{B(false)}};
 const load=async()=>D(await request('/team'));
 useEffect(()=>{run(load)},[]);
 const told=(r,done)=>N(r.invitation?.sent?done+' An email with the link has been sent.':done+' '+(r.invitation?.reason||''));
 const save=values=>run(async()=>{
  if(form==='new'){const r=await request('/team','POST',values);F(null);await load();told(r,values.name+' has been added.')}
  else{await request('/team/'+form.user_id,'PATCH',values);F(null);await load();N('Access saved for '+values.name+'.')}
 });
 const act=(m,path,method,body,done)=>run(async()=>{const r=await request('/team/'+m.user_id+path,method,body);await load();r.invitation?told(r,done):N(done)});
 const locked=m=>m.user_id===data.me||m.role==='admin'&&!data.owner;
 return <div className="team">
  <div className="titlebar"><p className="muted">Choose who can open this admin panel, and what each person can see or change.</p><div className="links"><button className="secondary" disabled={busy} onClick={()=>run(load)}><RefreshCw size={15}/> Refresh</button><button disabled={busy||!data} onClick={()=>F('new')}><Plus size={17}/> Add a person</button></div></div>
  {error&&<p className="alert error" role="alert">{error}</p>}{notice&&<p className="alert" role="status">{notice}</p>}
  {!data&&busy&&<p role="status">Loading team…</p>}
  {form&&<PersonForm key={form.user_id||'new'} person={form==='new'?null:form} owner={data.owner} busy={busy} onSave={save} onClose={()=>F(null)}/>}
  {data&&<section className="card team-list"><h2>People</h2><ul>
   {data.owners.map(o=><li key={o.user_id}><div className="team-who"><b>{o.name||o.email}</b><small>{o.email}</small></div><div className="team-can"><span className="team-role owner"><ShieldCheck size={14}/> Owner</span><small>Everything. Owners cannot be changed here.</small></div></li>)}
   {data.team.map(m=>{const [k,label]=status(m);return <li key={m.user_id}><div className="team-who"><b>{m.full_name}{m.user_id===data.me?' (you)':''}</b><small>{m.email}</small></div>
    <div className="team-can"><span className="team-role">{m.role==='admin'?'Administrator':'Staff'}</span><span className={'team-status '+k}>{label}</span><small>{summary(m)}</small>{m.last_sign_in_at&&<small>Last sign-in {when(m.last_sign_in_at)}</small>}</div>
    {!locked(m)&&<div className="team-actions"><button className="secondary" disabled={busy} onClick={()=>F(m)}>Edit access</button>
     {m.active&&<button className="secondary" disabled={busy} onClick={()=>act(m,'/invite','POST',{},'Link requested for '+m.full_name+'.')}>Send link again</button>}
     <button className="secondary" disabled={busy} onClick={()=>act(m,'','PATCH',{active:!m.active},m.active?m.full_name+' can no longer open the admin panel.':m.full_name+' can open the admin panel again.')}>{m.active?'Pause':'Resume'}</button>
     <button className="text team-remove" disabled={busy} onClick={()=>confirm('Remove '+m.full_name+' from the team? Their Livance login and bookings stay, but they can no longer open the admin panel.')&&act(m,'','DELETE',undefined,m.full_name+' has been removed from the team.')}>Remove</button></div>}</li>})}
  </ul>{!data.team.length&&<p className="muted">No staff yet. Add the first person to share the work.</p>}</section>}
  {data?.history.length>0&&<section className="card team-log"><h2>Recent changes</h2><ul>{data.history.map(h=><li key={h.id}><span>{h.actor_email} {ACTION[h.action]||h.action} {h.target_email}</span><small>{new Date(h.created_at).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}</small></li>)}</ul></section>}
 </div>;
}
