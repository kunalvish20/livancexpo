import {defineConfig,loadEnv} from 'vite';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {resolveSupabaseEnv,isPrivateKey} from './server/env-values.js';
import {buildSite,devPage,missingPage} from './scripts/build-site.mjs';
const discoveryFiles={
  '/llms.txt':{file:'llms.txt',type:'text/markdown; charset=utf-8'},
  '/.well-known/ard.json':{file:'.well-known/ard.json',type:'application/json; charset=utf-8'},
};
function middleware(server){server.middlewares.use((req,res,next)=>{if(!['GET','HEAD'].includes(req.method))return next();const pathname=new URL(req.url,'http://localhost').pathname;const discovery=discoveryFiles[pathname];if(discovery){const body=readFileSync(resolve(import.meta.dirname,'public',discovery.file));res.statusCode=200;res.setHeader('Content-Type',discovery.type);res.setHeader('Content-Length',body.length);return res.end(req.method==='HEAD'?undefined:body);}const result=devPage(req.url);if(!result){
 if(!req.headers.accept?.includes('text/html')||/^\/(api|@vite|@fs|src|node_modules|reference|site|client|assets)(\/|$)/.test(pathname)||['/portal.html','/index.html'].includes(pathname))return next();
 res.statusCode=404;res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(req.method==='HEAD'?undefined:missingPage());
}if(result.redirect){res.statusCode=301;res.setHeader('Location',result.redirect);return res.end();}if(result.portal){req.url='/portal.html';return next();}res.setHeader('Content-Type','text/html; charset=utf-8');res.end(result.html);});}
function sitePages(){return {name:'livance-seo-pages',configureServer:middleware,configurePreviewServer:middleware,closeBundle(){buildSite(resolve(import.meta.dirname,'dist'));}}}
export default defineConfig(({mode})=>{const env={...loadEnv(mode,import.meta.dirname,''),...process.env};const {url,anon,service}=resolveSupabaseEnv(env);return ({
  define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(url),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify(isPrivateKey(anon)||anon===service?'':anon)},
  publicDir:'client/public',plugins:[sitePages()],
  server:{port:5173,proxy:{'/api':{target:`http://localhost:${Number(process.env.PORT||loadEnv(mode,process.cwd(),'PORT').PORT)||3001}`,changeOrigin:true}}},
  build:{outDir:'dist',rollupOptions:{output:{entryFileNames:'assets/[name].js'},input:{portal:resolve(import.meta.dirname,'portal.html'),documentPreview:resolve(import.meta.dirname,'client/src/document-mount.jsx')}}}
});});
