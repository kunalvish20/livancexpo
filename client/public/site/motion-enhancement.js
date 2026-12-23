/* Optional pinned, locally hosted GSAP + ScrollTrigger + Lenis; native fallback stays in charge on failure. */
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const fine=matchMedia('(pointer:fine) and (hover:hover)');
let lenis=null,ticker=null,loaded=false,starting=false;
function loadScript(name){return new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/site/motion-vendor/'+name;script.async=true;script.onload=resolve;script.onerror=reject;document.head.append(script);});}
function stopScroll(){if(ticker)window.gsap?.ticker.remove(ticker);ticker=null;lenis?.destroy();lenis=null;}
function syncScroll(){
 if(!loaded||reduced.matches||!fine.matches||document.hidden){stopScroll();return;}
 if(lenis)return;
 try{lenis=new window.LivanceLenis({duration:.95, smoothWheel:true,syncTouch:false,autoRaf:false,anchors:false,prevent:node=>node instanceof Element&&!!node.closest('form,select,textarea,[data-lenis-prevent],[role="dialog"],.panel,.mnav,.booking-finder')});
 lenis.on('scroll',()=>window.ScrollTrigger.update());ticker=time=>lenis?.raf(time*1000);window.gsap.ticker.add(ticker);}catch{stopScroll();}
}
async function enable(){
 if(reduced.matches||starting||loaded)return;starting=true;
 try{await loadScript('gsap.min.js');await loadScript('ScrollTrigger.min.js');const {default:Lenis}=await import('./motion-vendor/lenis.mjs');if(!window.gsap||!window.ScrollTrigger||typeof Lenis!=='function')throw Error('Motion dependencies unavailable');window.gsap.registerPlugin(window.ScrollTrigger);window.LivanceLenis=Lenis;window.LivanceMotionOptions={engine:'gsap'};loaded=true;window.LivanceEditorialMotion?.enableVendor();syncScroll();}
 catch{stopScroll();}finally{starting=false;}
}
function preference(){if(reduced.matches)stopScroll();else{if(!loaded)enable();syncScroll();}}
reduced.addEventListener?.('change',preference);fine.addEventListener?.('change',syncScroll);document.addEventListener('visibilitychange',syncScroll);window.addEventListener('pagehide',stopScroll);window.addEventListener('pageshow',syncScroll);window.addEventListener('beforeprint',stopScroll);window.addEventListener('afterprint',syncScroll);
// Delay the enhancement until after initial rendering; no blocking scripts or third-party requests.
function boot(){if('requestIdleCallback'in window)requestIdleCallback(enable,{timeout:1600});else setTimeout(enable,500);}
if(document.readyState==='complete')boot();else window.addEventListener('load',boot,{once:true});
