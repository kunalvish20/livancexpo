// Short-lived, per-instance catalogue singleflight. Never cache failures.
// TTL is intentionally small: cross-instance invalidation still needs a revision hook.
const TTL_MS=5000;
let cached=null;
let pending=null;
let generation=0;
export async function readCatalogue(db,{fresh=false}={}){
 const now=Date.now();
 if(!fresh&&cached&&now<cached.until)return cached.payload;
 if(!fresh&&pending?.generation===generation)return pending.promise;
 const requestGeneration=generation;
 const query=(async()=>{
  const {data,error}=await db.from('livance_public_state').select('payload').eq('id',1).maybeSingle();
  if(error||!data?.payload)throw Error('Live service catalogue is unavailable.');
  if(generation===requestGeneration)cached={payload:data.payload,until:Date.now()+TTL_MS};
  return data.payload;
 })();
 pending={promise:query,generation:requestGeneration};
 try{return await query;}finally{if(pending?.promise===query)pending=null;}
}
// Reuse only the same sanitized public snapshot served to the booking page.
export function catalogueGeneration(){return generation;}
export function primeCatalogue(payload,revision){
 if(payload&&generation===revision&&!pending)cached={payload,until:Date.now()+TTL_MS};
}
export function invalidateCatalogue(){generation++;cached=null;pending=null;}
