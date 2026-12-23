/* Livance interface motion: the slat wall, the rate-card photo, the header edge and
   desktop wheel smoothing. Everything works without this file. */
(() => {
  const root = document.documentElement;
  root.classList.add('lx');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const header = document.querySelector('.lv-site-header');
  if (header) {
    const edge = document.createElement('i');
    edge.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:8px';
    edge.setAttribute('aria-hidden', 'true');
    document.body.prepend(edge);
    new IntersectionObserver(([e]) => header.classList.toggle('is-stuck', !e.isIntersecting)).observe(edge);
  }

  // The open slat always matches the selected booking tab, unless the visitor is pointing at another.
  const slats = [...document.querySelectorAll('.slat')];
  if (slats.length) {
    const tabs = [...document.querySelectorAll('.finder-tabs [role=tab]')];
    const open = i => slats.forEach((s, n) => s.classList.toggle('is-open', n === i));
    const chosen = () => Math.max(0, tabs.findIndex(t => t.getAttribute('aria-selected') === 'true'));
    const touch = matchMedia('(hover: none)');
    slats.forEach((slat, i) => {
      slat.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') open(i); });
      slat.addEventListener('focus', () => { if (slat.matches(':focus-visible')) open(i); });
      // On touch the first tap opens a slat, the second follows its link.
      slat.addEventListener('click', e => {
        if (touch.matches && !slat.classList.contains('is-open')) { e.preventDefault(); tabs[i]?.click(); open(i); }
      });
    });
    const wall = slats[0].parentElement;
    wall.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') open(chosen()); });
    wall.addEventListener('focusout', e => { if (!wall.contains(e.relatedTarget)) open(chosen()); });
    const watch = new MutationObserver(() => open(chosen()));
    tabs.forEach(t => watch.observe(t, { attributes: true, attributeFilter: ['aria-selected'] }));
  }

  // Rate card: the large photo belongs to the row being read.
  const rates = document.querySelector('.rates');
  if (rates) {
    const rows = [...rates.querySelectorAll('.prod')];
    const show = row => row && rows.forEach(r => r.classList.toggle('is-shown', r === row));
    rows.forEach(r => { r.addEventListener('pointerenter', () => show(r)); r.addEventListener('focus', () => show(r)); });
    document.querySelector('[data-filter]')?.addEventListener('click', () => {
      if (rows.find(r => r.classList.contains('is-shown'))?.hidden) show(rows.find(r => !r.hidden));
    });
  }

  // Centre walkthrough: scrolling opens one slat after another. Phones, short windows and
  // reduced-motion visitors keep the plain swipeable row.
  const walk = document.querySelector('[data-walk]');
  if (walk) {
    const wall = walk.querySelector('.walk-wall'), stops = [...wall.children];
    const roomy = matchMedia('(min-width: 1001px) and (min-height: 620px)');
    let queued = false;
    const travel = () => walk.offsetHeight - innerHeight;
    const draw = () => {
      queued = false;
      if (!walk.classList.contains('is-live')) return;
      const done = Math.min(1, Math.max(0, -walk.getBoundingClientRect().top / travel()));
      const at = done * (stops.length - 1);
      stops.forEach((stop, i) => {
        const near = Math.max(0, 1 - Math.abs(at - i)), eased = near * near * (3 - 2 * near);
        stop.style.flexGrow = (1 + 6 * eased).toFixed(3);
        stop.classList.toggle('is-open', Math.round(at) === i);
      });
    };
    const ask = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
    const mode = () => {
      const live = roomy.matches && !calm.matches;
      walk.classList.toggle('is-live', live);
      wall.tabIndex = live ? -1 : 0;
      if (!live) stops.forEach(s => { s.style.flexGrow = ''; });
      ask();
    };
    stops.forEach((stop, i) => stop.addEventListener('click', () => {
      if (!walk.classList.contains('is-live')) return;
      const top = walk.getBoundingClientRect().top + scrollY + travel() * i / (stops.length - 1);
      scrollTo({ top, behavior: 'smooth' });
    }));
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', ask);
    roomy.addEventListener('change', mode); calm.addEventListener('change', mode);
    mode();
  }

  // Smooth wheel scrolling for mouse users only. Touch and trackpad-first phones stay native.
  if (!calm.matches && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const start = async () => {
      try {
        const { default: Lenis } = await import('/site/motion-vendor/lenis.mjs');
        const lenis = new Lenis({ lerp: .14, autoRaf: true, allowNestedScroll: true, anchors: { offset: -96 } });
        calm.addEventListener('change', () => lenis.destroy(), { once: true });
      } catch { /* native scrolling remains */ }
    };
    'requestIdleCallback' in window ? requestIdleCallback(start, { timeout: 1500 }) : setTimeout(start, 400);
  }
})();
