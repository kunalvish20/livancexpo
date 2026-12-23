/** Upgrade the original document preview in-place to native React after hydration.
 * The original HTML stays visible as a progressive-rendering fallback. */
import React from 'react';
import {createRoot} from 'react-dom/client';
import VirtualOfficeDocuments from './VirtualOfficeDocuments.jsx';
function mount(){
 const original=document.querySelector('[data-livance-document-preview]');
 if(!original||original.dataset.reactMounted)return;
 const host=document.createElement('div');
 host.className='livance-react-document-host';
 // Preserve scroll anchor; section rendered by React owns the same identifier.
 original.replaceWith(host);
 createRoot(host).render(<VirtualOfficeDocuments embedded/>);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
