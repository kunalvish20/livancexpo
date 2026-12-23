// Payment is real. Every write for this local journey is isolated from fulfilment.
import {trial} from './env.js';
const tables=new Set(['checkout_orders','guest_documents','vo_agreements','digio_kyc','kyc_records','kyc_access_log']);
export function checkoutScope(client){
 if(!trial)return client;
 return {
  from(name){
   const key=name.replace(/^livance_/,'');
   if(tables.has(key))return client.from('lv_trial_'+key);
   if(['profiles','livance_public_state','livance_discounts'].includes(name))return client.from(name);
   throw Error('Unsupported table in local trial');
  },
  storage:client.storage,
  rpc(){throw Error('Live booking procedures are disabled in local trials')},
  async recover(id,claimHash){
   // The existing receipt or same-tab guest token is mandatory. Never edit the source.
   const {data:o,error}=await client.from('livance_checkout_orders').select('*').eq('id',id)
    .eq('mode','live').eq('status','paid').eq('amount_paise',100).is('user_id',null)
    .is('booking_request_id',null).or('guest_claim_hash.eq.'+claimHash+',guest_recovery_hash.eq.'+claimHash).maybeSingle();
   if(error||!o?.paid_at||!o.razorpay_payment_id)return null;
   const keys=['id','attempt_id','guest_name','guest_email','guest_phone','guest_terms_accepted_at','guest_claim_hash','guest_recovery_hash','member_email','kind','selection','billing','mode','amount_paise','currency','status','paid_at','razorpay_order_id','razorpay_payment_id','room_id','booking_date','start_hour','end_hour'];
   const record=Object.fromEntries(keys.map(key=>[key,o[key]]));
   record.quote={...o.quote,trial:true,previousReceipt:true};
   const result=await client.from('lv_trial_checkout_orders').upsert(record,{onConflict:'id',ignoreDuplicates:true});
   if(result.error)throw Object.assign(Error('Unable to resume your test. Your original payment remains saved.'),{status:503});
   return (await client.from('lv_trial_checkout_orders').select('*').eq('id',id).maybeSingle()).data;
  }
 };
}
