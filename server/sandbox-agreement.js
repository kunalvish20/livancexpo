import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import drafts from '../client/src/data/virtual-office-docs.json' with {type:'json'};
import terms from '../content/sandbox-terms.json' with {type:'json'};
import settings from '../content/settings.json' with {type:'json'};

// Render only the drafts the customer reviews. No simulated third-party proof.
export async function sandboxAgreement(order){
 const {business,centre,params:{plan,months}}=order.selection;
 const sections=drafts.filter(x=>x.centre===centre&&x.plan===plan&&['lla','noc'].includes(x.kind));
 if(!business||!order.guest_name||sections.length!==(plan==='address'?1:2))throw Error('Incomplete trial agreement');
 const vars={company:business,signatory:order.guest_name,centre_address:centre==='ghitorni'?settings.centres.delhi.address:terms.gurugramAddress,
 date:'the date of signing',start_date:'the activation date',term:Number(months)===12?'11 months and 27 days':months+' months',
 fee:'INR '+terms.annualFeeINR[plan].toLocaleString('en-IN')+' per year'};
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const ink=rgb(.09,.14,.23),blue=rgb(.08,.29,.74),orange=rgb(.73,.26,.02);
 let page,y;
 function next(){
  page=pdf.addPage([595,842]);y=762;
  page.drawText('Livance.',{x:44,y:795,font:bold,size:17,color:blue});
  page.drawText('SANDBOX   /   FOR TESTING ONLY',{x:374,y:797,font:bold,size:10,color:orange});
  page.drawText('INR 1 trial payment   |   No service activation or valid NOC',{x:44,y:38,font:bold,size:9,color:orange});
  page.drawText(order.id+'   /   '+pdf.getPageCount(),{x:352,y:38,font,size:8,color:ink});
 }
 const chars=new Set(font.getCharacterSet());
 for(const section of sections){
  next();
  for(const raw of section.body.split('\n')){
   if(!raw.trim()||/^\|[-| :]+$/.test(raw)){y-=5;continue}
   const title=raw.startsWith('#'),size=raw.startsWith('# ')?17:title?12:10.5,f=title?bold:font;
   const str=raw.replace(/^#+ +/,'').replaceAll('**','').replace(/^\||\|$/g,'').replace(/\s*\|\s*/g,'   /   ')
    .replace(/{{(\w+)}}/g,(_,key)=>vars[key]).replaceAll('₹','INR ').replace(/\s+/g,' ').trim();
   if([...str].some(c=>!chars.has(c.codePointAt(0))))throw Object.assign(Error('Use the English spelling of your business and signer names for the sandbox PDF.'),{status:422});
   if(y<(title?130:80))next();
   let line='';
   function draw(){if(y<76)next();page.drawText(line,{x:44,y,size,font:f,color:title?blue:ink});y-=size+5;line=''}
   for(const word of str.split(' ')){
    if(line&&f.widthOfTextAtSize(line+' '+word,size)>505)draw();
    if(line)line+=' ';
    for(const c of word){if(f.widthOfTextAtSize(line+c,size)>505)draw();line+=c}
   }
   if(line)draw();y-=4;
  }
 }
 return Buffer.from(await pdf.save());
}
