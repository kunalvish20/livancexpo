// Turns the payment, KYC and agreement rows of one customer into a single timeline.
import {policyForService} from './service-onboarding-policy.js';
const CLOSED=['refunded','refund_pending','partially_refunded','refund_failed','cancelled_no_refund'];
export function clientStages(order,kyc,doc,{manual=false}={}){
 let policy={};try{policy=policyForService(order.kind)}catch{/* An older service without onboarding. */}
 const steps=[{key:'payment',label:'Payment',done:!!order.paid_at,at:order.paid_at}];
 if(policy.kyc)steps.push({key:'kyc',label:'KYC',done:kyc?.status==='verified',at:kyc?.verified_at,problem:kyc?.status==='rejected'});
 if(policy.kyc&&policy.manualApproval&&manual)steps.push({key:'approval',label:'Approval',done:!!kyc?.admin_approved_at,at:kyc?.admin_approved_at});
 if(policy.agreement)steps.push({key:'agreement',label:'Agreement',done:!!doc?.accepted_at,at:doc?.accepted_at,problem:doc?.status==='rejected'});
 if(policy.esign)steps.push({key:'esign',label:'eSign',done:!!doc?.esign_verified_at,at:doc?.esign_verified_at});
 steps.push(policy.agreement
  ?{key:'active',label:'Active',done:!!doc?.activated_at,at:doc?.activated_at}
  :{key:'account',label:'Account',done:!!order.guest_claimed_at,at:order.guest_claimed_at});
 const next=steps.find(s=>!s.done);
 const closed=CLOSED.includes(order.status);
 return {steps:steps.map(s=>({key:s.key,label:s.label,at:s.at||null,state:s.done?'done':s.problem?'problem':s===next&&!closed?'current':'waiting'})),
  stage:closed?'closed':next?.key||'complete'};
}
