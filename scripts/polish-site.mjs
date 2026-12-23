import fs from 'node:fs';
// Presentation-only changes to generated pages. Approved page data stays in content/pages.json.
const galleryPhotos = [
  { file: 'gh-workspace', centre: 'delhi', title: 'Open workspace', alt: 'Open workspace at Livance Delhi centre' },
  { file: 'gh-reception', centre: 'delhi', title: 'Reception', alt: 'Reception at Livance Delhi centre' },
  { file: 'gh-lounge', centre: 'delhi', title: 'Lounge', alt: 'Lounge seating at Livance Delhi centre' },
  { file: 'gh-cabin', centre: 'delhi', title: 'Private cabin', alt: 'Private cabin at Livance Delhi centre' },
  { file: 'gh-huddle-room', centre: 'delhi', title: 'Huddle room', alt: 'Huddle room at Livance Delhi centre' },
  { file: 'gh-boardroom', centre: 'delhi', title: 'Boardroom', alt: 'Boardroom at Livance Delhi centre' },
  { file: 'gh-pantry', centre: 'delhi', title: 'Pantry', alt: 'Pantry at Livance Delhi centre' },
  { file: 'cc-open-desks', centre: 'gurgaon', title: 'Open desks', alt: 'Open desks at Livance Gurgaon centre' },
  { file: 'cc-cabin', centre: 'gurgaon', title: 'Private cabin', alt: 'Private cabin at Livance Gurgaon centre' },
  { file: 'cc-meeting-room-a', centre: 'gurgaon', title: 'Meeting room', alt: 'Meeting room at Livance Gurgaon centre' },
  { file: 'cc-meeting-room-b', centre: 'gurgaon', title: 'Meeting room by the windows', alt: 'Meeting room by the windows at Livance Gurgaon centre' },
];

function visibleGalleryPhotos(centre, preview, settings) {
  if (!preview && !settings.approvedPhotos) return [];
  return galleryPhotos.filter(photo => photo.centre === centre && (preview || settings.approvedPhotoFiles.includes(`${photo.file}.webp`)));
}

function galleryCard(photo) {
  return `<figure class="gallery-card"><img src="/site/${photo.file}.webp" alt="${photo.alt}" width="800" height="560" loading="lazy" decoding="async"><figcaption>${photo.title}</figcaption></figure>`;
}

function polishGallery(html, preview, settings) {
  return html.replace(/<section class="content-section [^"]*" data-section="(Delhi centre, near Ghitorni metro|Gurgaon centre, on NH-8)">[\s\S]*?<\/section>/g, section => {
    const centre = section.includes('data-section="Delhi') ? 'delhi' : 'gurgaon';
    const cards = visibleGalleryPhotos(centre, preview, settings);
    if (!cards.length) return section;
    section = section.replace(/<div class="photo-grid">[\s\S]*?<\/div>/, '').replace(/<p class="gallery-pending">[\s\S]*?<\/p>/, '');
    return section.replace('data-section=', `id="${centre}-centre" data-section=`).replace(/<\/div><\/div><\/section>$/, `<div class="gallery-grid">${cards.map(galleryCard).join('')}</div></div></div></section>`);
  });
}

function polishExplorePhotos(html, centre, preview, settings) {
  const cards = visibleGalleryPhotos(centre, preview, settings).slice(0, 3);
  if (!cards.length) return html;
  const city = centre === 'delhi' ? 'Delhi' : 'Gurgaon';
  const section = `<section id="explore-photos" class="content-section explore-photos" aria-labelledby="explore-photos-title"><div class="wrap"><div class="explore-photos-head"><div><p class="eyebrow">A CLOSER LOOK</p><h2 id="explore-photos-title">Explore more</h2><p>See inside our ${city} centre.</p></div><a class="btn btn-ghost" href="/gallery#${centre}-centre">See more photos <span aria-hidden="true">↗</span></a></div><div class="explore-gallery-grid">${cards.map(galleryCard).join('')}</div></div></section>`;
  return html.replace(/<section class="content-section"><div class="wrap"><h2>Explore more<\/h2>[\s\S]*?<\/div><\/section>/, section);
}

export const bookingFinder = `<form class="booking-finder" data-booking-finder aria-label="Find a workspace" action="/book" method="get">
  <div class="booking-tabs" role="tablist" aria-label="Workspace type">
    <button type="button" role="tab" aria-selected="true" data-kind="meeting">Meeting room</button>
    <button type="button" role="tab" aria-selected="false" data-kind="day">Day pass</button>
    <button type="button" role="tab" aria-selected="false" data-kind="virtual">Virtual office</button>
    <button type="button" role="tab" aria-selected="false" data-kind="desk">Dedicated desk</button>
  </div>
  <div class="booking-fields">
    <label>Centre<select name="centre" required><option value="">Select a centre</option><option value="delhi">Delhi — Ghitorni</option><option value="gurgaon">Gurgaon — NH-8</option></select></label>
    <div class="booking-date"><label for="booking-date-input">Preferred date</label><input id="booking-date-input" type="date" name="date" required></div>
    <button class="btn btn-primary" type="submit">Book a meeting room</button>
  </div>
  <p class="booking-note" role="status" aria-live="polite"></p>
</form>`;

function polishCentres(section) {
  let index = 0;
  section = section.replace(/<p><strong>([^<]+)<\/strong>\s*([\s\S]*?)\s*Call\s*(<a\b[^>]*>[\s\S]*?<\/a>)\s*(<a class="link"[^>]*>[\s\S]*?<\/a>)<\/p>/g, (_, title, details, phone, link) => {
    const match = details.trim().match(/^([\d,]+ sq ft\.)\s*([\s\S]*)$/);
    if (!match) return _;
    index++;
    const city = title.split(',')[0];
    return `<article class="centre-card"><div class="centre-card-top"><span class="centre-index">0${index} / ${city}</span><span class="centre-size">${match[1]}</span></div><h3>${title}</h3><p class="centre-address">${match[2].trim()}</p><div class="centre-card-footer">${link}<span class="centre-phone">Call ${phone}</span></div></article>`;
  });
  section = section.replace(/<p>(Open Monday to Saturday:[\s\S]*?)\s*(<a class="link"[^>]*>See all locations<\/a>)<\/p>/, '<div class="centre-hours"><span>$1</span>$2</div>');
  return section;
}

function polishProcess(section) {
  let index = 0;
  section = section.replace(/<p><strong>(Virtual office|Workspace):<\/strong>\s*([\s\S]*?)<\/p>/g, (_, title, detail) => {
    index++;
    const sentence = detail.trim().replace(/^./, character => character.toUpperCase());
    return `<article class="process-card"><span class="process-index" aria-hidden="true">0${index}</span><h3>${title}</h3><p>${sentence}</p></article>`;
  });
  return section.replace(/<p>(Our team usually replies[\s\S]*?)<\/p>/, '<p class="process-note">$1</p>');
}

export function polishPage(html, page, preview = false, settings = {}) {
  html = html.replace('</head>', '<link rel="stylesheet" href="/site/reference-shell.css"><link rel="stylesheet" href="/site/select.css"><script type="module" src="/site/uniform-select-auto.js"></script></head>');
  if (page.path === '/gallery') html = polishGallery(html, preview, settings);
  if (page.path === '/locations/nh-8' || page.path === '/locations/ghitorni') html = polishExplorePhotos(html, page.centre, preview, settings);
  // All home sections are rendered directly from the supplied Demo 1 HTML.
  // The demo homepage provides its own animations; do not run two motion engines there.
  html=editorialPage(html,page);
  if(page.path!=='/')html=html.replace('</head>','<link rel="stylesheet" href="/site/reference-inner.css"></head>');
  if(page.path==='/')html=html.replace('<script src="/site/workscape-motion.js" defer></script>','').replace('</head>','<link rel="preload" as="image" href="/images/gh-reception.jpg" fetchpriority="high"><link rel="stylesheet" href="/site/demo-public-scoped.css"><link rel="stylesheet" href="/site/reference-home-controls.css"><script src="/site/reference-home-ui.js" defer></script></head>');
  html=html.replace('<script src="/site/workscape-motion.js" defer></script>','');
  return html.replace('<html lang="en"', '<html lang="en" data-theme="light"').replace('</head>','<meta name="color-scheme" content="only light"><link rel="stylesheet" href="/site/corporate-readability.css"><link rel="stylesheet" href="/site/livance-refined.css"><link rel="stylesheet" href="/site/unified-chrome.css"><script src="/site/livance-journey.js" defer></script></head>');
}

function editorialPage(html,page){
 html=html.replace('<body>','<body class="editorial-site" data-layout="'+(page.path==='/'?'home':page.path.startsWith('/locations')?'location':page.path.startsWith('/virtual-office')?'virtual-office':page.path==='/gallery'?'gallery':page.path==='/contact'?'contact':'workspace')+'">');
 html=html.replace(/<section class="([^"]*content-section[^"]*)"([^>]*)>[\s\S]*?<\/section>/g,(section,cls,attrs)=>{
  let variant=section.includes('data-enquiry')?'form':section.includes('class="gallery-grid"')||section.includes('class="explore-gallery-grid"')?'gallery':section.includes('<table')?'comparison':section.includes('<details')?'faq':section.includes('class="photo-grid"')?'photo':section.includes('<ul')||section.includes('<ol')?'directory':'editorial';
  if(section.includes('final-cta'))variant='closing';
  return section.replace('class="'+cls+'"','class="'+cls+' layout-'+variant+'"');
 });
 return html.replace(/<link rel="stylesheet" href="\/site\/(?:original|site|homepage)\.css">/g,'').replace('</head>','<link rel="stylesheet" href="/site/workscape-tokens.css"><link rel="stylesheet" href="/site/workscape.css"><script src="/site/workscape-motion.js" defer></script></head>');
}
