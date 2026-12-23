export function normalizeProvider(response){
 const obj=response?.response||response?.data||response||{};
 // DigiStudio returns the request's authoritative status directly; some SDKs also
 // wrap it in request_details. Completion is NOT the same as approval.
 const status=String(obj?.request_details?.status||obj?.kyc_request?.status||obj?.status||obj?.request_status||obj?.kyc_status||'').toLowerCase();
 const verdict=String(obj?.verification_status||obj?.verification_result||obj?.result?.verification_status||obj?.result?.status||obj?.decision||'').toLowerCase();
 if(['rejected','failed','error','declined','expired'].includes(status)||['rejected','failed','invalid','declined'].includes(verdict))return 'rejected';
 // Explicit, server-authenticated Digio request approval is authoritative.
 if(['approved','verified'].includes(status))return 'verified';
 if(['verified','approved','success','successful'].includes(verdict)&&['completed','complete','success','verified','approved'].includes(status))return 'verified';
 if(['approval_pending','review','under_review','completed','complete','success','successful'].includes(status))return 'review';
 return 'pending';
}

