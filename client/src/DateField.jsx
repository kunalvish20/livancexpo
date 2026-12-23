import React,{useEffect,useRef,useState} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight,X} from 'lucide-react';
import './date-field.css';
const valid=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')&&!Number.isNaN(Date.parse(x+'T00:00:00Z'));
const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const dateFrom=x=>valid(x)?new Date(x+'T12:00:00'):new Date();
const format=x=>valid(x)?new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric'}).format(dateFrom(x)):'Choose date';
export default function DateField({value='',onChange,ariaLabel='Choose date',min,max}){
 const [open,setOpen]=useState(false),[month,setMonth]=useState(()=>{const d=dateFrom(value);return new Date(d.getFullYear(),d.getMonth(),1)});
 const root=useRef(null),days=['Su','Mo','Tu','We','Th','Fr','Sa'];
 useEffect(()=>{if(!open)return;const close=e=>{if(e.key==='Escape')setOpen(false);else if(root.current&&!root.current.contains(e.target))setOpen(false)};document.addEventListener('pointerdown',close);document.addEventListener('keydown',close);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close)}},[open]);
 const first=new Date(month.getFullYear(),month.getMonth(),1),offset=first.getDay(),count=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
 const shift=n=>setMonth(d=>new Date(d.getFullYear(),d.getMonth()+n,1));
 const pick=x=>{if(x&&(min&&x<min||max&&x>max))return;onChange?.(x);setOpen(false)};
 const today=iso(new Date());
 return <div className="lv-datefield" ref={root}>
  <button type="button" className="lv-date-trigger" aria-label={ariaLabel} aria-expanded={open} aria-haspopup="dialog" onClick={()=>{setMonth(d=>{const v=dateFrom(value);return new Date(v.getFullYear(),v.getMonth(),1)});setOpen(v=>!v)}}><span className={value?'':'lv-date-placeholder'}>{format(value)}</span><CalendarDays size={16}/></button>
  {open&&<div className="lv-calendar" role="dialog" aria-label={ariaLabel}>
   <div className="lv-calendar-header"><button type="button" aria-label="Previous month" onClick={()=>shift(-1)}><ChevronLeft size={18}/></button><strong>{new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric'}).format(month)}</strong><button type="button" aria-label="Next month" onClick={()=>shift(1)}><ChevronRight size={18}/></button></div>
   <div className="lv-calendar-grid">{days.map(d=><span key={d} className="lv-calendar-weekday">{d}</span>)}{Array.from({length:offset},(_,i)=><span key={'empty'+i}/>)}{Array.from({length:count},(_,i)=>{const x=iso(new Date(month.getFullYear(),month.getMonth(),i+1));return <button type="button" key={x} className={(value===x?'selected ':'')+(today===x?'today':'')} aria-label={x} aria-pressed={value===x} disabled={!!(min&&x<min||max&&x>max)} onClick={()=>pick(x)}>{i+1}</button>})}</div>
   <div className="lv-calendar-footer"><button type="button" onClick={()=>pick('')}>Clear</button><button type="button" onClick={()=>{setMonth(new Date(new Date().getFullYear(),new Date().getMonth(),1));pick(today)}}>Today</button></div>
  </div>}
 </div>
}
