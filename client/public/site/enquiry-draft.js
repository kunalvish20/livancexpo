/* Keeps a half-filled enquiry if the visitor reloads or changes page in the same tab.
   Stored in sessionStorage only, removed as soon as the enquiry is confirmed as saved. */
(() => {
  const key = 'livance-enquiry-draft';
  const names = ['name', 'phone', 'email', 'need', 'centre', 'seats', 'timeline', 'budget'];
  const read = () => { try { return JSON.parse(sessionStorage.getItem(key)) || {}; } catch { return {}; } };
  for (const form of document.querySelectorAll('[data-enquiry]')) {
    const draft = read();
    for (const name of names) {
      const field = form.elements[name];
      if (!field || field.value || typeof draft[name] !== 'string') continue;
      field.value = draft[name];
      if (field.tagName === 'SELECT') field.dispatchEvent(new Event('change')); // refreshes the styled select only
    }
    const save = () => {
      const next = {};
      for (const name of names) if (form.elements[name]?.value) next[name] = form.elements[name].value;
      try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* storage blocked: the form still works */ }
    };
    form.addEventListener('input', save);
    form.addEventListener('change', save);
    // site.js resets the form only after the server returns the saved enquiry ID.
    form.addEventListener('reset', () => { try { sessionStorage.removeItem(key); } catch { /* nothing stored */ } });
  }
})();
