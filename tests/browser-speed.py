"""Run after a build with SUPABASE_URL=https://lvtest.supabase.co SUPABASE_ANON_KEY=sb_publishable_testonly. No external requests."""
import os
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
from statistics import median
import json, time, shutil
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox'])
 p=b.new_page()
 p.set_default_timeout(5000)
 base='http://localhost:4173'
 errors=[]
 p.on('pageerror',lambda err:errors.append(str(err)))
 calls=[]
 def serve(r):
  u=urlparse(r.request.url)
  if u.netloc!='localhost:4173':return r.abort()
  path=u.path
  if path.startswith('/api/'):
   calls.append(path)
   return r.fulfill(json={'id':'test','role':'admin','email':'test@example.org'} if path.endswith('/session') else [])
  file=Path('dist')/({'/':'index.html','/admin':'portal.html','/virtual-office':'site-pages/virtual-office.html'}.get(path,path[1:]))
  if not file.is_file():return r.fulfill(status=404,body='')
  r.fulfill(path=file)
 p.route('**/*',serve)
 p.goto(base)
 link=p.locator('a[href="/virtual-office"]:visible').first
 link.focus()
 assert p.locator('head [data-path="/virtual-office"]').count()
 link.click()
 p.wait_for_url(base+'/virtual-office')
 assert p.locator('a[href="/virtual-office/checkout"]').count()
 print('Information page OK',p.evaluate('performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd'))
 p.evaluate("""()=>localStorage.setItem('sb-lvtest-auth-token',JSON.stringify({access_token:'test',refresh_token:'dummy',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'test',email:'test@example.org'}}))""")
 p.goto(base+'/admin')
 p.wait_for_function("document.body.innerText.includes('My day')")
 assert calls.count('/api/v2/session')==1,calls
 print('Admin OK',calls)
 p.goto(base)
 p.set_content('<input id="agree" type="checkbox" checked><button id="pay-btn">Pay</button><div id="pay-err"></div>')
 p.evaluate("""()=>{window.count=0;window.times=[];window.LIVANCE_CHECKOUT={};
 window.LIVANCE_BRIDGE={enabled:true,guestOrder:async()=>({id:String(++count),status:'created',amount_paise:50000})};
 window.LIVANCE_RAZORPAY={ready:()=>true,preload:async()=>{},open:o=>{times.push(performance.now()-start);window.dismiss=o.modal.ondismiss}}}""")
 p.add_script_tag(path='dist/site/guest-payment.js')
 for i in range(10):
  p.evaluate("""async i=>{
   const s={kind:'day_pass',params:{qty:i+1}},c={email:'a@example.org',name:'Test',phone:'9999999999'};
   await LIVANCE_CHECKOUT.prepareGuest(s,{name:'Test',gstin:null,state:null},c);
   document.querySelector('button').onclick=()=>{window.start=performance.now();for(let n=0;n<2;n++)LIVANCE_CHECKOUT.startGuest(s,{name:'Test',state:null,gstin:null},c,50000,()=>{})};
  }""",i)
  p.click('button')
  p.evaluate('dismiss()')
 times=p.evaluate('times')
 assert len(times)==p.evaluate('count')==10
 print('Mock open median ms',median(times),'max',max(times))
 assert not errors,errors
 b.close()
