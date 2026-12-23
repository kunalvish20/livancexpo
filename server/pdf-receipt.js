// Minimal dependency-free A4 PDF for ASCII/Latin invoice fields. No raw HTML or user JS.
// Indian-script text remains in the UTF-8 email body; for statutory invoices, use
// Latin-script registered names so the standard PDF base font does not lose glyphs.
const E=x=>String(x??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7E]/g,'?').replace(/[\\()]/g,'\\$&').slice(0,160);
export function makeOnePagePdf(lines){
 const fragments=['0.12 0.19 0.32 rg','0.1 0.22 0.48 RG'];
 let y=802;
 for(const line of lines.slice(0,43)){
  const size=line.head?18:line.subhead?12:10;
  const txt=E(line.text??line);
  fragments.push(`BT /F1 ${size} Tf 44 ${y} Td (${txt}) Tj ET`);
  y-=line.head?32:line.subhead?24:17;
 }
 const stream=fragments.join('\n')+'\n';
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`
 ];
 let doc='%PDF-1.4\n';const offsets=[0];
 for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(doc));doc+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
 const xref=Buffer.byteLength(doc);doc+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
 for(const off of offsets.slice(1))doc+=`${String(off).padStart(10,'0')} 00000 n \n`;
 doc+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
 return Buffer.from(doc,'latin1');
}
const validGstin=value=>/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(value||'').toUpperCase());
export const sellerConfigured=(env=process.env)=>Boolean(env.INVOICE_GST_INVOICE_APPROVED==='true'&&env.INVOICE_SELLER_NAME?.trim()&&env.INVOICE_SELLER_ADDRESS?.trim()&&validGstin(env.INVOICE_SELLER_GSTIN)&&/^\d{4,8}$/.test(String(env.INVOICE_SERVICE_SAC||'')));
const money=paise=>'INR '+(Number(paise||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
export function buildGuestPdf(order,doc,env=process.env){
 const tax=doc.document_type==='tax_invoice'&&sellerConfigured(env)&&!order.quote?.override;
 const number=(order.quote?.trial?'LV-TRIAL-':tax?'LV-INV-':'LV-R-')+String(doc.document_no).padStart(6,'0');
 const sel=order.selection||{},billing=order.billing||{},quote=order.quote||{},date=order.paid_at||new Date().toISOString();
 const rows=[
  {text:order.quote?.trial?'LIVANCE / REAL PAYMENT - NO RESERVATION':order.mode==='test'?'LIVANCE / TEST ONLY - NO REAL PAYMENT':'LIVANCE',head:true},
  {text:tax?'GST TAX INVOICE':'PAYMENT RECEIPT',subhead:true},
  {text:'Reference: '+number},
  {text:'Issued: '+new Date(date).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})},
  {text:'Seller: '+(env.INVOICE_SELLER_NAME||'Livance')},
  ...(env.INVOICE_SELLER_ADDRESS?[{text:'Seller address: '+env.INVOICE_SELLER_ADDRESS}]:[]),
  ...(tax?[{text:'Seller GSTIN: '+env.INVOICE_SELLER_GSTIN},{text:'Service SAC: '+env.INVOICE_SERVICE_SAC}]:[]),
  {text:'--------------------------------------------------------------------------'},
  {text:'Billed to: '+(billing.name||order.guest_name||'Customer')},
  {text:'Customer email: '+(order.member_email||order.guest_email||'')},
  ...(billing.gstin?[{text:'Customer GSTIN: '+billing.gstin}]:[]),
  ...(billing.address?[{text:'Billing address: '+billing.address}]:[]),
  {text:'Service: '+(sel.kind||order.kind||'').replaceAll('_',' ')},
  {text:'Centre: '+(sel.centre||'')},
  ...(tax?[{text:'Place of supply (centre): '+(sel.centre==='ghitorni'?'Delhi':'Haryana')},{text:'GST rate: '+(env.INVOICE_GST_RATE||'18')+'%'}]:[]),
  ...(sel.params?.date?[{text:'Service date: '+sel.params.date}]:[]),
  ...(sel.params?.plan?[{text:'Plan: '+sel.params.plan}]:[]),
  {text:'--------------------------------------------------------------------------'},
  ...(tax?[{text:'Taxable value: '+money(quote.taxable_paise)},
           {text:'CGST: '+money(quote.cgst_paise)+' / SGST: '+money(quote.sgst_paise)},
           {text:'IGST: '+money(quote.igst_paise)}]:[]),
  {text:'Total paid: '+money(order.amount_paise),subhead:true},
  {text:'Razorpay payment: '+order.razorpay_payment_id},
  {text:'Order reference: '+order.id},
  {text:'Payment status: CAPTURED'},
  {text:tax?'Review applicable GST invoice rules and business details before public issue.':'This is a verified payment receipt, NOT a GST tax invoice.'},
  {text:'For account support: hello@livance.co.in'}
 ];
 return {filename:number+'.pdf',number,tax,content:makeOnePagePdf(rows)};
}
