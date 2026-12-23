// Development-only startup coordination. Do not report a Vite proxy outage
// just because Vite became ready before the concurrently launched API server.
const port=Number(process.env.PORT)||3001;
if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT must be a valid TCP port');
const url=`http://127.0.0.1:${port}/api/health`;
const timeout=Number(process.env.LIVANCE_DEV_API_WAIT_MS)||18000;
const started=Date.now();
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let ready=false;
while(Date.now()-started<timeout){
 try{
  const res=await fetch(url,{signal:AbortSignal.timeout(900)});
  if(res.ok){const state=await res.json();if(state?.ok===true){ready=true;break;}}
 }catch{/* API may still be starting or restarting */}
 await pause(300);
}
if(!ready){console.error(`[development] API health check did not respond on port ${port}. Check server/index.js startup errors before launching Vite.`);process.exitCode=1;}
else console.log(`[development] API on port ${port} is reachable; starting Vite.`);
