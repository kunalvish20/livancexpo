// A Razorpay order can be created while the customer is still typing. It carries no
// personal data. The browser only holds this signed note and hands it back with the
// final details; price, availability and consent are still checked at that moment.
import {createHmac,timingSafeEqual} from 'node:crypto';
const LIFETIME_MS=20*60000;
const signKey=()=>createHmac('sha256',String(process.env.RAZORPAY_KEY_SECRET||'').trim()).update('livance-prepared-order-v1').digest();
const mac=body=>createHmac('sha256',signKey()).update(body).digest();
export function issuePreparedOrder({id,amount,attempt},now=Date.now()){
 const body=Buffer.from(JSON.stringify({id,amount,attempt,exp:now+LIFETIME_MS})).toString('base64url');
 return body+'.'+mac(body).toString('base64url');
}
export function readPreparedOrder(token,attempt,now=Date.now()){
 if(typeof token!=='string'||token.length>600)return null;
 const [body,signature,extra]=token.split('.');
 if(!body||!signature||extra!==undefined)return null;
 const given=Buffer.from(signature,'base64url'),expected=mac(body);
 if(given.length!==expected.length||!timingSafeEqual(given,expected))return null;
 try{
  const v=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));
  return v.attempt===attempt&&v.exp>now&&/^order_[A-Za-z0-9_-]+$/.test(v.id)&&Number.isSafeInteger(v.amount)?v:null;
 }catch{return null}
}
