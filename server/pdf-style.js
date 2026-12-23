// Shared look for the PDFs customers receive: one brand header, palette and text wrapping.
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';

export const WIDTH=595,HEIGHT=842,MARGIN=48,INNER=WIDTH-MARGIN*2;
export const color={ink:rgb(.055,.106,.212),text:rgb(.27,.33,.43),soft:rgb(.44,.5,.6),line:rgb(.86,.89,.93),mist:rgb(.95,.965,.985),orange:rgb(.77,.27,.04),tint:rgb(1,.955,.925),green:rgb(.07,.45,.27),greenTint:rgb(.91,.97,.935),white:rgb(1,1,1)};
export const PLANS={gst:'GST Registration',company:'Company Registration',address:'Business Address'};
export const CENTRES={gurugram:'Cyber City, Gurugram',ghitorni:'Ghitorni, New Delhi'};

export async function newPdf(title){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 pdf.setTitle(title);pdf.setAuthor('Livance');
 return {pdf,font,bold,glyphs:new Set(font.getCharacterSet())};
}
export const plain=value=>String(value??'').replaceAll('₹','INR ').replace(/\s+/g,' ').trim();
// The built-in PDF fonts are Latin only. Accents they lack are dropped, other scripts become "?".
export const latin=(doc,value)=>[...plain(value)].map(c=>doc.glyphs.has(c.codePointAt(0))?c:[...c.normalize('NFKD').replace(/[\u0300-\u036f]/g,'')].map(x=>doc.glyphs.has(x.codePointAt(0))?x:'?').join('')).join('');

// Text is drawn without kerning, so measure it letter by letter or edges drift.
export const measure=(font,text,size)=>[...text].reduce((sum,c)=>sum+font.widthOfTextAtSize(c,size),0);

/** Splits "text **bold** text" into lines of positioned runs that fit the width. */
export function wrap(doc,text,size,width,strong=false){
 const lines=[];let line=[],x=0;
 const push=()=>{lines.push(line);line=[];x=0};
 text.split('**').forEach((part,i)=>{
  const f=strong||i%2?doc.bold:doc.font;
  for(const token of part.split(/( )/)){
   if(!token||token===' '&&!x)continue;
   const w=measure(f,token,size);
   if(x&&x+w>width){push();if(token===' ')continue}
   if(w<=width){line.push({text:token,x,f});x+=w;continue}
   for(const c of token){const cw=f.widthOfTextAtSize(c,size);if(x+cw>width)push();line.push({text:c,x,f});x+=cw}
  }
 });
 if(line.length)push();
 return lines;
}
export function drawLines(page,lines,{x,y,size,leading=size*1.5,ink=color.text}){
 for(const line of lines){for(const run of line)if(run.text!==' ')page.drawText(run.text,{x:x+run.x,y,size,font:run.f,color:ink});y-=leading}
 return y;
}
export const rightText=(page,text,{x,y,size,font,ink=color.ink})=>page.drawText(text,{x:x-measure(font,text,size),y,size,font,color:ink});
export const rule=(page,y,x=MARGIN,width=INNER,ink=color.line)=>page.drawLine({start:{x,y},end:{x:x+width,y},thickness:.8,color:ink});

export function brand(doc,page){
 page.drawRectangle({x:0,y:HEIGHT-6,width:WIDTH,height:6,color:color.ink});
 page.drawText('Livance',{x:MARGIN,y:778,size:23,font:doc.bold,color:color.ink});
 page.drawText('.',{x:MARGIN+measure(doc.bold,'Livance',23),y:778,size:23,font:doc.bold,color:color.orange});
}
