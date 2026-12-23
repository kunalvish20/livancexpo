/** Persisted, server-authoritative checkout discount codes. Discounts adjust taxable service lines BEFORE GST. */
import {Router} from 'express';
import {checkoutDatabase,checkoutUser} from './checkout.js';
const router=Router();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const route=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const codeRE=/^[A-Z0-9_-]{4,30}$/;
const cleanCode=x=>String(x||'').trim().toUpperCase();
async function admin(req){const user=await checkoutUser(req),db=checkoutDatabase();const {data,error}=await db.from('profiles').select('role').eq('id',user.id).maybeSingle();if(error||data?.role!=='admin')throw fail(403,'Admin access required.');return db}
async function find(db,code){const {data,error}=await db.from('livance_discount_codes').select('*').eq('code',code).maybeSingle();if(error)throw fail(503,'Discount code database is unavailable. Apply SQL 017.');return data;}
function updatePrice(cost,coupon){
 const original=cost.quote;if(original.override)throw fail(400,'Discount codes are disabled while a fixed test checkout amount is configured.');
 if(!coupon.active)throw fail(400,'This discount code is inactive.');
 if(coupon.scope!=='all'&&coupon.scope!==cost.selection.kind)throw fail(400,'This code does not apply to this service.');
 const now=Date.now();if(coupon.starts_at&&Date.parse(coupon.starts_at)>now)throw fail(400,'This code is not active yet.');if(coupon.ends_at&&Date.parse(coupon.ends_at)<=now)throw fail(400,'This discount has expired.');
 if(original.taxable_paise<Number(coupon.minimum_paise||0))throw fail(400,'The minimum order amount for this code has not been reached.');
 const rate=coupon.discount_type==='percent'?Number(coupon.value):null;
 if(coupon.discount_type==='percent'&&!(rate>=1&&rate<=90)||coupon.discount_type==='fixed'&&!(Number(coupon.value)>0))throw fail(503,'Discount rule is invalid.');
 const reduction=Math.min(Math.max(0,original.taxable_paise-100),coupon.discount_type==='percent'?Math.floor(original.taxable_paise*rate/100):Math.round(Number(coupon.value)*100));
 if(reduction<=0)throw fail(400,'Discount cannot be applied to this order.');
 let left=reduction,remaining=original.taxable_paise;
 const lines=original.lines.map((row,i)=>{
  const originalLine=row.taxable_paise;
  const applied=i===original.lines.length-1?left:Math.min(left,Math.floor(reduction*originalLine/original.taxable_paise));
  left-=applied;remaining-=originalLine;
  const taxable_paise=originalLine-applied,interstate=!!row.igst_paise;
  const cgst_paise=interstate?0:Math.round(taxable_paise*.09),sgst_paise=interstate?0:cgst_paise,igst_paise=interstate?Math.round(taxable_paise*.18):0;
  return {...row,taxable_paise,discount_paise:applied,cgst_paise,sgst_paise,igst_paise};
 });
 const sum=k=>lines.reduce((acc,row)=>acc+Number(row[k]||0),0);
 return {...cost,quote:{...original,lines,taxable_paise:sum('taxable_paise'),cgst_paise:sum('cgst_paise'),sgst_paise:sum('sgst_paise'),igst_paise:sum('igst_paise'),amount_paise:['taxable_paise','cgst_paise','sgst_paise','igst_paise'].reduce((acc,k)=>acc+sum(k),0),discount_paise:reduction,discount_code:coupon.code,original_taxable_paise:original.taxable_paise}};
}
export async function applyGuestCoupon(db,cost,codeInput){const code=cleanCode(codeInput);if(!code)return cost;if(!codeRE.test(code))throw fail(400,'Invalid discount code.');const coupon=await find(db,code);if(!coupon)throw fail(400,'Discount code not found.');return updatePrice(cost,coupon)}
router.get('/admin',route(async(req,res)=>{const db=await admin(req),{data,error}=await db.from('livance_discount_codes').select('*').order('created_at',{ascending:false}).limit(200);if(error)throw fail(503,'Unable to load discounts; apply SQL 017.');const {data:paid,error:paymentError}=await db.from('livance_checkout_orders').select('coupon_code').eq('status','paid').not('coupon_code','is',null).limit(5000);if(paymentError)throw fail(503,'Unable to count discount redemptions.');const counts={};for(const p of paid||[])counts[p.coupon_code]=(counts[p.coupon_code]||0)+1;res.json((data||[]).map(x=>({...x,used:counts[x.code]||0})));}));
router.post('/admin',route(async(req,res)=>{const db=await admin(req),b=req.body||{},code=cleanCode(b.code),type=b.discount_type,scope=b.scope,value=Number(b.value),minimum=Number(b.minimum_rupees||0);if(!codeRE.test(code)||!['percent','fixed'].includes(type)||!['all','virtual_office','day_pass','meeting_room'].includes(scope)||!Number.isFinite(value)||value<=0||(type==='percent'&&value>90)||!Number.isFinite(minimum)||minimum<0)throw fail(400,'Enter a valid code, discount type, value, scope and minimum.');const row={code,description:String(b.description||'').trim().slice(0,160),discount_type:type,scope,value,minimum_paise:Math.round(minimum*100),active:true,featured:b.featured===true};const {data,error}=await db.from('livance_discount_codes').insert(row).select('*').single();if(error){if(error.code==='23505')throw fail(409,'This code already exists.');throw fail(503,'Unable to create discount code.');}res.status(201).json(data);}));
router.patch('/admin/:id',route(async(req,res)=>{const db=await admin(req);if(!/^[0-9a-f-]{36}$/i.test(req.params.id)||typeof req.body?.active!=='boolean')throw fail(400,'Invalid update.');const {data,error}=await db.from('livance_discount_codes').update({active:req.body.active}).eq('id',req.params.id).select('*').maybeSingle();if(error||!data)throw fail(404,'Discount code unavailable.');res.json(data);}));
router.use((err,req,res,next)=>{console.error('[discounts]',err.status||500,err.message);res.status(err.status||500).json({error:err.status?err.message:'Discounts are temporarily unavailable.'});});
export default router;
