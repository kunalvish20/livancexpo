/* Livance | progressive editorial motion, no external requests or scroll hijacking. */
(() => {
  'use strict';
  const KEY = 'LivanceEditorialMotion';
  if (window[KEY]) { window[KEY].refresh(); return; }
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const selectors = [
    'main h1','main h2','main h3','main .eyebrow','main .section-copy > p',
    'main .choice-content > p','main .wc-hero-note > p','main .wc-hero-title > p',
    'main .plan-name','main .plan-location','main .plan-price','main .plan-period',
    'main .plan-features > p','main .workspace-name','main .workspace-description',
    'main .workspace-index','main .centre-address','main .centre-hours',
    'main .process-index','main .process-card > p','main .wc-card-photo',
    'main .gallery-card','main .photo-grid > img','main .demo-gallery-tall',
    'main .demo-gallery-stack > img','main .india-intro > p','main .india-metrics',
    'main .site-hero .copy > p','main .hero-grid > figure',
    'main .section-copy > ul > li','main .journey-summary','main .journey-intro','main .journey-step','main .journey-demo','main .journey-switch','main .faq details','main a.btn','main .section-copy > a.link','main .enquiry-form','main .gallery-grid > figure','.site-footer .fgrid > .col'
  ].join(',');
  const photos = '.wc-card-photo,.gallery-card,.photo-grid > img,.demo-gallery-tall,.demo-gallery-stack > img,.hero-grid > figure';
  const textTypes = 'h1,h2,h3,p,.plan-name,.workspace-name,.workspace-description';
  // Never animate functional controls, live map controls, rotating slides or payment flows.
  const protectedArea = 'form:not(.enquiry-form),.booking-finder,.india-visual,.india-city-list,.india-actions,.demo-gallery-feature,[role="dialog"],[aria-live],[data-no-motion],[hidden],[inert],[aria-hidden="true"],.payment-portal';
  const interactive = 'a,button,input,select,textarea,summary,[tabindex],[contenteditable],[role="button"],[role="link"]';
  const seen = new WeakSet();
  const pending = new Set();
  const active = new Map();
  const triggers = new Map();
  let observer = null, frame = 0, resizeFrame = 0, width = innerWidth, height = innerHeight, destroyed = false;
  const pendingClass = "lv-motion-pending";
  const triggerRatio = () => mobile() ? .70 : .64;
  let queue = new Set();
  const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const mobile = () => innerWidth <= 760;
  const viewportHeight = () => document.documentElement.clientHeight || innerHeight;
  const intersects = r => r.bottom > 0 && r.top < viewportHeight();
  function eligible(el) {
    const group = el.matches('.enquiry-form,.faq details,.journey-step,.journey-demo,.journey-switch,.site-footer .fgrid > .col');
    const cta = el.matches('a.btn,a.link');
    return el instanceof HTMLElement && !el.closest(protectedArea) &&
      (group || cta || (!el.matches(interactive) && !el.querySelector(`${protectedArea},${interactive}`))) &&
      !el.matches('.photo-plan,.choice-card,.centre-card,.process-card') &&
      !el.parentElement?.closest(photos) && (group || !el.querySelector('h1,h2,h3')) && (!el.closest('.enquiry-form') || el.matches('.enquiry-form'));
  }
  function motionSafe(el) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.display === 'inline' || style.visibility !== 'visible' || +style.opacity < .99) return false;
    if (style.transform !== 'none' || (style.translate && style.translate !== 'none')) return false;
    return !el.getAnimations?.().some(a => a.playState === 'running' || a.pending);
  }
  // Only split plain text, preserve the exact original node and all whitespace.
  // Verify the measured layout after wrapping; if it changes, use whole-element motion.
  function splitLines(el) {
    if (!el.matches(textTypes) || el.childNodes.length !== 1 || el.firstChild.nodeType !== Node.TEXT_NODE) return null;
    const original = el.firstChild, value = original.data;
    const style = getComputedStyle(el);
    if (!['normal','nowrap'].includes(style.whiteSpace) || style.writingMode !== 'horizontal-tb' || style.direction !== 'ltr' || /\n\s*\n/.test(value)) return null;
    const words = [...value.matchAll(/\S+/gu)];
    if (words.length < 3 || words.length > 100 || !document.fonts || document.fonts.status !== 'loaded') return null;
    const range = document.createRange(), groups = [];
    for (const word of words) {
      range.setStart(original, word.index); range.setEnd(original, word.index + word[0].length);
      const rs = range.getClientRects();
      if (rs.length !== 1) return null;
      const rect = rs[0], last = groups.at(-1);
      if (!last || Math.abs(rect.top - last.top) > 2) groups.push({start:word.index,end:word.index+word[0].length,top:rect.top});
      else last.end = word.index + word[0].length;
    }
    if (groups.length < 2 || groups.length > 7) return null;
    for (const group of groups) {
      range.setStart(original, group.start); range.setEnd(original, group.end);
      group.rect = range.getBoundingClientRect();
    }
    const before = el.getBoundingClientRect(), fragment = document.createDocumentFragment();
    const lines = [], masks = [];
    for (let i=0;i<groups.length;i++) {
      const mask = document.createElement('span'), line = document.createElement('span');
      mask.className = 'lv-motion-line-mask'; line.className = 'lv-motion-line';
      const start = i === 0 ? 0 : groups[i].start;
      const end = i+1 < groups.length ? groups[i+1].start : value.length;
      line.textContent = value.slice(start,end);
      mask.append(line); fragment.append(mask); masks.push(mask); lines.push(line);
    }
    function restore() {
      // Do not overwrite a framework update that replaced these wrappers.
      if (masks.every(mask => mask.parentNode === el) && el.childNodes.length === masks.length) el.replaceChildren(original);
    }
    try {
      el.replaceChildren(fragment);
      const after = el.getBoundingClientRect();
      let valid = Math.abs(after.height-before.height)<1.5 && Math.abs(after.width-before.width)<1.5 && Math.abs(after.top-before.top)<1.5;
      for (let i=0;valid && i<lines.length;i++) {
        const node = lines[i].firstChild, v = node.data, start = v.search(/\S/u), end = v.trimEnd().length;
        range.setStart(node,start); range.setEnd(node,end);
        const r = range.getBoundingClientRect(), old = groups[i].rect;
        valid = range.getClientRects().length === 1 && ['top','left','right','bottom'].every(k=>Math.abs(r[k]-old[k])<2);
      }
      if (!valid) { restore(); return null; }
      return {lines,restore};
    } catch { restore(); return null; }
  }
  function tween(el, from, duration, delay, complete, line = false) {
    let animation, context, timer, done = false;
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer);
      try { if (context) context.revert(); else animation?.cancel(); } catch {}
      complete();
    };
    // WAAPI isolates styles from existing CSS and never clears unrelated inline styles.
    // Optional GSAP is used only on disposable text spans, if already loaded locally.
    try {
      if (window.gsap?.context && window.gsap?.fromTo && window.LivanceMotionOptions?.engine === 'gsap') {
        context = window.gsap.context(() => {
          animation = window.gsap.fromTo(el,{y:from.y,opacity:from.opacity,scale:from.scale||1},{y:0,opacity:1,scale:1,duration:duration/1000,delay:delay/1000,ease:'power3.out',overwrite:false,onComplete:finish});
        },el);
      } else if (typeof el.animate === 'function') {
        animation = el.animate([{translate:`0 ${from.y}px`,scale:from.scale||1,opacity:from.opacity},{translate:'0 0px',scale:1,opacity:1}],{duration,delay,easing:ease,fill:'both'});
        animation.onfinish = finish; animation.oncancel = finish;
      } else { finish(); return finish; }
      timer = setTimeout(finish,duration+delay+180);
    } catch { finish(); }
    return finish;
  }
  function settle(el) { active.get(el)?.(); }
  function reveal(el,index) {
    pending.delete(el); unwatch(el); el.classList.remove(pendingClass);
    if (seen.has(el)) return;
    seen.add(el);
    if (media.matches || document.hidden || !el.isConnected || !eligible(el) || el.contains(document.activeElement) || !motionSafe(el)) return;
    const rect = el.getBoundingClientRect(), alreadyVisible = intersects(rect);
    if (rect.width < 1 || rect.height < 1 || rect.bottom <= 0) return;
    // Above-the-fold content stays visible; near-edge entrances use restrained progressive motion.
    const hero = !!el.closest('.home-hero,.site-hero');
    const gentle = hero;
    const delay = gentle ? 0 : Math.min(index*(mobile()?42:66),mobile()?150:260);
    let rows = null;
    if (!gentle && active.size < (mobile()?4:8)) { try { rows = splitLines(el); } catch {} }
    let remaining = rows?.lines.length || 1, stopped = false;
    const stops = [];
    function cleanup() {
      if(stopped) return;
      stopped = true; active.delete(el);
      for(const stop of stops) stop();
      rows?.restore();
    }
    active.set(el,cleanup);
    const complete = () => { if (!stopped && --remaining === 0) cleanup(); };
    if (rows) {
      rows.lines.forEach((line,i)=>stops.push(tween(line,{y:Math.min(mobile()?18:32,line.getBoundingClientRect().height*.65),opacity:.08},mobile()?650:820,delay+i*(mobile()?55:75),complete,true)));
    } else {
      const photo = el.matches(photos); const control = el.matches('a,button,.enquiry-form,.faq details,.journey-step,.journey-switch');
      // No scaling of cards/maps, no layout changes, no blur or costly filters.
      stops.push(tween(el,{y:gentle?(hero?5:4):(photo?(mobile()?12:22):(mobile()?12:20)),scale:(!gentle && photo) ? .985 : 1,opacity:gentle ? 1 : (control ? .22 : photo ? .12 : .10)},gentle?560:(photo?850:710),delay,complete));
    }
  }
  function flush() {
    frame = 0;
    const list = [...queue].filter(el=>pending.has(el)&&el.isConnected).map(el=>({el,rect:el.getBoundingClientRect()}));
    queue.clear(); list.sort((a,b)=>a.rect.top-b.rect.top||a.rect.left-b.rect.left);
    let i=0;
    for (const {el} of list) {
      // Bound concurrent work on fast scroll; excess elements stay fully visible.
      if(active.size >= (mobile()?7:12)) { pending.delete(el); seen.add(el); unwatch(el); el.classList.remove(pendingClass); continue; }
      reveal(el,i++);
    }
  }
  function enqueue(el) { if(pending.has(el)){queue.add(el);if(!frame)frame=requestAnimationFrame(flush);} }
  function unwatch(el) { observer?.unobserve(el); const t=triggers.get(el); if(t){triggers.delete(el);t.kill();} }
  function watch(el) {
    if(window.LivanceMotionOptions?.engine==='gsap' && window.ScrollTrigger){
      try { const t=window.ScrollTrigger.create({trigger:el,start:()=>`top ${triggerRatio()*100}%`,end:'bottom top',onEnter:()=>enqueue(el),onEnterBack:()=>enqueue(el),onRefresh:self=>{if(self.isActive)enqueue(el);}});triggers.set(el,t);if(el.getBoundingClientRect().top<=viewportHeight()*triggerRatio())enqueue(el);return; } catch {}
    }
    observer?.observe(el);
  }
  function enableVendor(){if(destroyed)return;for(const el of pending)unwatch(el);for(const el of pending)watch(el);}
  function createObserver() {
    observer?.disconnect();
    observer = new IntersectionObserver(entries=>{
      for (const entry of entries) if (entry.isIntersecting && pending.has(entry.target)) queue.add(entry.target);
      if(queue.size&&!frame) frame=requestAnimationFrame(flush);
    },{threshold:0,rootMargin:`0px 0px -${Math.round(viewportHeight()*(1-triggerRatio()))}px 0px`});
  }
  function refresh() {
    if (destroyed || media.matches || !('IntersectionObserver' in window)) return;
    if (!observer) createObserver();
    for (const el of pending) if (!el.isConnected || el.closest('[hidden]')) { unwatch(el); pending.delete(el); queue.delete(el); el.classList.remove(pendingClass); }
    const candidates = [...document.querySelectorAll(selectors)].filter(eligible);
    const selected = new Set(candidates);
    for (const el of candidates) {
      if (seen.has(el) || pending.has(el)) continue;
      // Avoid nested animations. The closest eligible outer element owns the reveal.
      let parent=el.parentElement, nested=false;
      while(parent) { if(selected.has(parent)) { nested=true;break; } parent=parent.parentElement; }
      if(nested) continue;
      // Never hide already-visible content during initial load or a component update.
      if (el.getBoundingClientRect().top < viewportHeight()) { seen.add(el); continue; }
      pending.add(el); el.classList.add(pendingClass); watch(el);
    }
  }
  function stopActive() { for (const stop of [...active.values()]) stop(); }
  function suspend() {
    stopActive(); for(const t of triggers.values())t.kill();triggers.clear();observer?.disconnect(); observer=null; for(const el of pending)el.classList.remove(pendingClass); pending.clear(); queue.clear();
    if(frame) cancelAnimationFrame(frame); frame=0;
  }
  function onFocus(e) {
    for(const el of [...active.keys()]) if(el.contains(e.target)) settle(el);
    for(const el of pending) if(el.contains(e.target)) { seen.add(el); pending.delete(el); queue.delete(el); unwatch(el); el.classList.remove(pendingClass); }
  }
  function onResize() {
    if(resizeFrame) cancelAnimationFrame(resizeFrame);
    resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;if(Math.abs(innerWidth-width)>=2){width=innerWidth;stopActive();} if(Math.abs(innerHeight-height)>=12){height=innerHeight;if(observer){createObserver();for(const el of pending)if(!triggers.has(el))observer.observe(el);}} });
  }
  function onPreference() { if(media.matches) suspend(); else refresh(); }
  function onVisibility() { if(document.hidden) suspend(); else refresh(); }
  function onPageShow(e) { if(e.persisted) { stopActive(); refresh(); } }
  const events = [[document,'focusin',onFocus],[window,'resize',onResize],[window,'orientationchange',stopActive],[document,'visibilitychange',onVisibility],[window,'beforeprint',suspend],[window,'afterprint',refresh],[window,'pagehide',suspend],[window,'pageshow',onPageShow],[document,'astro:before-swap',suspend],[document,'astro:page-load',refresh]];
  for(const [target,name,handler] of events) target.addEventListener(name,handler,{passive:true});
  if(media.addEventListener) media.addEventListener('change',onPreference); else media.addListener?.(onPreference);
  window[KEY] = {refresh,enableVendor,destroy(){destroyed=true;suspend();if(resizeFrame)cancelAnimationFrame(resizeFrame);for(const [target,name,handler] of events)target.removeEventListener(name,handler);if(media.removeEventListener)media.removeEventListener('change',onPreference);else media.removeListener?.(onPreference);document.removeEventListener('DOMContentLoaded',refresh);delete window[KEY];}};
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',refresh,{once:true}); else refresh();
})();
