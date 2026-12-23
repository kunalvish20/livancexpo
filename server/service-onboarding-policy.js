/** Livance guest onboarding rules. Payment is always verified first.
 * Meeting rooms and day passes need only the form and payment, then the customer signs in.
 * Desk and virtual office customers complete KYC and sign their contract before activation.
 * sql/LIVANCE_COMPLETE.sql enforces the same rule inside livance_claim_guest_checkout.
 */
export const SERVICE_POLICIES=Object.freeze({
 virtual_office:Object.freeze({kyc:true,agreement:true,esign:true,manualApproval:true}),
 meeting_room:Object.freeze({kyc:false,agreement:false,esign:false,manualApproval:false}),
 day_pass:Object.freeze({kyc:false,agreement:false,esign:false,manualApproval:false}),
 dedicated_desk:Object.freeze({kyc:true,agreement:true,esign:true,manualApproval:true})
});
export function policyForService(kind){
 const policy=SERVICE_POLICIES[kind];
 if(!Object.hasOwn(SERVICE_POLICIES,kind))throw Object.assign(new Error('Unsupported service for paid onboarding.'),{status:400});
 return policy;
}
export function nextOnboardingAction({kind,kyc,agreement,activation}){
 const policy=policyForService(kind);
 if(policy.kyc&&kyc!=='verified')return 'kyc';
 if(policy.agreement){if(activation==='activated')return 'account';return 'agreement';}
 return 'account';
}
