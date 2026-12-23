import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.join(root,'client/public/site/motion-vendor');
fs.mkdirSync(out,{recursive:true});
for(const [from,to] of [['gsap/dist/gsap.min.js','gsap.min.js'],['gsap/dist/ScrollTrigger.min.js','ScrollTrigger.min.js'],['lenis/dist/lenis.mjs','lenis.mjs']]){
 const source=path.join(root,'node_modules',from);if(fs.existsSync(source))fs.copyFileSync(source,path.join(out,to));else console.warn('Motion vendor not installed:',from,'— native fallback remains available.');
}
