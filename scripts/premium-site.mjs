import fs from 'node:fs';
// Final presentation pass for generated public pages. It changes design only: every word,
// link, form and tracking attribute from the approved content is kept.
const HERO_PHOTOS={
 '/virtual-office':['gh-reception','Reception at the Livance Delhi centre'],
 '/virtual-office/company-registration':['gh-boardroom','Boardroom at the Livance Delhi centre'],
 '/virtual-office/gst-registration':['cc-meeting-room-b','Meeting room at the Livance Gurgaon centre'],
 '/virtual-office/business-address':['gh-lounge','Lounge at the Livance Delhi centre'],
 '/virtual-office/gurgaon':['cc-cabin','Private cabin at the Livance Gurgaon centre'],
 '/virtual-office/delhi':['gh-reception','Reception at the Livance Delhi centre'],
 '/day-pass':['cc-open-desks','Open desks at the Livance Gurgaon centre'],
 '/contact':['gh-huddle-room','Huddle room at the Livance Delhi centre'],
 '/locations':['gh-lounge','Lounge at the Livance Delhi centre'],
 '/gallery':['cc-meeting-room-b','Meeting room by the windows at the Livance Gurgaon centre'],
 '/meeting-rooms':['gh-boardroom','Boardroom at the Livance Delhi centre'],
 '/about':['gh-pantry','Pantry at the Livance Delhi centre'],
};
// Everything these files did is now covered by livance-site.css.
const RETIRED=['reference-shell','workscape-tokens','workscape','reference-inner','demo-public-scoped','reference-home-controls','corporate-readability','livance-refined','dedicated-seats','virtual-office-gallery','day-pass-booking'];

function heroPhoto(html,page,preview,settings){
 const pick=HERO_PHOTOS[page.path];
 const start=html.indexOf('<div class="hero-grid">');
 if(!pick||start<0)return html;
 const end=html.indexOf('</section>',start);
 let hero=html.slice(start,end);
 const allowed=preview||(settings.approvedPhotos&&settings.approvedPhotoFiles.includes(pick[0]+'.webp'));
 if(hero.includes('<figure')||!allowed)return html;
 const at=hero.lastIndexOf('</div></div></div>');
 if(at<0)return html;
 hero=hero.slice(0,at+6)+`<figure class="site-photo"><img src="/site/${pick[0]}.webp" alt="${pick[1]}" width="800" height="560" fetchpriority="high" decoding="sync"></figure>`+hero.slice(at+6);
 return html.slice(0,start)+hero+html.slice(end);
}
// The closing call to action becomes the last section, so its photo runs into the footer.
const SCENE={'/contact':['gh-reception','Reception at the Livance Delhi centre'],'/meeting-rooms':['gh-boardroom','Boardroom at the Livance Delhi centre'],'/day-pass':['gh-workspace','Work area at the Livance Delhi centre'],'/dedicated-seats':['gh-workspace','Work area at the Livance Delhi centre'],'/workspaces':['gh-workspace','Work area at the Livance Delhi centre'],'/locations/nh-8':['cc-open-desks','Open desks at the Livance Gurgaon centre'],'/virtual-office/company-registration':['gh-reception','Reception at the Livance Delhi centre']};
function closingScene(html,page,preview,settings){
 const start=html.search(/<section class="content-section final-cta/);if(start<0)return html;
 const end=html.indexOf('</section>',start)+10,close=html.lastIndexOf('</main>');
 if(close<end)return html;
 const [name,alt]=SCENE[page.path]||['gh-lounge','Lounge at the Livance Delhi centre'];
 let scene=html.slice(start,end).replace('content-section final-cta','content-section final-cta closing-scene').replace(/(<\/a>)\s*((?:Delhi|Gurgaon)\s*<a href="tel:)/,'$1</p><p>$2');
 if(preview||(settings.approvedPhotos&&settings.approvedPhotoFiles.includes(name+'.webp')))scene=scene.replace('>',`><img src="/site/${name}.webp" alt="${alt}" width="960" height="720" loading="lazy" decoding="async">`);
 return html.slice(0,start)+html.slice(end,close)+scene+html.slice(close);
}
const ORIGINAL={"cc-cabin":720,"cc-meeting-room-a":433,"cc-meeting-room-b":540,"cc-open-desks":541,"gh-boardroom":720,"gh-cabin":720,"gh-huddle-room":720,"gh-lounge":960,"gh-pantry":960,"gh-reception":960,"gh-workspace":960};
// Phones download a small copy of each photo. The copies sit beside the original as name-320.webp and name-680.webp.
const SITE_PHOTOS=new URL('../client/public/site/',import.meta.url),copies=new Map();
function widthsOf(name){
 if(!copies.has(name))copies.set(name,[320,680].filter(w=>fs.existsSync(new URL(`${name}-${w}.webp`,SITE_PHOTOS))));
 return copies.get(name);
}
function responsivePhotos(html){
 let at='';
 return html.replace(/<(?:a|section|figure|div)\b[^>]*\bclass="([^"]*)"|<img\b[^>]*\bsrc="\/site\/((?:gh|cc)-[a-z-]+)\.webp"[^>]*>/g,(tag,classes,name)=>{
  if(classes!==undefined){if(/\b(slat|prod|closing-scene|site-hero|offer-card|city-tile|step-card|content-section|band|plans)\b/.test(classes))at=classes;return tag;}
  const widths=widthsOf(name),full=ORIGINAL[name];
  if(!widths.length||!full||tag.includes('srcset='))return tag;
  const lazy=tag.includes('loading="lazy"');
  // Cropped photos need more pixels than their box is wide, so their size is stated by hand.
  const sizes=/\bslat\b/.test(at)?'(max-width:700px) 92vw, 740px'
   :/\bprod\b/.test(at)?'(max-width:1000px) 180px, 60vw':/closing-scene/.test(at)?'(max-width:700px) 170vw, 100vw'
   :lazy?'auto, (max-width:700px) 92vw, 50vw':'(max-width:700px) 92vw, 50vw';
  let out=tag.replace('<img',`<img srcset="${widths.map(w=>`/site/${name}-${w}.webp ${w}w, `).join('')}/site/${name}.webp ${full}w" sizes="${sizes}"`);
  if(/\bslat\b/.test(at)&&!at.includes('is-open'))out=out.replace('<img','<img fetchpriority="low" decoding="async"');
  return out;
 });
}
export function premiumPage(html,page,preview,settings){
 html=heroPhoto(html,page,preview,settings);
 html=closingScene(html,page,preview,settings);
 html=html
  .replace('<div class="wrap" style="padding:18px"><a href="/dedicated-seats/checkout" style="display:inline-block;background:#2257dc;color:white;border-radius:9px;padding:15px 24px;font-weight:700">Book a dedicated desk</a></div>','')
  .replace(/(<section class="content-section)([^"]*"(?=[^>]*data-section="What customers tell us))/g,'$1 is-statement$2')
  .replace(/ <span aria-hidden="true">↗<\/span>/g,'')
  .replace(/<meta name="theme-color" content="[^"]*">/,'<meta name="theme-color" content="#0E1B36">');
 if(page.path==='/dedicated-seats')html=html.replace('</h1>','</h1><div class="hero-book"><a class="btn btn-primary" href="/dedicated-seats/checkout">Book a dedicated desk</a></div>').replace(/(<div class="hero-grid">[\s\S]*?)class="btn btn-primary" href="\/contact/,'$1class="btn btn-ghost" href="/contact');
 for(const name of RETIRED)html=html.replaceAll(`<link rel="stylesheet" href="/site/${name}.css">`,'');
 html=html.replaceAll('<script src="/site/livance-journey.js" defer></script>','').replace('<link rel="preload" as="image" href="/images/gh-reception.jpg" fetchpriority="high">','');
 html=responsivePhotos(html)
  .replace(/<tbody>[\s\S]*?<\/tbody>/g,body=>body.replace(/(<tr[^>]*>\s*)<td([^>]*)>([\s\S]*?)<\/td>/g,'$1<th scope="row"$2>$3</th>'));
 // Ask for the first photo before anything else, so it is on screen sooner.
 const lead=html.match(/<img [^>]*fetchpriority="high"[^>]*>/)?.[0],get=name=>lead?.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
 const early=get('srcset')?`<link rel="preload" as="image" href="${get('src')}" imagesrcset="${get('srcset')}" imagesizes="${get('sizes')}" fetchpriority="high">`:'';
 return html
  .replace('<meta property="og:type"',`<meta property="og:image" content="${settings.domain}/images/gh-reception.jpg"><meta property="og:image:width" content="960"><meta property="og:image:height" content="720"><meta name="twitter:card" content="summary_large_image"><meta property="og:type"`)
  .replace('</title>','</title>'+early+'<link rel="preload" href="/site/fonts/mona-sans-latin-wdth-normal.woff2" as="font" type="font/woff2" crossorigin>')
  .replace('</head>','<link rel="stylesheet" href="/site/livance-site.css"><script src="/site/livance-motion.js" defer></script>'+(html.includes('data-enquiry')?'<script src="/site/enquiry-draft.js" defer></script>':'')+'</head>');
}
