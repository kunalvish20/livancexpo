// Verified identity details, kept encrypted. The database holds the ciphertext and a
// masked hint; the key stays on the server. Full Aadhaar numbers are never stored.
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const TABLE='livance_kyc_records',LOG='livance_kyc_access_log';
const clean=(v,max=200)=>typeof v==='string'||typeof v==='number'?String(v).replace(/[\u0000-\u001f]+/g,' ').trim().slice(0,max):'';
function dataKey(){
 const raw=String(process.env.KYC_DATA_KEY||'').trim();
 if(!raw)return null;
 const key=Buffer.from(raw,'base64');
 return key.length===32?key:null;
}
export const kycStorageReady=()=>!!dataKey();
export function seal(value,context){
 const key=dataKey();if(!key)throw fail(503,'Set KYC_DATA_KEY on the server.');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(Buffer.from(context));
 const body=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),body.toString('base64url')].join('.');
}
export function unseal(text,context){
 const key=dataKey();if(!key)throw fail(503,'Set KYC_DATA_KEY on the server.');
 const [version,iv,tag,body]=String(text).split('.');
 try{
  if(version!=='v1')throw Error();
  const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'),{authTagLength:16});
  decipher.setAAD(Buffer.from(context));decipher.setAuthTag(Buffer.from(tag,'base64url'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body,'base64url')),decipher.final()]).toString('utf8'));
 }catch{throw fail(500,'This record cannot be opened with the current KYC_DATA_KEY.');}
}
const address=(text,parts)=>{
 const p=parts&&typeof parts==='object'?parts:{};
 return {full:clean(text,500),locality:clean(p.locality_or_post_office),district:clean(p.district_or_city),state:clean(p.state),pincode:clean(p.pincode,12)};
};
// Digio returns actions[].details.aadhaar and actions[].details.pan.
export function readKycDetails(response){
 const root=response?.response||response?.data||response||{};
 const actions=Array.isArray(root.actions)?root.actions:[];
 let aadhaar,pan,completed='';
 for(const action of actions){
  const d=action?.details;if(!d||typeof d!=='object')continue;
  if(d.aadhaar){aadhaar=d.aadhaar;completed=clean(action.completed_at,40)||completed;}
  if(d.pan){pan=d.pan;completed=completed||clean(action.completed_at,40);}
 }
 if(!aadhaar&&!pan)return null;
 const last4=/(\d{4})\s*$/.exec(clean(aadhaar?.id_number,30))?.[1]||'';
 const panNumber=clean(pan?.id_number,20).toUpperCase().replace(/\s/g,'');
 return {
  name:clean(aadhaar?.name||pan?.name,120),
  dob:clean(aadhaar?.dob||pan?.dob,30),
  gender:clean(aadhaar?.gender||pan?.gender,20),
  father_name:clean(aadhaar?.father_name,120),
  aadhaar:aadhaar?{last4,current_address:address(aadhaar.current_address,aadhaar.current_address_details),permanent_address:address(aadhaar.permanent_address,aadhaar.permanent_address_details)}:null,
  pan:pan?{number:panNumber,name:clean(pan.name,120),dob:clean(pan.dob,30)}:null,
  completed_at:completed,
  transaction_id:clean(root.transaction_id,80)
 };
}
const missingTable=e=>['42P01','PGRST205'].includes(e?.code);
export async function saveKycRecord(db,row,response){
 const details=readKycDetails(response);
 if(!details)return 'no_details';
 if(!kycStorageReady())return 'key_missing';
 const {error}=await db.from(TABLE).upsert({
  attempt_id:row.attempt_id,kyc_id:row.id,environment:row.environment,
  details_encrypted:seal(details,row.attempt_id),
  aadhaar_last4:details.aadhaar?.last4||null,pan_last4:details.pan?.number.slice(-4)||null,
  updated_at:new Date().toISOString()
 },{onConflict:'attempt_id'});
 if(error){console.error('[KYC record]',error.code||'DB_ERROR');return missingTable(error)?'table_missing':'failed';}
 return 'saved';
}
export async function kycHints(db,attempts){
 if(!kycStorageReady())return {state:'key_missing',rows:[]};
 if(!attempts.length)return {state:'ready',rows:[]};
 const {data,error}=await db.from(TABLE).select('attempt_id,aadhaar_last4,pan_last4,updated_at').in('attempt_id',attempts);
 if(error){console.error('[KYC record list]',error.code||'DB_ERROR');return {state:missingTable(error)?'table_missing':'unavailable',rows:[]};}
 return {state:'ready',rows:data||[]};
}
// Opening a record is always logged first. No log entry, no data.
export async function openKycRecord(db,attempt,admin){
 const {data,error}=await db.from(TABLE).select('details_encrypted,updated_at').eq('attempt_id',attempt).maybeSingle();
 if(error)throw fail(503,missingTable(error)?'Run sql/LIVANCE_COMPLETE.sql in Supabase first.':'KYC details are unavailable.');
 if(!data)throw fail(404,'No saved details for this customer yet.');
 const logged=await db.from(LOG).insert({attempt_id:attempt,admin_id:admin.id,admin_email:admin.email});
 if(logged.error)throw fail(503,'The access log is unavailable, so the details were not opened.');
 return {...unseal(data.details_encrypted,attempt),saved_at:data.updated_at};
}
