// Customer payment receipt / GST invoice, drawn as one A4 page.
// Indian-script text remains in the UTF-8 email body; for statutory invoices, use
// Latin-script registered names so the standard PDF base font does not lose glyphs.
import {newPdf,latin,wrap,drawLines,rightText,rule,brand,color,WIDTH,HEIGHT,MARGIN,INNER,PLANS,CENTRES} from './pdf-style.js';

const validGstin=value=>/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(value||'').toUpperCase());
export const sellerConfigured=(env=process.env)=>Boolean(env.INVOICE_GST_INVOICE_APPROVED==='true'&&env.INVOICE_SELLER_NAME?.trim()&&env.INVOICE_SELLER_ADDRESS?.trim()&&validGstin(env.INVOICE_SELLER_GSTIN)&&/^\d{4,8}$/.test(String(env.INVOICE_SERVICE_SAC||'')));
const money=paise=>'INR '+(Number(paise||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const SERVICES={virtual_office:'Virtual office',meeting_room:'Meeting room',day_pass:'Day pass',dedicated_desk:'Dedicated desk'};
const words=value=>String(value||'').replace(/[_-]+/g,' ').replace(/^./,c=>c.toUpperCase());
const ADDONS={sign_a4:'A4 sheet signage',sign_sunboard:'Permanent sunboard signage',sign_metal:'Permanent metallic signage',ca:'CA assistance',mail:'Mail scan and forwarding'};
const day=value=>new Date(value).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'});
const hour=value=>String(value).padStart(2,'0')+':00';

function serviceLines(sel,kind,params){
 const facts=[CENTRES[sel.centre]||words(sel.centre)];
 if(params.date)facts.push(/^\d{4}-\d{2}-\d{2}$/.test(params.date)?day(params.date+'T12:00:00+05:30'):params.date);
 if(Number.isFinite(params.start)&&params.hours)facts.push(hour(params.start)+' to '+hour(params.start+params.hours));
 if(params.months)facts.push(params.months+' months');
 if(params.qty)facts.push(params.qty+(Number(params.qty)===1?' person':' people'));
 const extra=[facts.filter(Boolean).join('  |  ')];
 if(sel.business)extra.push('Business: '+sel.business);
 if(params.addons?.length)extra.push('Add-ons: '+params.addons.map(key=>ADDONS[key]||words(key)).join(', '));
 return {name:(SERVICES[kind]||words(kind))+(params.plan?': '+(PLANS[params.plan]||words(params.plan)):''),extra};
}

export async function buildGuestPdf(order,doc,env=process.env){
 const tax=doc.document_type==='tax_invoice'&&sellerConfigured(env)&&!order.quote?.override;
 const number=(order.quote?.trial?'LV-TRIAL-':tax?'LV-INV-':'LV-R-')+String(doc.document_no).padStart(6,'0');
 const sel=order.selection||{},billing=order.billing||{},quote=order.quote||{},date=order.paid_at||new Date().toISOString();
 const heading=tax?'GST TAX INVOICE':'PAYMENT RECEIPT';
 const d=await newPdf('Livance '+number),page=d.pdf.addPage([WIDTH,HEIGHT]),right=WIDTH-MARGIN;
 const text=(value,x,y,size,{strong=false,ink=color.ink}={})=>page.drawText(latin(d,value),{x,y,size,font:strong?d.bold:d.font,color:ink});
 const block=(value,x,y,size,width,{strong=false,ink=color.text,max=3}={})=>drawLines(page,wrap(d,latin(d,String(value??'').replaceAll('*','')),size,width,strong).slice(0,max),{x,y,size,ink});

 brand(d,page);
 rightText(page,heading,{x:right,y:787,size:12,font:d.bold});
 rightText(page,number,{x:right,y:771,size:10,font:d.font,ink:color.text});

 let y=740;
 const notice=order.quote?.trial?['REAL PAYMENT - NO RESERVATION','This is a real INR 1 trial payment. No service or booking has been created.']
  :order.mode==='test'?['TEST ONLY - NO REAL PAYMENT','No money was charged and no service has been created.']:null;
 if(notice){
  page.drawRectangle({x:MARGIN,y:y-42,width:INNER,height:46,color:color.tint});
  page.drawRectangle({x:MARGIN,y:y-42,width:3,height:46,color:color.orange});
  text(notice[0],MARGIN+16,y-14,9.5,{strong:true,ink:color.orange});text(notice[1],MARGIN+16,y-29,9.5,{ink:color.text});
  y-=66;
 }

 // Amount first: it is what people open a receipt for.
 page.drawRectangle({x:MARGIN,y:y-84,width:INNER,height:88,color:color.mist});
 text('Amount paid',MARGIN+20,y-20,10,{ink:color.text});
 text(money(order.amount_paise),MARGIN+20,y-56,30,{strong:true});
 page.drawRectangle({x:right-74,y:y-30,width:54,height:20,color:color.greenTint});
 text('PAID',right-60,y-24,10,{strong:true,ink:color.green});
 rightText(page,latin(d,day(date)),{x:right-20,y:y-56,size:11,font:d.bold});
 rightText(page,'Payment date',{x:right-20,y:y-70,size:9,font:d.font,ink:color.soft});
 y-=118;

 const half=INNER/2-14,second=MARGIN+INNER/2+14;
 text('BILLED TO',MARGIN,y,8.5,{strong:true,ink:color.soft});text('FROM',second,y,8.5,{strong:true,ink:color.soft});
 let left=block(billing.name||order.guest_name||'Customer',MARGIN,y-18,12,half,{strong:true,ink:color.ink,max:5});
 left=block(order.member_email||order.guest_email||'',MARGIN,left,10,half);
 if(billing.address)left=block(billing.address,MARGIN,left,10,half,{max:4});
 if(billing.gstin)left=block('GSTIN: '+billing.gstin,MARGIN,left,10,half);
 let from=block(env.INVOICE_SELLER_NAME||'Livance',second,y-18,12,half,{strong:true,ink:color.ink,max:5});
 if(env.INVOICE_SELLER_ADDRESS)from=block(env.INVOICE_SELLER_ADDRESS,second,from,10,half,{max:4});
 if(tax)from=block('GSTIN: '+env.INVOICE_SELLER_GSTIN,second,from,10,half);
 from=block('hello@livance.co.in',second,from,10,half);
 y=Math.min(left,from)-22;

 page.drawRectangle({x:MARGIN,y:y-9,width:INNER,height:26,color:color.ink});
 text('Description',MARGIN+14,y,9.5,{strong:true,ink:color.white});
 rightText(page,'Amount',{x:right-14,y,size:9.5,font:d.bold,ink:color.white});
 y-=32;
 const item=serviceLines(sel,sel.kind||order.kind||'',sel.params||{});
 rightText(page,money(tax?quote.taxable_paise:order.amount_paise),{x:right-14,y,size:11,font:d.font});
 y=block(item.name,MARGIN+14,y,11.5,INNER-150,{strong:true,ink:color.ink,max:2});
 for(const line of item.extra)if(line)y=block(line,MARGIN+14,y,9.5,INNER-150);
 if(tax)y=block('SAC '+env.INVOICE_SERVICE_SAC+'  |  GST '+(env.INVOICE_GST_RATE||'18')+'%  |  Place of supply: '+(sel.centre==='ghitorni'?'Delhi':'Haryana'),MARGIN+14,y,9.5,INNER-150);
 y-=6;rule(page,y);y-=22;

 const total=(label,value,strong)=>{const size=strong?14:10;text(label,MARGIN+INNER/2,y,size,{strong,ink:strong?color.ink:color.text});rightText(page,value,{x:right-14,y,size,font:strong?d.bold:d.font});y-=strong?28:18};
 if(tax){
  total('Taxable value',money(quote.taxable_paise));
  if(Number(quote.igst_paise))total('IGST',money(quote.igst_paise));
  else{total('CGST',money(quote.cgst_paise));total('SGST',money(quote.sgst_paise))}
  y-=4;
 }
 total('Total paid',money(order.amount_paise),true);
 y-=14;

 text('PAYMENT DETAILS',MARGIN,y,8.5,{strong:true,ink:color.soft});y-=10;rule(page,y);y-=18;
 for(const [label,value] of [['Payment ID',order.razorpay_payment_id],['Order reference',order.id],['Paid through','Razorpay'],['Payment status','Captured']]){
  if(!value)continue;
  text(label,MARGIN,y,10,{ink:color.text});rightText(page,latin(d,value),{x:right,y,size:10,font:d.font});
  y-=9;rule(page,y);y-=17;
 }

 rule(page,78);
 text(tax?'Computer-generated tax invoice.':'This is a verified payment receipt, not a GST tax invoice.',MARGIN,60,9.5,{strong:true});
 text('Questions about this payment? Write to hello@livance.co.in and mention '+number+'.',MARGIN,45,9.5,{ink:color.text});
 return {filename:number+'.pdf',number,tax,content:Buffer.from(await d.pdf.save())};
}
