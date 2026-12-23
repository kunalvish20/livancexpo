// Shared server/build validation. Do not publish a placeholder legal document
// just because the settings flag has been set to true.
import {existsSync,readFileSync} from 'node:fs';
const DOCUMENTS=[['privacy-policy','privacyApproved'],['terms','termsApproved'],['refund-policy','refundApproved']];
export function legalDocumentReady(key,settings,legalDirectory){
 const entry=DOCUMENTS.find(([name])=>name===key);
 if(!entry||settings[entry[1]]!==true)return false;
 const path=new URL(key+'.html',legalDirectory);
 if(!existsSync(path))return false;
 const html=readFileSync(path,'utf8');
 return html.trim().length>250&&!/\[\s*CONFIRM\s+NEEDED\b/i.test(html);
}
export function legalContentReady(settings,legalDirectory){
 return DOCUMENTS.every(([name])=>legalDocumentReady(name,settings,legalDirectory));
}
