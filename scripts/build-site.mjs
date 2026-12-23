import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {polishPage, bookingFinder} from './polish-site.mjs';
import {premiumPage} from './premium-site.mjs';
import {legalDocumentReady} from '../server/legal-content-ready.js';
import {virtualOfficeDocumentPreview} from './virtual-office-doc-widget.mjs';
import {SITE_MENUS,SITE_NAV_LINKS,SITE_FOOTER_WORKSPACES,SITE_FOOTER_COMPANY,SITE_FOOTER_LEGAL} from '../shared/site-chrome.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
export const settings=read('content/settings.json');
export const pages=read('content/pages.json');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const phone=c=>c.phone.replace(/[^+\d]/g,'');
const centreKey=c=>Object.keys(settings.centres).find(k=>settings.centres[k]===c)||'';
const approvedPack=read('content/approved-pack.json');
const fmt=n=>'₹'+Number(n).toLocaleString('en-IN');
const filename=p=>p==='/'?'home':p.slice(1).replaceAll('/','--');
export const publicPaths=pages.map(p=>p.path);
export const utilityPaths=['/test-check','/dedicated-seats/checkout','/client-demo','/virtual-office/checkout','/book','/user-login','/login','/dashboard','/admin','/checkout','/checkout-vo','/onboarding','/virtual-office/documents','/proposal','/success','/blog','/case-studies','/post'];
export const isUtility=p=>utilityPaths.some(x=>p===x||p.startsWith(x+'/'));
const laterLive=p=>p.priority==='P0'||(settings.liveLaterPages.includes(p.path)&&(p.path!=='/testimonials'||settings.testimonials.some(t=>t.approved&&t.text)));
const lookup=p=>pages.find(x=>x.path===p);
const live=p=>!!lookup(p)&&laterLive(lookup(p));
const legalApproved=key=>legalDocumentReady(key,settings,new URL('../content/legal/',import.meta.url));
const isIndex=p=>laterLive(p)&&(p.path!=='/testimonials'||settings.testimonials.some(t=>t.approved&&t.text))&&(!['/privacy-policy','/terms','/refund-policy','/gallery'].includes(p.path)||({'/privacy-policy':legalApproved('privacy-policy'),'/terms':legalApproved('terms'),'/refund-policy':legalApproved('refund-policy'),'/gallery':settings.approvedPhotos&&settings.approvedPhotoFiles.length>0}[p.path]));
const contact=(p,need='')=>'/contact?'+new URLSearchParams({page:p.path,...(p.service?{service:p.service}:{}),...(p.centre?{centre:p.centre}:{}),...(need?{need}:{})});
const link=(url,label,cls='')=>`<a ${cls?`class="${cls}"`:''} href="${esc(url)}">${esc(label)}</a>`;
function group(label,url,items,currentPath){
  const entries=items.filter(([route])=>live(route)).map(([route,name])=>{
    const href=route==='/meeting-rooms'?'/book':route==='/day-pass'?'/book?type=day_pass':route;
    const current=route===currentPath?' aria-current="page"':'';
    return `<a href="${esc(href)}"${current}>${esc(name)}</a>`;
  }).join('');
  return `<div class="menu"><a class="menu-title" href="${url}">${label}</a><button class="drop-toggle" type="button" aria-label="Open ${label} menu" aria-expanded="false"></button><div class="panel">${entries}</div></div>`;
}
const groups=[['Virtual Office','/virtual-office',[['/virtual-office','Overview'],['/virtual-office/company-registration','Company Registration'],['/virtual-office/gst-registration','GST Registration'],['/virtual-office/business-address','Business Address'],['/virtual-office/gurgaon','Virtual Office in Gurgaon'],['/virtual-office/delhi','Virtual Office in Delhi']]],['Workspaces','/workspaces',[['/workspaces','Overview'],['/dedicated-seats','Dedicated Seats'],['/hot-desks','Hot Desks'],['/private-cabins','Private Cabins and Team Offices'],['/managed-office','Managed Office'],['/day-pass','Day Pass'],['/meeting-rooms','Meeting Rooms']]],['Locations','/locations',[['/locations','All locations'],['/locations/nh-8','Gurgaon (NH-8)'],['/locations/ghitorni','Delhi (Ghitorni)']]]];
function call(c){return `<a data-event="call_click" data-centre="${centreKey(c)}" href="tel:${phone(c)}">${esc(c.phone)}</a>`}
function header(p){
  const logo=`<a class="logo lv-brand" href="/" aria-label="Livance homepage"><b>Livance<i>.</i></b><span>Coworking</span></a>`;
  const menu=m=>`<div class="menu lv-menu"><a class="menu-title" href="${m.href}">${esc(m.label)}</a><button type="button" class="drop-toggle" aria-label="Open ${esc(m.label)} menu" aria-expanded="false" aria-haspopup="true"></button><div class="panel" role="group" aria-label="${esc(m.label)} links">${m.items.filter(i=>live(i.href)).map(i=>`${i.group?`<span class="lv-group-label">${esc(i.group)}</span>`:''}<a class="${i.all?'lv-all-locations':''}" href="${i.href}"${i.href===p.path?' aria-current="page"':''}><b>${esc(i.title)}</b>${i.description?`<span>${esc(i.description)}</span>`:''}</a>`).join('')}</div></div>`;
  const mainLinks=SITE_NAV_LINKS.map(i=>`<a href="${i.href}"${i.href===p.path?' aria-current="page"':''}>${esc(i.title)}</a>`).join('');
  return `<a class="skip" href="#main">Skip to content</a><div class="topline lv-contact-strip"><div class="wrap"><span>Gurgaon centre ${call(settings.centres.gurgaon)}</span><span>Delhi centre ${call(settings.centres.delhi)}</span><span class="hours-line">Delhi ${esc(settings.centres.delhi.hours)} · Gurgaon ${esc(settings.centres.gurgaon.hours)}</span></div></div><header class="site-header lv-site-header"><div class="wrap lv-header-wrap">${logo}<nav class="nav lv-nav" aria-label="Main navigation">${SITE_MENUS.map(menu).join('')}${mainLinks}</nav><div class="hdr-actions lv-actions"><a class="member-link lv-login" href="/user-login">Log in</a><a class="btn btn-primary lv-book" href="/book">Book now</a><button class="burger lv-burger" type="button" id="burger" aria-label="Open menu" aria-controls="mnav" aria-expanded="false"><span></span></button></div></div><nav class="mnav lv-mobile-nav" id="mnav" hidden aria-label="Mobile navigation"><div class="wrap">${SITE_MENUS.map(m=>`<details><summary>${esc(m.label)}</summary>${m.items.filter(i=>live(i.href)).map(i=>`<a class="sub" href="${i.href}">${esc(i.title)}</a>`).join('')}</details>`).join('')}${SITE_NAV_LINKS.map(i=>link(i.href,i.title)).join('')}${link('/gallery','Gallery')}${link('/user-login','Log in')}${link('/book','Book now','mobile-book')}${link('/contact','Enquire')}</div></nav></header>`;
}
function footer(){
  const logo=`<a class="logo lv-brand" href="/" aria-label="Livance homepage"><b>Livance<i>.</i></b></a>`;
  const centres=['gurgaon','delhi'].map(k=>{const c=settings.centres[k];return `<div class="lv-centre"><a href="${k==='delhi'?'/locations/ghitorni':'/locations/nh-8'}">${esc(c.name)}</a><span class="xs">${esc(c.address)}</span><span class="xs">${call(c)}</span></div>`}).join('');
  return `<footer class="site-footer lv-site-footer"><div class="wrap"><div class="fgrid lv-footer-grid"><div class="col">${logo}<p>Workspace and virtual offices in Delhi and Gurgaon.</p><p class="xs">Two physical centres in Delhi NCR.</p></div><div class="col"><h2 class="footer-head">Workspaces</h2>${SITE_FOOTER_WORKSPACES.map(i=>link(i.href,i.title)).join('')}</div><div class="col"><h2 class="footer-head">Centres</h2>${centres}</div><div class="col"><h2 class="footer-head">Company</h2>${SITE_FOOTER_COMPANY.filter(i=>i.href!=='/gallery'||live('/gallery')).map(i=>link(i.href,i.title)).join('')}<h2 class="footer-head lv-legal-title">Legal</h2>${SITE_FOOTER_LEGAL.map(i=>link(i.href,i.title)).join('')}</div></div><div class="fbase lv-footer-bottom"><span>© ${new Date().getFullYear()} Livance</span><span>Delhi NCR · Workspaces &amp; virtual offices</span></div></div></footer>`;
}
function substitute(html,p){let h=html;
 const original=approvedPack.centres;
 for(const old of original){const k=old.id,c=settings.centres[k];const map=c.googleListing||'';
  for(const [a,b] of [[old.address,c.address],[old.hours,c.hours],[old.size,c.size]])h=h.replaceAll(esc(a),esc(b)).replaceAll(a,esc(b));
  h=h.replaceAll(`{{phone_${k}}}`,phone(c)).replaceAll(`{{display_phone_${k}}}`,esc(c.phone));
  h=h.replaceAll(`href="{{map_${k}}}"`,`href="${esc(map)}" data-centre="${k}"`);
  h=h.replaceAll(`href="tel:${phone(c)}" data-event="call_click"`,`href="tel:${phone(c)}" data-event="call_click" data-centre="${k}"`);
  
 }
 // Replace source values once, including distinct business-address pricing.
 h=h.replace(/₹15,000|₹12,000|₹500|₹100(?= per hour)|18% GST|12-month|12 months|2 months(?:'|’|&#39;) rent/g,(m,offset,all)=>{
  if(m==='₹15,000')return fmt(settings.prices.company);
  if(m==='₹12,000'){const before=all.slice(Math.max(0,offset-180),offset);const after=all.slice(offset,offset+45);const isAddress=(p?.path==='/virtual-office/business-address'&&!/GST registration/i.test(before.slice(-75)))||/business (?:and mailing )?address[^.]*$/i.test(before)&&!/^.{0,25}18% GST/.test(after);return fmt(settings.prices[isAddress?'address':'gst']);}
  if(m==='₹500')return fmt(settings.prices.day);if(m==='₹100')return fmt(settings.prices.meeting);if(m==='18% GST')return settings.prices.tax+'% GST';if(m==='12-month')return esc(settings.seatTerm.replace(/s$/,'').replace(' ','-'));if(m==='12 months')return esc(settings.seatTerm);return esc(settings.seatDeposit);
 });
 h=h.replaceAll('{{price_address}}',fmt(settings.prices.address));
 for(const [priceKey,pattern] of [['day',/₹[\d,]+ per day(?!\s*\+|\s*\()/g],['meeting',/₹[\d,]+ per hour per seat(?!\s*\+|\s*\()/g]])if(settings.optionalTax[priceKey]===true)h=h.replace(pattern,m=>m+' + '+settings.prices.tax+'% GST');
 // No links to unreleased routes; exact map listing required rather than a guessed listing.
 h=h.replace(/<a\b([^>]*?)href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g,(whole,a,url,b,label)=>{
  if(!url&&/directions_click/.test(a+b))return '';
  if(lookup(url)&&!live(url))return label;
  if(url.startsWith('/virtual-office/checkout')&&url.includes('plan=address')&&!settings.businessAddressCheckoutApproved)return link(contact(p),'Enquire','btn btn-primary');
  if(p?.path==='/meeting-rooms'&&settings.meetingRoomOnlineBookingApproved&&url.startsWith('/contact?')&&label==='Enquire')return link('/book',label,'btn btn-primary');
  return whole;
 });return h;}
function laterLinks(p){return (p.internalLinks||[]).filter(x=>x.hidden&&live(x.to)).map(x=>link(x.to,x.anchor,'btn btn-ghost')).join(' ')}
function reviews(p,s){if(!/customers|reviews|testimonials/i.test(s.title))return '';return Object.entries(settings.centres).filter(([k,c])=>c.googleListing&&(!p.centre||p.centre===k)).map(([k,c])=>`<a class="link" href="${esc(c.googleListing)}" target="_blank" rel="noopener noreferrer">Read live Google reviews · ${esc(c.name)}</a>`).join(' ')}
function testimonials(p,s){if(!/customers|testimonials|teams on|founders using|day passes and meeting/i.test(s.title))return '';return settings.testimonials.filter(t=>t.approved&&t.text&&Array.isArray(t.pages)&&t.pages.includes(p.path)&&(!t.section||t.section===s.title)).map(t=>`<blockquote><p>${esc(t.text)}</p><cite>${esc(t.credit||'A customer')}</cite></blockquote>`).join('')}
const formFor=p=>`<form class="card enquiry-form" data-enquiry data-page="${esc(p.path)}" data-service="${esc(p.service)}" data-centre="${esc(p.centre)}" id="enquiry" novalidate><input type="hidden" name="page" value="${esc(p.path)}"><input type="hidden" name="service" value="${esc(p.service)}"><input type="hidden" name="source_centre" value="${esc(p.centre)}"><div class="f2"><label class="field">Name <span class="required">*</span><input name="name" autocomplete="name" maxlength="100" minlength="2" required></label><label class="field">Phone <span class="required">*</span><input type="tel" name="phone" autocomplete="tel" maxlength="18" required placeholder="10-digit mobile number"></label></div><label class="field">Email (optional)<input type="email" name="email" autocomplete="email" maxlength="254"></label><div class="f2"><label class="field">What you need <span class="required">*</span><select name="need" required><option value="">Select a service</option>${['Virtual office','Dedicated seat','Private cabin or team office','Hot desk','Day pass','Meeting room','Managed office','Site visit'].map(x=>`<option>${x}</option>`).join('')}</select></label><label class="field">Preferred centre <span class="required">*</span><select name="centre" required><option value="">Select a centre</option><option value="delhi">Delhi (Ghitorni)</option><option value="gurgaon">Gurgaon (NH-8)</option><option value="not-sure">Not sure yet</option></select></label></div><div class="f2"><label class="field">Seats or team size (optional)<input name="seats" type="number" min="1" max="500" step="1"></label><label class="field">When you want to start (optional)<select name="timeline"><option value="">Select timeline</option>${['This week','This month','In 1 to 3 months','Just exploring'].map(x=>`<option>${x}</option>`).join('')}</select></label></div><label class="field">Budget (optional)<input name="budget" maxlength="100" placeholder="Your approximate budget"></label><div hidden><label>Leave blank<input name="website" tabindex="-1" autocomplete="off"></label></div><p class="small muted">${esc(settings.enquiryConsentText).replace("privacy policy",' <a href="/privacy-policy">privacy policy</a>')}</p><button type="submit" class="btn btn-primary">Send enquiry</button><p id="form-status" role="status" aria-live="polite"></p></form>`;
function photoFile(photo,p,s){let a=(photo.alt+' '+photo.description).toLowerCase(), c=a.includes('gurgaon')||a.includes('enkay')||p.centre==='gurgaon'?'cc':'gh';if(a.includes('building entrance')||a.includes('entrance of enkay')||a.includes('building exterior'))return null;if(a.includes('reception')||a.includes('entrance'))return c==='gh'?'gh-reception':null;if(a.includes('pantry'))return c==='gh'?'gh-pantry':null;if(a.includes('meeting room')||a.includes('boardroom'))return c==='gh'?'gh-boardroom':'cc-meeting-room-b';if(a.includes('cabin'))return c==='gh'?'gh-cabin':'cc-cabin';if(a.includes('person working'))return null;return c==='gh'?'gh-workspace':'cc-open-desks'}
function photos(p,s,hero=false,preview=false){if(!preview&&(!settings.approvedPhotos||!settings.approvedPhotoFiles.length))return '';let files=new Set();return s.photos.map(ph=>{const f=photoFile(ph,p,s);if(!f||files.has(f)||(!preview&&settings.approvedPhotoFiles.length&&!settings.approvedPhotoFiles.includes(f+'.webp')))return '';files.add(f);return `<figure class="site-photo" ${settings.approvedPhotos?'':'data-preview-photo'}><img src="/site/${f}.webp" alt="${esc(ph.alt)}" width="800" height="560" ${hero?'fetchpriority="high"':'loading="lazy"'} decoding="${hero?'sync':'async'}"></figure>`}).join('')}
function crumb(p){if(p.path==='/')return '';let parts=p.breadcrumb.split(' > ');if(parts.length<2)parts=['Home',p.h1];const parent=p.path.startsWith('/virtual-office/')?'/virtual-office':p.path.startsWith('/locations/')?'/locations':parts[1]==='Workspaces'?'/workspaces':'';return `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${parts.slice(1).map((s,i)=>`<span>›</span>${i===0&&parent&&parts.length>2?link(parent,s):`<span>${esc(s)}</span>`}`).join('')}</nav>`}
function schema(p){const g=[];if(p.path!=='/'){
 const parts=p.breadcrumb.split(' > ');const parent=p.path.startsWith('/virtual-office/')?'/virtual-office':p.path.startsWith('/locations/')?'/locations':parts[1]==='Workspaces'?'/workspaces':null;
 const items=[{'@type':'ListItem',position:1,name:'Home',item:settings.domain+'/'}];if(parent&&parts.length>2)items.push({'@type':'ListItem',position:2,name:parts[1],item:settings.domain+parent});items.push({'@type':'ListItem',position:items.length+1,name:parts.at(-1)||p.h1,item:settings.domain+p.path});g.push({'@type':'BreadcrumbList',itemListElement:items});
 if(p.structured.includes('Service')){const c=settings.centres[p.centre];const obj={'@type':'Service',name:p.h1,url:settings.domain+p.path,areaServed:c?c.name:['Delhi','Gurgaon'],provider:{'@type':'Organization',name:settings.legalEntity||'Livance'}};if(c&&p.path.startsWith('/locations/'))obj.availableChannel={'@type':'ServiceChannel',serviceLocation:{'@type':'Place',name:c.name,address:{'@type':'PostalAddress',streetAddress:c.address,addressCountry:'IN'}}};g.push(obj)}
 }return {'@context':'https://schema.org','@graph':g}}
function legal(p){let key=p.path.slice(1);const f=path.join(root,'content/legal',key+'.html');if(legalApproved(key))return fs.readFileSync(f,'utf8');return `<p class="legal-note">This policy is awaiting final approval from Livance. Please contact the team for the current policy before providing personal information or making a booking.</p><p>${link('/contact','Contact Livance','btn btn-ghost')}</p>`}
// The final SEO homepage is constructed from the user's supplied Demo 1 layout.
// All URLs and business copy are mapped to the approved React/SEO source.
const referenceHome=fs.readFileSync(path.join(root,'content/home-reference-SEO.html'),'utf8');
// Prices and centre facts come from content/settings.json, never from the template.
// The homepage plan cards again, for the Virtual Office page. There each button opens its own checkout.
function virtualOfficePlans(preview){
 const home=homeFromReference(null,preview),start=home.indexOf('<section class="plans">'),end=home.indexOf('</section>',start);
 if(start<0||end<0)throw Error('Homepage plan cards missing');
 return home.slice(start,end+10).replace('class="plans"','class="plans" id="vo-plans"').replace(/data-plan="(\w+)" href="\/virtual-office"/g,(_,plan)=>plan==='address'&&!settings.businessAddressCheckoutApproved?'href="/contact?page=%2Fvirtual-office"':`data-event="checkout_click" href="/virtual-office/checkout?plan=${plan}"`);
}
function homeFromReference(p,preview){const {prices,centres}=settings;const facts={price_company:fmt(prices.company),price_gst:fmt(prices.gst),price_address:fmt(prices.address),price_day:fmt(prices.day),price_meeting:fmt(prices.meeting),tax:String(prices.tax),size_delhi:centres.delhi.size,size_gurgaon:centres.gurgaon.size};return referenceHome.replace(/\{\{(\w+)\}\}/g,(_,key)=>{if(!facts[key])throw new Error('Unknown homepage value: '+key);return esc(facts[key]);}).replace(/href="(\/private-cabins|\/virtual-office\/business-address)"/g,(whole,url)=>preview||live(url)?whole:url==='/private-cabins'?'href="/contact?need=Private%20cabin"':'href="/virtual-office"');}
function pageBody(p,preview=false){if(p.path==='/')return homeFromReference(p,preview);if(p.id>=14&&p.id<=16)return `<section class="page-head"><div class="wrap legal-body">${crumb(p)}<h1>${esc(p.h1)}</h1>${legal(p)}</div></section>`;if(p.priority!=='P0'&&!laterLive(p)&&!preview)return `<section class="page-head"><div class="wrap narrow">${crumb(p)}<h1>${esc(p.h1)}</h1><p class="lede">This page is not part of the launch release.</p><p>${link('/contact','Enquire','btn btn-primary')}</p></div></section>`;let [hero,...rest]=p.sections;const ph=photos(p,hero,true,preview);let head=`<section class="site-hero ${ph?'with-photo':''}"><div class="wrap">${crumb(p)}<div class="hero-grid"><div class="copy"><p class="eyebrow">${p.path==='/'?'LIVANCE · DELHI NCR':p.path.startsWith('/virtual-office')?'VIRTUAL OFFICE':p.path.startsWith('/locations')?'OUR CENTRES':'LIVANCE COWORKING'}</p><h1>${esc(p.h1)}</h1>${p.path==='/gallery'&&(!settings.approvedPhotos||!settings.approvedPhotoFiles.length)?substitute(hero.html,p).replace('Real photos of both centres.',''):substitute(hero.html,p)}</div>${ph}</div></div></section>`;const body=rest.map((s,i)=>{if(!s.html.trim()&&!s.photos.length&&!reviews(p,s)&&!testimonials(p,s)&&!(p.path==='/contact'&&s.title==='Send an enquiry'))return '';const im=photos(p,s,false,preview);let h=substitute(s.html,p)+testimonials(p,s)+reviews(p,s);if(p.path==='/gallery'&&(!settings.approvedPhotos||!settings.approvedPhotoFiles.length)&&s.photos.length)h+=`<p class="gallery-pending">Centre photos will be published after approval.</p>`;if(p.path==='/contact'&&s.title==='Send an enquiry')h=formFor(p);if(p.path==='/contact'&&s.title==='Our centres')h=h.replace('<p>Email:</p>','')+Object.entries(settings.centres).filter(([k])=>k==='gurgaon'||settings.delhiWhatsAppApproved).map(([k,c])=>`<p><a class="btn btn-ghost" data-event="whatsapp_click" data-centre="${k}" href="https://wa.me/${phone(c).replace('+','')}">WhatsApp ${esc(c.name)}</a></p>`).join('')+(settings.publicEnquiryEmail?`<p>Email: <a href="mailto:${esc(settings.publicEnquiryEmail)}">${esc(settings.publicEnquiryEmail)}</a></p>`:'');const last=i===rest.length-1;return `<section class="content-section ${last?'final-cta':i%2===0?'alt':''} ${s.title.startsWith('Questions')?'faq-section':''}" data-section="${esc(s.title)}"><div class="wrap section-inner"><div class="section-title"><p class="eyebrow">${last?'GET IN TOUCH':String(i+1).padStart(2,'0')+' / LIVANCE'}</p><h2>${esc(s.title)}</h2></div><div class="section-copy ${s.title.startsWith('Questions')?'faq':s.title==='What do you need?'?'choice-cards':''}">${h}${im?`<div class="photo-grid">${im}</div>`:''}</div></div></section>`}).join('');return head+body+(laterLinks(p)?`<section class="content-section"><div class="wrap"><h2>Explore more</h2>${laterLinks(p)}</div></section>`:'')+(p.path!=='/contact'?`<section class="content-section alt" aria-labelledby="inline-enquiry-title"><div class="wrap section-inner"><div class="section-title"><h2 id="inline-enquiry-title">Send an enquiry</h2><p>Our team usually replies within 30 minutes during working hours.</p></div>${formFor(p)}</div></section>`:'')}
function renderPageRaw(p,preview=false){const robots=isIndex(p)?'index, follow':'noindex, follow';return `<!doctype html><html lang="en" data-photos-approved="${settings.approvedPhotos}" data-privacy-approved="${legalApproved('privacy-policy')}" data-ga4="${settings.analyticsApproved&&/^G-[A-Z0-9]+$/.test(settings.analyticsMeasurementId)?esc(settings.analyticsMeasurementId):''}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#2563EB"><link rel="icon" type="image/png" href="/favicon.png"><title>${esc(substitute(p.title))}</title><meta name="description" content="${esc(substitute(p.description))}"><meta name="robots" content="${robots}"><link rel="canonical" href="${settings.domain+p.path}"><meta property="og:title" content="${esc(p.social)}"><meta property="og:description" content="${esc(substitute(p.description))}"><meta property="og:url" content="${settings.domain+p.path}"><meta property="og:type" content="website"><link rel="stylesheet" href="/site/original.css"><link rel="stylesheet" href="/site/site.css"><script type="application/ld+json">${JSON.stringify(schema(p)).replaceAll('<','\\u003c')}</script><script src="/site/site.js" defer></script></head><body>${header(p)}<main id="main" class="${p.path==='/'?'reference-home':''}" data-theme="light" data-page="${esc(p.path)}">${pageBody(p,preview)}</main>${footer()}</body></html>`}
function dedicatedSeatsPhotos(html,preview=false){
  const allowed=file=>preview||(settings.approvedPhotos&&settings.approvedPhotoFiles.includes(file));
  const photo=(file,alt,caption,extra='')=>allowed(file)?`<figure class="dedicated-photo ${extra}"><img src="/site/${file}" alt="${esc(alt)}" width="800" height="560" loading="lazy" decoding="async"><figcaption>${esc(caption)}</figcaption></figure>`:'';
  const strip=[
    photo('cc-open-desks.webp','Dedicated desks at Livance NH-8 Gurgaon','Gurgaon · dedicated desks','dedicated-photo-wide'),
    photo('cc-cabin.webp','Private cabin at Livance NH-8 Gurgaon','Gurgaon · private cabin'),
    photo('gh-workspace.webp','Dedicated seating at Livance Ghitorni Delhi','Delhi · dedicated desks','dedicated-photo-wide'),
    photo('gh-lounge.webp','Lounge at Livance Ghitorni Delhi','Delhi · lounge')
  ].join('');
  const showcase=[
    {name:'Livance NH-8',city:'GURGAON',href:'/locations/nh-8',photos:[photo('cc-open-desks.webp','Open dedicated desk area at Livance NH-8','Dedicated seating','dedicated-photo-lead'),photo('cc-meeting-room-a.webp','Meeting room at Livance NH-8','Meeting room'),photo('cc-cabin.webp','Private cabin at Livance NH-8','Private cabin')]},
    {name:'Livance Ghitorni',city:'DELHI',href:'/locations/ghitorni',photos:[photo('gh-workspace.webp','Open dedicated desk area at Livance Ghitorni','Dedicated seating','dedicated-photo-lead'),photo('gh-boardroom.webp','Boardroom at Livance Ghitorni','Boardroom'),photo('gh-lounge.webp','Lounge at Livance Ghitorni','Lounge')]}
  ].filter(centre=>centre.photos.some(Boolean));
  if(!strip&&!showcase.length)return html;
  const heroStart=html.indexOf('<section class="site-hero');
  const heroEnd=html.indexOf('</section>',heroStart);
  if(heroStart<0||heroEnd<0)throw new Error('Dedicated seats hero section not found');
  html=html.slice(0,heroEnd)+'<div class="wrap" style="padding:18px"><a href="/dedicated-seats/checkout" style="display:inline-block;background:#2257dc;color:white;border-radius:9px;padding:15px 24px;font-weight:700">Book a dedicated desk</a></div>'+html.slice(heroEnd);
  const afterHero=html.indexOf('</section>',heroStart)+10;
  if(strip)html=html.slice(0,afterHero)+`<section class="dedicated-gallery" aria-label="Photos of our dedicated seating spaces"><div class="wrap"><div class="dedicated-gallery-grid">${strip}</div></div></section>`+html.slice(afterHero);
  const centreStart=html.indexOf('data-section="The two centres side by side"');
  const centreEnd=html.indexOf('</section>',centreStart);
  if(centreStart<0||centreEnd<0)throw new Error('Dedicated seats centre comparison not found');
  const cards=showcase.map(centre=>`<article class="dedicated-centre"><div class="dedicated-centre-head"><div><p class="eyebrow">${centre.city}</p><h3>${centre.name}</h3></div><a href="${centre.href}" aria-label="Explore ${centre.name}">Explore centre <span aria-hidden="true">↗</span></a></div><div class="dedicated-centre-grid">${centre.photos.join('')}</div></article>`).join('');
  html=html.slice(0,centreEnd+10)+`<section class="dedicated-centres" aria-labelledby="dedicated-centres-title"><div class="wrap"><div class="dedicated-centres-intro"><p class="eyebrow">A CLOSER LOOK</p><h2 id="dedicated-centres-title">See where you could work.</h2><p>Explore the desks and shared spaces at both centres.</p></div><div class="dedicated-centre-list">${cards}</div></div></section>`+html.slice(centreEnd+10);
  return html.replace('</head>','<link rel="stylesheet" href="/site/dedicated-seats.css"></head>');
}
function dayPassBookingSection(){
 const image='/site/cc-open-desks.webp';
 return `<section class="lv-day-booking" aria-label="Choose a Livance day pass" data-day-price="${settings.prices.day}" id="day-pass-booking"><div class="wrap"><div class="lv-dp-split"><div class="lv-dp-main">
  <div class="lv-dp-picker"><button type="button" class="is-selected" data-lv-dp-centre="gurugram" aria-pressed="true">Cyber City, Gurugram</button><button type="button" data-lv-dp-centre="ghitorni" aria-pressed="false">Ghitorni, New Delhi</button></div>
  <h2>1. Choose a day</h2><div class="lv-dp-days" data-lv-dp-days role="group" aria-label="Choose your visit date"></div>
  <h2>2. How many people?</h2><div class="lv-dp-quantity"><button type="button" data-lv-dp-minus aria-label="Decrease day passes">−</button><output data-lv-dp-count>1</output><button type="button" data-lv-dp-plus aria-label="Increase day passes">+</button></div>
  <p class="lv-dp-note">Dates shown are requestable. Final seat availability and amount are verified securely during checkout.</p>
  <h2>Where you'll sit</h2><img class="lv-dp-photo" data-lv-dp-image src="${image}" alt="Open desks in Livance Cyber City, Gurugram" width="960" height="630" loading="lazy" decoding="async">
  <p class="lv-dp-note lv-dp-paynote">Payment is processed through secure Razorpay checkout after confirming customer details.</p>
 </div><aside class="lv-dp-summary"><span class="lv-dp-eyebrow">YOUR DAY PASS</span><h3 data-lv-dp-name>Cyber City, Gurugram</h3><p data-lv-dp-when>Select your day</p><div class="lv-dp-cost"><span data-lv-dp-line>1 × ₹500</span><strong data-lv-dp-sub>₹500</strong></div><div class="lv-dp-cost"><span>GST 18%</span><strong data-lv-dp-tax>₹90</strong></div><div class="lv-dp-total"><strong>Total</strong><strong data-lv-dp-total>₹590</strong></div><a data-lv-dp-continue href="/book?type=day_pass" class="lv-dp-button" aria-disabled="true">Choose a day to continue</a><p class="lv-dp-note">Payment is processed through secure Razorpay checkout after confirming customer details.</p></aside></div></div></section>`;
}
// Photographs supplied with this exact project; no stock imagery or invented locations.
function virtualOfficeCentreGallery(){
 const groups=[
  {id:'gurugram',name:'Cyber City, Gurugram',address:settings.centres.gurgaon.address,images:[['cc-open-desks.webp','Open workstations at Livance Gurgaon'],['cc-meeting-room-a.webp','Meeting room at Livance Gurgaon'],['cc-cabin.webp','Private cabin at Livance Gurgaon']]},
  {id:'ghitorni',name:'Ghitorni, New Delhi',address:settings.centres.delhi.address,images:[['gh-workspace.webp','Workspace at Livance Delhi'],['gh-boardroom.webp','Boardroom at Livance Delhi'],['gh-huddle-room.webp','Meeting room at Livance Delhi']]}
 ];
 const panels=groups.map((g,i)=>`<div class="vo-gallery-panel" id="vo-gallery-${g.id}" role="tabpanel" aria-labelledby="vo-gallery-tab-${g.id}" ${i?'hidden':''}><p class="vo-gallery-address">${esc(g.address)}</p><div class="vo-gallery-grid">${g.images.map(([file,alt],j)=>`<figure class="vo-gallery-photo ${j===0?'vo-gallery-feature':''}"><img src="/site/${file}" alt="${esc(alt)}" width="${j===0?960:480}" height="${j===0?700:345}" loading="lazy" decoding="async"></figure>`).join('')}</div></div>`).join('');
 return `<section class="vo-centre-gallery" id="vo-centre-gallery" aria-label="Explore our virtual office centres"><div class="wrap"><div class="vo-gallery-tabs" role="tablist" aria-label="Choose a Livance centre">${groups.map((g,i)=>`<button type="button" role="tab" id="vo-gallery-tab-${g.id}" aria-controls="vo-gallery-${g.id}" aria-selected="${i===0}" tabindex="${i===0?0:-1}">${esc(g.name)}</button>`).join('')}</div>${panels}</div></section>`;
}
// Names the parts of a page's opening section, so phones can show heading, price, button and
// photo on the first screen. The words, links and their order in the page stay as they are.
function nameHeroParts(html){
 const start=html.indexOf('<section class="site-hero'),end=html.indexOf('</section>',start);
 if(start<0)return html;
 const hero=html.slice(start,end),booking=/class="(live-book-action|hero-book)"/.test(hero);let lead=false;
 const named=hero.replace(/<p>([\s\S]*?)<\/p>/g,(_,inner)=>{
  const call=/href="tel:/.test(inner),button=/class="btn /.test(inner);
  let name=button?(booking?'hero-help':'hero-act'):call?'hero-calls':/^<strong>₹/.test(inner)?'hero-price':lead?'hero-more':'hero-lead';
  if(name==='hero-lead')lead=true;
  if(call)inner=inner.replace(/(Delhi|Gurgaon|Call)\s*(<a [^>]*href="tel:[^>]*>[^<]*<\/a>)/g,'<span class="hero-call">$1 $2</span>').replace(/<\/span>\s*·\s*<span/g,'</span><span class="hero-dot"> · </span><span');
  return `<p class="${name}">${inner}</p>`;
 });
 return html.slice(0,start)+named+html.slice(end);
}
function renderPageCore(p,preview=false){let html=polishPage(renderPageRaw(p,preview),p,preview,settings);if(p.path==='/dedicated-seats')html=dedicatedSeatsPhotos(html,preview);
  if(p.path==='/virtual-office'){
    const galleryAnchor=html.indexOf('<section class="site-hero');
    const galleryEnd=html.indexOf('</section>',galleryAnchor);
    if(galleryAnchor<0||galleryEnd<0)throw Error('Virtual Office hero missing, cannot add centre gallery');
    // 1 hero, 2 centres, 3 plan cards, 4 document preview, then the original sections.
    html=html.slice(0,galleryEnd+10)+virtualOfficeCentreGallery()+virtualOfficePlans(preview)+virtualOfficeDocumentPreview()+html.slice(galleryEnd+10);
    html=html.replace('</head>','<link rel="stylesheet" href="/site/virtual-office-gallery.css"><script src="/site/virtual-office-gallery.js" defer></script></head>');
    // Make this important section discoverable immediately from the hero.
    html=html.replace('</h1>','</h1><p class="vo-preview-jump"><a class="btn btn-ghost" href="#vo-document-preview">Preview your documents</a></p>');
    html=html.replace('</head>','<link rel="stylesheet" href="/site/virtual-office-doc-preview.css"><script src="/site/virtual-office-doc-preview.js" defer></script><script type="module" src="'+(preview?'/client/src/document-mount.jsx':'/assets/documentPreview.js')+'"></script></head>');
  }
  if(p.path==='/day-pass'){
    const hero=html.indexOf('<section class="site-hero');
    const end=html.indexOf('</section>',hero);
    if(hero<0||end<0)throw new Error('Day Pass hero anchor missing');
    html=html.slice(0,end+10)+dayPassBookingSection()+html.slice(end+10);
    html=html.replace('</head>','<link rel="stylesheet" href="/site/day-pass-booking.css"><script src="/site/day-pass-booking.js" defer></script></head>');
  }
  if(['/meeting-rooms','/day-pass'].includes(p.path)){const url=p.path==='/day-pass'?'/book?type=day_pass':'/book';html=html.replace(/(<h1[^>]*>[\s\S]*?<\/h1>)/i,'$1<div class="live-book-action"><a class="btn btn-primary" href="'+url+'">'+(p.path==='/day-pass'?'Book a day pass':'Book a meeting room')+'</a></div>');}return html.replace('</head>','<link rel="stylesheet" href="/site/final-ui-tuning.css"></head>')}
export function missingPage(){return `<!doctype html><html lang="en" data-theme="light"><head><meta name="color-scheme" content="only light"><title>Page not found | Livance</title><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/site/unified-chrome.css"><link rel="stylesheet" href="/site/final-ui-tuning.css"><link rel="stylesheet" href="/site/livance-site.css"><script src="/site/site.js" defer></script><script src="/site/livance-motion.js" defer></script><meta charset="utf-8"></head><body class="editorial-site">${header({path:'/404'})}<main id="main" class="lv-missing"><section><strong>404 &nbsp; / &nbsp; PAGE NOT FOUND</strong><h1>Looking for a workspace?</h1><p>This link may have changed. Find a workspace below, or open your dashboard to see existing bookings.</p><div><a class="btn btn-primary" href="/">Return home</a><a class="btn btn-ghost" href="/dashboard">My dashboard</a></div></section><nav aria-label="Explore Livance"><img src="/site/cc-open-desks.webp" alt="Livance coworking desks"><a href="/workspaces">Browse workspaces</a><a href="/virtual-office">Virtual office</a><a href="/contact">Contact the team</a></nav></main>${footer()}</body></html>`}
function buildSiteCore(out){for(const [key,flag] of [['privacy-policy','privacyApproved'],['terms','termsApproved'],['refund-policy','refundApproved']])if(settings[flag]&&!legalApproved(key))console.warn('WARNING: '+flag+' is true but legal content is missing or contains approval placeholders: '+key+'; rendering unapproved placeholder (noindex).');fs.mkdirSync(out,{recursive:true});const siteDir=path.join(out,'site-pages');fs.mkdirSync(siteDir,{recursive:true});for(const p of pages){const html=renderPage(p);fs.writeFileSync(path.join(siteDir,filename(p.path)+'.html'),html);if(p.path==='/')fs.writeFileSync(path.join(out,'index.html'),html)}fs.writeFileSync(path.join(out,'robots.txt'),`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /dashboard\nDisallow: /virtual-office/checkout\nDisallow: /book\nDisallow: /user-login\nDisallow: /reference/\nDisallow: /portal.html\nSitemap: ${settings.domain}/sitemap.xml\n`);fs.writeFileSync(path.join(out,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.filter(isIndex).map(p=>`<url><loc>${settings.domain+p.path}</loc></url>`).join('')}</urlset>`);fs.writeFileSync(path.join(out,'404.html'),missingPage())}
function routesConfigCore(){const redirects=[{source:'/:path*',has:[{type:'host',value:'www.livance.co.in'}],destination:'https://livance.co.in/:path*',statusCode:301}];if(settings.landingRedirectApproved)redirects.push({source:'/landing',destination:'/virtual-office',statusCode:301});if(settings.hotDesksLive&&live('/hot-desks'))redirects.push({source:'/hot-desk',destination:'/hot-desks',statusCode:301});const rewrites=[{source:'/api/:path*',destination:'/api/index.js?__route=:path*'},...pages.filter(p=>p.path!=='/').map(p=>({source:p.path,destination:'/site-pages/'+filename(p.path)+'.html'})),{source:'/landing',destination:'/site-pages/virtual-office.html'},{source:'/hot-desk',destination:'/site-pages/workspaces.html'},{source:'/dedicated-desk',destination:'/site-pages/dedicated-seats.html'},{source:'/locations/cyber-city-gurugram',destination:'/site-pages/locations--nh-8.html'},{source:'/locations/ghitorni-delhi',destination:'/site-pages/locations--ghitorni.html'},...utilityPaths.map(p=>({source:p,destination:'/portal.html'})),...['/admin','/dashboard','/success'].map(p=>({source:p+'/:path*',destination:'/portal.html'}))];return {version:2,buildCommand:'npm run build',outputDirectory:'dist',...(redirects.length?{redirects}:{}),rewrites,crons:[{path:'/api/v2/guest/jobs/documents',schedule:'0 3 * * *'}]}}
export function devPage(url){const pathname=new URL(url,'http://localhost').pathname.replace(/\/$/,'')||'/';let p=lookup(pathname);if(p)return {html:renderPage(p,true)};let target={'/landing':'/virtual-office','/hot-desk':'/workspaces','/dedicated-desk':'/dedicated-seats','/locations/cyber-city-gurugram':'/locations/nh-8','/locations/ghitorni-delhi':'/locations/ghitorni'}[pathname];if(pathname==='/landing'&&settings.landingRedirectApproved)return {redirect:'/virtual-office'};if(pathname==='/hot-desk'&&settings.hotDesksLive&&live('/hot-desks'))return {redirect:'/hot-desks'};if(target)return {html:renderPage(lookup(target))};if(isUtility(pathname))return {portal:true};return null;}
const discoveryLinks='<link rel="describedby" href="/llms.txt" type="text/markdown"><link rel="ard" href="/.well-known/ard.json" type="application/json">';
export function renderPage(p,preview=false){return nameHeroParts(premiumPage(renderPageCore(p,preview),p,preview,settings)).replace('</head>',discoveryLinks+'</head>')}
export function buildSite(out){
  const llms=fs.readFileSync(path.join(root,'public','llms.txt'),'utf8');
  const listed=[...llms.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(match=>match[1]).filter(url=>url.startsWith(settings.domain+'/'));
  const indexable=pages.filter(isIndex).map(page=>settings.domain+page.path);
  if(listed.length!==indexable.length||indexable.some(url=>!listed.includes(url)))throw new Error('public/llms.txt must link to every live, indexable page exactly once.');
  buildSiteCore(out);
  for(const file of ['llms.txt','.well-known/ard.json','.well-known/agent-skills/livance-booking/SKILL.md']){
    const source=path.join(root,'public',file),destination=path.join(out,file);
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    fs.copyFileSync(source,destination);
  }
  inlineStyles(out);
}
// Published pages carry their own styles, so the first paint never waits for a stylesheet.
function inlineStyles(out){
  const css=new Map(),read=name=>{
    if(!css.has(name)){
      const text=fs.readFileSync(path.join(root,'client/public/site',name),'utf8');
      if(/<\/style/i.test(text)||/url\((?!["']?(?:\/|data:))/.test(text))throw new Error(name+' cannot be placed inside a page.');
      css.set(name,text.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\n\s*/g,'\n').trim());
    }
    return css.get(name);
  };
  const folder=path.join(out,'site-pages'),files=fs.readdirSync(folder).filter(file=>file.endsWith('.html')).map(file=>path.join(folder,file));
  for(const file of [...files,path.join(out,'index.html'),path.join(out,'404.html')]){
    if(!fs.existsSync(file))continue;
    const html=fs.readFileSync(file,'utf8');
    fs.writeFileSync(file,html.replace(/<link rel="stylesheet" href="\/site\/([a-z0-9-]+\.css)">/g,(_,name)=>`<style data-from="/site/${name}">${read(name)}</style>`));
  }
}
// The Supabase project is in Seoul (ap-northeast-2). Running the API beside it removes a
// long round trip from every database step. Change this if the project moves.
export function routesConfig(){return {...routesConfigCore(),regions:['icn1'],functions:{'api/index.js':{includeFiles:'{content,sandbox}/**'}},headers:[
  {source:'/(site|images)/(.*)\\.(webp|jpg|png|svg|woff2)',headers:[{key:'Cache-Control',value:'public, max-age=604800, stale-while-revalidate=2592000'}]},
  {source:'/.well-known/agent-skills/(.*)',headers:[{key:'Content-Type',value:'text/markdown; charset=utf-8'}]},
  {source:'/llms.txt',headers:[{key:'Content-Type',value:'text/markdown; charset=utf-8'}]},
  {source:'/.well-known/ard.json',headers:[{key:'Content-Type',value:'application/json; charset=utf-8'}]}
]}}
if(process.argv.includes('--config'))fs.writeFileSync(path.join(root,'vercel.json'),JSON.stringify(routesConfig(),null,2)+'\n');
if(process.argv.includes('--output'))buildSite(path.resolve(process.argv[process.argv.indexOf('--output')+1]));
