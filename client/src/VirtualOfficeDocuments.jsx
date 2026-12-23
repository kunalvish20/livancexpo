import React,{useMemo,useState} from 'react';
import drafts from './data/virtual-office-docs.json';
import settings from '../../content/settings.json';
import './virtual-office-doc-preview.css';

const DOCS=[['lla','Leave & Licence Agreement','Draft agreement'],['noc','No Objection Certificate (GST)','Consent from Livance'],['owner_noc','Owners’ NOC','From the property owners'],['utility','Utility bill','Latest, under 2 months old'],['tax','Property tax receipt','Current assessment year']];
const names={gst:'GST Registration',company:'Company Registration',address:'Business Address'};
const DEFAULT_COMPANY='Your Company Private Limited';
const INR=n=>'₹'+Number(n||0).toLocaleString('en-IN');
function templateVariables({company,centre,plan}){return {
 company:company.trim()||DEFAULT_COMPANY,date:'the date of signing',start_date:'the activation date',
 centre_address:centre==='ghitorni'?settings.centres.delhi.address:settings.centres.gurgaon.address,
 city:centre==='ghitorni'?'New Delhi':'Gurugram',signatory:'Authorised signatory',
 term:'11 months and 27 days',plan:names[plan],fee:INR(settings.prices[plan])+' per year'
};}
function formattedInline(value,variables){return String(value).split(/(\{\{(?:company|date|start_date|centre_address|city|signatory|term|plan|fee)\}\}|\*\*[^*]+\*\*)/g).filter(Boolean).map((part,i)=>{
 const token=/^\{\{([a-z_]+)\}\}$/.exec(part);
 if(token)return <mark key={i} className="vo-doc-placeholder">{variables[token[1]]??''}</mark>;
 if(part.startsWith('**')&&part.endsWith('**'))return <strong key={i}>{formattedInline(part.slice(2,-2),variables)}</strong>;
 return <React.Fragment key={i}>{part}</React.Fragment>;
});}
function DocumentBody({body,variables}){
 const lines=body.split(/\r?\n/),elements=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i].trim();if(!line)continue;
  const heading=/^(#{1,4})\s+(.+)/.exec(line);
  if(heading){const Tag=heading[1].length<=2?'h3':'h4';elements.push(<Tag key={i}>{formattedInline(heading[2],variables)}</Tag>);continue;}
  if(/^\|.+\|$/.test(line)){
   const rows=[];while(i<lines.length&&/^\|.+\|$/.test(lines[i].trim())){
    const cells=lines[i].trim().slice(1,-1).split('|').map(x=>x.trim());if(!cells.every(c=>/^[-:\s]+$/.test(c)))rows.push(cells);i++;
   }
   i--;
   elements.push(<div className="vo-doc-table-wrap" key={'table'+i}><table><tbody>{rows.map((cells,r)=><tr key={r}>{cells.map((cell,c)=><td key={c}>{formattedInline(cell,variables)}</td>)}</tr>)}</tbody></table></div>);continue;
  }
  if(/^[-*]\s+/.test(line)){
   const items=[];while(i<lines.length&&/^[-*]\s+/.test(lines[i].trim())){items.push(lines[i].trim().replace(/^[-*]\s+/,''));i++;}i--;
   elements.push(<ul key={'list'+i}>{items.map((item,r)=><li key={r}>{formattedInline(item,variables)}</li>)}</ul>);continue;
  }
  elements.push(<p key={i}>{formattedInline(line,variables)}</p>);
 }
 return <>{elements}</>;
}
export default function VirtualOfficeDocuments({embedded=false}){
 const[company,setCompany]=useState(''),[plan,setPlan]=useState('gst'),[centre,setCentre]=useState('gurugram'),[kind,setKind]=useState('lla');
 const variables=useMemo(()=>templateVariables({company,plan,centre}),[company,plan,centre]);
 const draft=useMemo(()=>drafts.find(d=>d.plan===plan&&d.centre===centre&&d.kind===kind),[plan,centre,kind]);
 const active=DOCS.find(d=>d[0]===kind);
 return <div className={embedded?"vo-doc-embed":"vo-doc-native"}>{!embedded&&<header className="vo-native-header"><a className="vo-native-logo" href="/">Livance<span>.</span></a><nav aria-label="Main navigation"><a href="/workspaces">Workspaces</a><a href="/locations">Locations</a><a href="/virtual-office">Virtual Office</a><a href="/contact">Contact</a><a href="/user-login">Log in</a></nav></header>}
 <section id="vo-document-preview" className="vo-documents" aria-labelledby="native-documents-title"><div className="wrap"><div className="vo-doc-heading"><div><p className="eyebrow">DOCUMENT TRANSPARENCY</p>{embedded?<h2 id="native-documents-title">Preview your documents.</h2>:<h1 id="native-documents-title">Preview your documents.</h1>}<p>Inspect the service documents before booking. These are previews only. Final documents are issued following payment, identity verification and applicable approval.</p></div><span className="vo-doc-caption">PREVIEW ONLY</span></div>
 <div className="vo-doc-layout"><aside className="vo-doc-sidebar" aria-label="Preview settings and documents"><div className="vo-doc-controls"><label htmlFor="native-company">Your company or proposed name</label><input id="native-company" maxLength={120} autoComplete="organization" placeholder={DEFAULT_COMPANY} value={company} onChange={e=>setCompany(e.target.value)}/><label htmlFor="native-plan">Plan</label><select id="native-plan" value={plan} onChange={e=>setPlan(e.target.value)}><option value="gst">GST Registration</option><option value="company">Company Registration</option><option value="address">Business Address</option></select><label htmlFor="native-centre">Centre</label><select id="native-centre" value={centre} onChange={e=>setCentre(e.target.value)}><option value="gurugram">Gurgaon · NH-8</option><option value="ghitorni">Delhi · Ghitorni</option></select></div>
 <div className="vo-doc-tabs" role="tablist" aria-label="Document samples">{DOCS.map(([id,label,description])=><button type="button" key={id} id={'native-tab-'+id} className={'vo-doc-tab'+(kind===id?' is-active':'')} role="tab" aria-controls="native-doc-panel" aria-selected={kind===id} onClick={()=>setKind(id)}><span className="vo-doc-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M7 3h7l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.5"/><path d="M14 3v5h4M9 12h6M9 16h6" stroke="currentColor" strokeWidth="1.5"/></svg></span><span className="vo-doc-tab-text"><strong>{label}</strong><small>{description}</small></span></button>)}</div></aside>
 <div className="vo-doc-stage"><div className="vo-doc-stage-toolbar"><span>{active[1]}</span><button type="button" className="vo-doc-print" onClick={()=>window.print()}>Print sample / Save as PDF</button></div><div id="native-doc-panel" className="vo-doc-paper" role="tabpanel" aria-labelledby={'native-tab-'+kind} tabIndex={0} aria-live="polite"><div className="vo-doc-paper-head"><div className="vo-doc-brand"><strong>Livance<span>.</span></strong><small>Livance Management Private Limited</small></div><span className="vo-doc-draft-label">Draft for preview</span></div><div className="vo-doc-paper-body">{draft?<DocumentBody body={draft.body} variables={variables}/>:<p>Document preview is not available for this selection. Contact Livance for details.</p>}</div><footer className="vo-doc-paper-foot">SAMPLE PREVIEW · NOT SIGNED OR STAMPED</footer></div><p className="vo-doc-stage-note">Sample draft only. Not a signed agreement, valid NOC, issued utility bill, or property-tax certificate.</p>{!embedded&&<a className="vo-native-cta" href={'/virtual-office/checkout?plan='+plan+'&centre='+centre}>Continue to plan selection</a>}</div></div></div></section></div>;
}
