import {newPdf,plain,measure,wrap,drawLines,rightText,rule,brand,color,WIDTH,HEIGHT,MARGIN,INNER,PLANS,CENTRES} from './pdf-style.js';
import drafts from '../client/src/data/virtual-office-docs.json' with {type:'json'};
import terms from '../content/sandbox-terms.json' with {type:'json'};
import settings from '../content/settings.json' with {type:'json'};

const BOTTOM=92;
// Render only the drafts the customer reviews. No simulated third-party proof.
export async function sandboxAgreement(order){
 const {business,centre,params:{plan,months}}=order.selection;
 const sections=drafts.filter(x=>x.centre===centre&&x.plan===plan&&['lla','noc'].includes(x.kind));
 if(!business||!order.guest_name||sections.length!==(plan==='address'?1:2))throw Error('Incomplete trial agreement');
 const vars={company:business,signatory:order.guest_name,centre_address:centre==='ghitorni'?settings.centres.delhi.address:terms.gurugramAddress,
 date:'the date of signing',start_date:'the activation date',term:Number(months)===12?'11 months and 27 days':months+' months',
 fee:'INR '+terms.annualFeeINR[plan].toLocaleString('en-IN')+' per year'};
 const d=await newPdf('Livance agreement '+order.id);
 // Customer values are placed after the layout is parsed, so they can never change it.
 const fill=raw=>{
  const str=plain(raw.replace(/{{(\w+)}}/g,(_,key)=>String(vars[key]).replaceAll('*','')));
  if([...str].some(c=>!d.glyphs.has(c.codePointAt(0))))throw Object.assign(Error('Use the English spelling of your business and signer names for the sandbox PDF.'),{status:422});
  return str;
 };
 let page,y;
 function next(){
  page=d.pdf.addPage([WIDTH,HEIGHT]);brand(d,page);
  const tag='SANDBOX / FOR TESTING ONLY',w=measure(d.bold,tag,8.5);
  page.drawRectangle({x:WIDTH-MARGIN-w-20,y:777,width:w+20,height:20,color:color.tint});
  page.drawText(tag,{x:WIDTH-MARGIN-w-10,y:784,size:8.5,font:d.bold,color:color.orange});
  rule(page,762);y=732;
 }
 const room=height=>{if(y-height<BOTTOM)next()};
 function paragraph(text,{x=MARGIN,size=10,width=INNER,strong=false,ink=color.text,after=7}={}){
  for(const line of wrap(d,text,size,width,strong)){room(size);y=drawLines(page,[line],{x,y,size,leading:size*1.52,ink})}
  y-=after;
 }
 function table(rows){
  const label=150,pad=11;
  rows.forEach(([a,b],i)=>{
   const la=wrap(d,fill(a),9.5,label-pad*2,true),lb=wrap(d,fill(b),9.5,INNER-label-pad*2,i===0),height=Math.max(la.length,lb.length)*14+12;
   if(y-height<BOTTOM)next();
   const top=y+10,head=i===0;
   page.drawRectangle({x:MARGIN,y:top-height,width:INNER,height,color:head?color.ink:i%2?color.white:color.mist,borderColor:head?color.ink:color.line,borderWidth:.7});
   drawLines(page,la,{x:MARGIN+pad,y:top-17,size:9.5,leading:14,ink:head?color.white:color.ink});
   drawLines(page,lb,{x:MARGIN+label+pad,y:top-17,size:9.5,leading:14,ink:head?color.white:color.text});
   y-=height;
  });
  y-=16;
 }
 function signatures(rows){
  const gap=18,width=(INNER-gap)/2,cells=[0,1].map(i=>rows.map(r=>fill(r[i])));
  const lines=cells.map(c=>c.slice(1).map((v,i)=>wrap(d,v,i?9.5:10.5,width-28,!i)));
  const height=92+Math.max(...lines.map(l=>l.flat().length))*14;
  room(height);const top=y+8;
  cells.forEach((cell,i)=>{
   const x=MARGIN+i*(width+gap);let yy=top-20;
   page.drawRectangle({x,y:top-height,width,height,color:color.white,borderColor:color.line,borderWidth:1});
   page.drawText(cell[0].toUpperCase(),{x:x+14,y:yy,size:8.5,font:d.bold,color:color.soft});yy-=48;
   rule(page,yy,x+14,width-28,color.soft);yy-=17;
   lines[i].forEach((l,n)=>{yy=drawLines(page,l,{x:x+14,y:yy,size:n?9.5:10.5,leading:14,ink:n?color.text:color.ink})});
  });
  y-=height+14;
 }
 function facts(){
  const items=[['Licensee','{{company}}'],['Authorised signatory','{{signatory}}'],['Plan',PLANS[plan]],['Centre',CENTRES[centre]],['Term','{{term}}'],['Booking reference',order.id]];
  const width=(INNER-48)/2,cells=items.map(([k,v])=>[k,wrap(d,fill(v),10.5,width,true)]),heights=[0,2,4].map(i=>24+Math.max(cells[i][1].length,cells[i+1][1].length)*14);
  const height=heights.reduce((a,b)=>a+b,0)+16,top=y+8;
  page.drawRectangle({x:MARGIN,y:top-height,width:INNER,height,color:color.mist});
  let yy=top-22;
  heights.forEach((h,row)=>{[0,1].forEach(col=>{const [k,v]=cells[row*2+col],x=MARGIN+16+col*(width+16);
   page.drawText(k,{x,y:yy,size:8.5,font:d.font,color:color.soft});drawLines(page,v,{x,y:yy-15,size:10.5,leading:14,ink:color.ink})});yy-=h});
  y-=height+18;
 }
 for(const section of sections){
  next();
  const lines=section.body.split('\n');
  for(let i=0;i<lines.length;i++){
   const raw=lines[i].trim();
   if(!raw)continue;
   if(raw.startsWith('|')){
    const rows=[];
    for(;i<lines.length&&lines[i].trim().startsWith('|');i++)if(!/^\|[-| :]+$/.test(lines[i].trim()))rows.push(lines[i].trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim()));
    i--;
    if(/^For the Licensor$/i.test(rows[0][0]))signatures(rows);else table(rows);
   }else if(raw.startsWith('# ')){paragraph(fill(raw.slice(2)),{size:20,strong:true,ink:color.ink,after:10});if(section.kind==='lla')facts();}
   else if(raw.startsWith('#')){
    // The schedule and signatures stay together on their own page.
    if(raw.startsWith('### Schedule'))next();else room(58);
    y-=7;paragraph(fill(raw.replace(/^#+ +/,'')),{size:12,strong:true,ink:color.ink,after:3});}
   else if(raw.startsWith('- ')){room(14);page.drawCircle({x:MARGIN+8,y:y+3.4,size:1.7,color:color.orange});paragraph(fill(raw.slice(2)),{x:MARGIN+20,width:INNER-20,after:3});}
   else if(raw==='Authorised Signatory'){room(60);y-=34;rule(page,y+14,MARGIN,190,color.soft);paragraph(raw,{after:14});}
   else paragraph(fill(raw));
  }
 }
 const pages=d.pdf.getPages();
 pages.forEach((p,i)=>{
  rule(p,58);
  p.drawText('INR 1 trial payment. No service activation or valid NOC.',{x:MARGIN,y:42,font:d.bold,size:8.5,color:color.orange});
  p.drawText('Booking '+order.id,{x:MARGIN,y:29,font:d.font,size:8,color:color.soft});
  rightText(p,`Page ${i+1} of ${pages.length}`,{x:WIDTH-MARGIN,y:42,size:8.5,font:d.font,ink:color.text});
 });
 return Buffer.from(await d.pdf.save());
}
