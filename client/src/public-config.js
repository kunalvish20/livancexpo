export const url=import.meta.env.VITE_SUPABASE_URL||'https://placeholder.supabase.co';
export const anon=import.meta.env.VITE_SUPABASE_ANON_KEY||'placeholder';
export const validUrl=(()=>{try{return ['http:','https:'].includes(new URL(url).protocol)}catch{return false}})();
export const configured=!!(
  validUrl&&!anon.startsWith('sb_secret_')&&import.meta.env.VITE_SUPABASE_URL&&
  import.meta.env.VITE_SUPABASE_ANON_KEY&&
  !/YOUR_PROJECT_REF|placeholder/i.test(url)&&
  !/YOUR_SUPABASE_PUBLISHABLE_KEY|placeholder/i.test(anon)
);
