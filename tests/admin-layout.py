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
   if path.endswith('/enquiries'):return r.fulfill(json=[dict(id=str(i),name='Aditi Kapoor',email='aditi.kapoor@example.org',phone='9999999999',solution='Meeting room',stage='won',created_at='2026-12-21',centre='gurugram',deal_value_paise=100) for i in range(7)])
   if path.endswith('/payments'):return r.fulfill(json=[dict(id=str(i),member_email='aditi.kapoor@example.org',guest_name='Aditi',paid_at='2026-12-21',mode='live',localTrial=True,selection={'params':{'plan':'gst','months':12},'centre':'gurugram'},status='paid',kind='virtual_office',amount_paise=100,razorpay_payment_id='pay_UK8XM556326546') for i in range(6)])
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

 for name,slug in [('Leads (CRM)','leads'),('Orders & invoices','orders'),('Revenue & accounts','accounts'),('Virtual offices','office')]:
  p.set_viewport_size({'width':1440,'height':880})
  p.locator('aside').get_by_text(name,exact=True).first.click()
  p.wait_for_timeout(220)
  print(slug,p.evaluate('''()=>[document.documentElement.className,...['.crm-body','.workspace','.crm-table-card input','.crm-lead-name','.sidebar','header'].map(s=>{let e=document.querySelector(s);if(!e)return '';let b=e.getBoundingClientRect();return [s,b.x,b.y,b.width,b.height,e.scrollWidth].map(x=>typeof x==='number'?Math.round(x):x)})]'''))
  assert p.evaluate("document.querySelector('.workspace').clientWidth > 1100")
  if slug=='leads':
   assert p.evaluate("document.querySelector('tbody input[type=checkbox]').getBoundingClientRect().right < document.querySelector('.crm-lead-name').getBoundingClientRect().left")
  if slug=='orders':p.get_by_text('Account not linked',exact=False).first.wait_for()
  p.set_viewport_size({'width':390,'height':840})
  p.wait_for_timeout(150)
  print('mobile',p.evaluate("document.documentElement.scrollWidth"))
  assert p.evaluate("document.querySelector('.workspace').scrollWidth <= document.querySelector('.workspace').clientWidth + 1"),slug
 p.goto(base+'/404.html')
 p.locator('main.lv-missing a[href="/dashboard"]').wait_for()
 assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
 assert not errors, errors
