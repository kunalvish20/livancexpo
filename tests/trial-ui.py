"""Local build, no real provider traffic. Use the browser-speed.py fixture environment."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
import os
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox'])
 p=b.new_page()
 p.set_default_timeout(4500)
 errors=[]
 p.on('pageerror',lambda err: (print(err),errors.append(str(err))))
 p.on('dialog',lambda d:d.accept())
 base='http://localhost:4173'
 held=[]
 calls=[]
 fixture={'kyc':'not_started','doc':None}
 def serve(r):
  u=urlparse(r.request.url)
  if u.hostname=='ext.digio.in' and u.path=='/sdk/v11/digio.js':
   return r.fulfill(content_type='text/javascript',body="""window.sdkLoads=(window.sdkLoads||0)+1;window.Digio=class {constructor(o){window.options=o} init(){this.ready=true} submit(...a){if(!this.ready) throw Error('SDK not initialized');window.sdkArgs=a}}""")
  if u.hostname=='checkout.razorpay.com':
   return r.fulfill(content_type='text/javascript',body="window.Razorpay=class {constructor(o){window.fixture=o}on(){} open(){window.mockOpened=(window.mockOpened||0)+1}}")
  if u.hostname=='lvtest.supabase.co' and u.path=='/auth/v1/token':
   return r.fulfill(json={'access_token':'fixture-test-session','refresh_token':'mock-refresh','expires_in':3600,'token_type':'bearer','user':{'id':'10000000-0000-4000-8000-000000000001','email':'fixture@example.org','app_metadata':{},'user_metadata':{}}})
  if u.netloc!='localhost:4173':return r.abort()
  path=u.path
  if path.startswith('/api/'):
   calls.append(path)
   if path.endswith('/checkout/config'):return r.fulfill(json={'enabled':True,'trial':True,'mode':'live','override_amount_paise':100})
   if path.endswith('/test-check/start'):return r.fulfill(json={'environment':'sandbox','token':'sandbox-only','request_id':'KID12345678','identifier':'fixture@example.org'})
   if path.endswith('/test-check/status'):return r.fulfill(json={'status':'verified'})
   if path.endswith('/session'):return r.fulfill(json={'id':'10000000-0000-4000-8000-000000000001','name':'Test Buyer','role':'member','email':'fixture@example.org'})
   if path.endswith('/guest/claim'):
    assert r.request.headers.get('authorization')=='Bearer fixture-test-session'
    assert fixture['kyc']=='verified' and fixture['doc']['signed']
    return r.fulfill(json={'ok':True})
   if path.endswith('/my/booking-requests'):return r.fulfill(json=[{'id':'10000000-0000-4000-8000-000000000002','user_id':'10000000-0000-4000-8000-000000000001','kind':'dedicated_desk','centre':'gurugram','parameters':{'months':12},'status':'confirmed','requested_total_paise':31800,'created_at':'2026-12-19T00:00:00Z'}])
   if path.endswith('/my/invoices'):return r.fulfill(json=[])
   if path.rstrip('/').endswith('/checkout'):return r.fulfill(json=[{'id':'fixture','selection':{'kind':'dedicated_desk','centre':'gurugram'},'amount_paise':31800,'status':'paid','guest':True,'active':False,'trial':True,'trialSigned':True,'booking_request_id':None,'kind':'dedicated_desk'}])
   if path.endswith('/guest/config'):return r.fulfill(json={'enabled':True,'demo':False,'trial':True,'mode':'live','fixed':True})
   if path.endswith('/verify'):return r.fulfill(status=400,json={'error':'Invalid Razorpay payment signature.'})
   if path.endswith('/guest/fixture/status'):
    return r.fulfill(json={'id':'fixture','status':'authorized' if fixture.pop('delay',False) else 'paid'})
   if path.endswith('/receipt'):return r.fulfill(json={'status':'sent'})
   if path.endswith('/onboarding-status'):return r.fulfill(json={'trial':True,'digioEnvironment':'sandbox','kyc':fixture['kyc'],'payment':'verified','service':fixture.get('service','virtual_office'),'amount':100,'attempt':'fixture','policy':{'agreement':fixture.get('service') in ('virtual_office','dedicated_desk')}})
   if path.endswith('/digio/start') and fixture.pop('rejectOnce',False):
    return r.fulfill(status=502,json={'error':'Unable to start identity verification.','diagnostic_id':'DIGIO-START-400'})
   if path.endswith('/digio/start'):fixture['kyc']='pending';return r.fulfill(json={'status':'pending','request_id':'KID12345678','identifier':'fixture@example.org','access_token':{'id':'testtoken'},'environment':'sandbox'})
   if path.endswith('/digio/status'):fixture['kyc']='verified';return r.fulfill(json={'status':'verified'})
   if path.endswith('/agreements/status'):return r.fulfill(json={'configured':True,'agreement':fixture['doc']})
   if path.endswith('/prepare'):fixture['doc']={'template_version':'v1','review_hash':'hash'};return r.fulfill(json=fixture['doc'])
   if path.endswith('/preview'):return r.fulfill(content_type='application/pdf',body='%PDF-test')
   if path.endswith('/accept'):fixture['doc']['accepted_at']='now';return r.fulfill(json={})
   if path.endswith('/request-sign'):fixture['doc']['sign_requested']=True;return r.fulfill(json={'request_id':'DID12345678','identifier':'fixture@example.org','environment':'sandbox'})
   if path.endswith('/verify-sign'):fixture['doc']['signed']=True;return r.fulfill(json={'status':'trial_signed'})
   if path.endswith('availability'):held.append(r);return
   if path.endswith('public-state'):
    return r.fulfill(json={'version':1,'data':{'centres':[{'key':'gurugram','name':'Gurugram','active':True,'totalSeats':20}],'rooms':[{'id':'ggn-a','centre':'gurugram','name':'Room A','active':True,'seats':4}]}})
   if path.endswith('/orders'):
    return r.fulfill(json={'id':'fixture','amount_paise':100,'status':'created','razorpay_order_id':'order_fixture'})
   return r.fulfill(json={'enabled':True})
  file=Path('dist')/('portal.html' if path in ['/test-check','/user-login','/dashboard','/book','/virtual-office/checkout','/onboarding','/dedicated-seats/checkout'] else path[1:])
  if not file.is_file():return r.fulfill(status=404,body='')
  r.fulfill(path=file)
 p.route('**/*',serve)
 for service in ['meeting-rooms','day-pass','virtual-office','dedicated-seats','privacy-policy','terms','refund-policy']:
  p.goto(base+'/site-pages/'+service+'.html')
  assert p.locator('h1').first.is_visible()
  assert not p.locator('script[src*="motion"]').count()
 for day in [None,False,True]:
  if day:p.set_viewport_size({'width':390,'height':844})
  calls.clear()
  p.goto(base+('/test-check' if day is None else '/book?centre=gurugram')+('&type=day_pass' if day else ''),wait_until='domcontentloaded')
  f=p.frame_locator('iframe').first
  btn='#dp-go' if day else '#mr-go'
  f.locator(btn).wait_for()
  assert f.locator(btn).is_disabled()
  assert not f.locator('.day:enabled' if day else '.slot:enabled').count()
  held.pop().fulfill(json=[])
  f.locator('.day:enabled' if day else '.slot:enabled').first.click()
  f.locator(btn).click()
  for k,v in [('contact','Test Buyer'),('email','fixture@example.org'),('name','Test Buyer'),('phone','9999999999')]:
   f.locator('#b-'+k).fill(v)
  f.locator('#agree').check()
  if day is None:
   f.get_by_text('Demo payment · Continue to KYC').click()
   p.locator('.digio-check input').check()
   p.get_by_text('Start Digio verification').click()
   p.wait_for_function("window.sdkArgs?.[0]==='KID12345678'")
   p.evaluate('options.callback({})')
   p.get_by_text('Sandbox identity verified').wait_for()
   assert not any('/guest/' in x or '/agreements/' in x or '/checkout/' in x for x in calls),calls
   assert not p.evaluate('window.mockOpened')
   print('PASS demo bypass isolated',calls)
   continue
  assert f.locator('#q-total').inner_text() in ('₹1','₹1.00')
  f.locator('[data-order-state="created"]').wait_for()
  f.locator('#pay-btn').click()
  p.wait_for_function('window.mockOpened===1 && window.fixture.amount===100')
  print(day,calls,f.locator('body').evaluate("()=>performance.getEntriesByName('livance-click-to-razorpay-open')[0].duration"))
  for path in ['availability','public-state','checkout/config','guest/orders']:assert calls.count('/api/v2/'+path)==1
  fixture.update(service='day_pass' if day else 'meeting_room',kyc='not_started',delay=not day)
  p.evaluate("()=>window.fixture.handler({razorpay_signature:'bad'})")
  if not day:
   p.get_by_text('Razorpay has authorized',exact=False).wait_for()
   assert not p.locator('#digio-consent').count()
   p.goto(base+'/onboarding')
  p.get_by_text('Payment successful').wait_for()
  assert calls.count('/api/v2/guest/orders')==1
  assert p.get_by_text('Start Digio verification').is_disabled()
  assert not p.get_by_text('Sign In / Create Account').count()
  p.locator('#digio-consent').check()
  p.get_by_text('Ready to start verification.').wait_for()
  if not day:
   fixture['rejectOnce']=True
   p.get_by_text('Start Digio verification').click()
   p.get_by_text('DIGIO-START-400',exact=False).wait_for()
   assert not p.get_by_text('Sign In / Create Account').count()
   assert calls.count('/api/v2/guest/orders')==1
   assert not p.evaluate('window.sdkArgs')
  p.get_by_text('Start Digio verification').click()
  p.wait_for_function("window.sdkArgs?.[0]==='KID12345678' && sdkArgs[2]==='testtoken' && options.is_iframe")
  if day:
   p.reload()
   p.get_by_text('Check status',exact=True).click()
  else:
   p.evaluate("options.callback({})")
  p.wait_for_function("!document.querySelector('#digio-consent')")
  p.get_by_text('Sign In / Create Account').wait_for()
  assert not any('/agreements/' in x for x in calls)
  assert not p.evaluate("performance.getEntriesByType('resource').some(e=>e.name.includes('/assets/supabase-'))")
  assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
  print('PASS KYC without agreement',fixture['service'])
 fixture.update(service='virtual_office',kyc='not_started')
 calls.clear()
 p.goto(base+'/virtual-office/checkout?centre=gurugram&plan=gst')
 f=p.frame_locator('iframe').first
 f.locator('#next').wait_for()
 for i in range(2):f.locator('#next').click()
 for k,v in [('vn','Fixture Ltd'),('b-contact','Test Buyer'),('b-email','fixture@example.org'),('b-name','Test Buyer'),('b-phone','9999999999')]:
  f.locator('#'+k).fill(v)
 assert f.locator('#stp span').count()==4
 f.locator('#next').click()
 f.locator('#agree').check()
 f.locator('[data-order-state="created"]').wait_for()
 f.locator('#pay-btn').click()
 p.wait_for_function('window.mockOpened===1 && window.fixture.amount===100')
 assert '/api/v2/availability' not in calls and calls.count('/api/v2/guest/orders')==1
 print('VO',calls)
 p.evaluate("()=>{window.fixture.handler({razorpay_signature:'bad'})}")
 p.locator('#digio-consent').check()
 p.get_by_text('Receipt sent to your email.').wait_for()
 p.screenshot(path='/tmp/vo-kyc.png')
 p.get_by_text('Start Digio verification').click()
 p.wait_for_function("window.sdkArgs?.[0]==='KID12345678' && sdkArgs[2]==='testtoken' && options.is_iframe")
 p.evaluate("options.callback({})")
 p.wait_for_function("!document.querySelector('#digio-consent')")
 p.get_by_text('Download your agreement for review').click()
 p.locator('.onboarding-consent input').check()
 p.get_by_text('Accept agreement',exact=True).click()
 p.get_by_text('Request Aadhaar eSign via Digio').click()
 p.wait_for_function("window.sdkArgs?.[0]==='DID12345678' && sdkLoads===1")
 p.evaluate("options.callback({})")
 p.get_by_text('Sign In / Create Account').wait_for()
 assert calls.count('/api/v2/guest/fixture/receipt')==1 and calls.count('/api/v2/guest/orders')==1
 print('PASS mocked signature rejection, paid recovery, receipt, KYC, acceptance, sandbox signing without activation, account CTA')
 fixture.update(service='dedicated_desk',kyc='not_started',doc=None)
 calls.clear()
 p.goto(base+'/dedicated-seats/checkout')
 p.locator('[name=name]').fill('Demo User')
 p.locator('[name=email]').fill('fixture@example.org')
 p.locator('[name=phone]').fill('9999999999')
 p.locator('#agree').check()
 p.locator('#pay-btn').click()
 p.wait_for_function('window.mockOpened===1 && window.fixture.amount===100')
 print('Desk',calls)
 p.evaluate("()=>{window.fixture.handler({razorpay_signature:'bad'})}")
 p.locator('#digio-consent').check()
 p.get_by_text('Receipt sent to your email.').wait_for()
 assert 'Dedicated' in p.locator('.paid-service').inner_text().title()
 p.get_by_text('Start Digio verification').click()
 p.wait_for_function("window.sdkArgs?.[0]==='KID12345678' && sdkArgs[2]==='testtoken' && options.is_iframe")
 p.evaluate("options.callback({})")
 p.wait_for_function("!document.querySelector('#digio-consent')")
 p.get_by_text('Download your agreement for review').click()
 p.locator('.onboarding-consent input').check()
 p.get_by_text('Accept agreement',exact=True).click()
 p.get_by_text('Request Aadhaar eSign via Digio').click()
 p.wait_for_function("window.sdkArgs?.[0]==='DID12345678' && sdkLoads===1")
 p.evaluate("options.callback({})")
 p.get_by_text('Sign In / Create Account').wait_for()
 assert calls.count('/api/v2/guest/fixture/receipt')==1 and calls.count('/api/v2/guest/orders')==1
 print('PASS mocked signature rejection, paid recovery, receipt, KYC, acceptance, sandbox signing without activation, account CTA')
 p.get_by_text('Sign In / Create Account').click()
 login=p.frame_locator('iframe').first
 login.locator('#member-email').fill('fixture@example.org')
 login.locator('#member-password').fill('example-test-123')
 login.locator('#a-form button[type=submit]').click()
 p.wait_for_function("!sessionStorage.getItem('livance-pending-claim')")
 assert calls.count('/api/v2/guest/claim')==1,calls
 login.get_by_text("Download signed agreement",exact=True).wait_for()
 login.get_by_role("heading",name="Dedicated desk · ₹318.00").wait_for()
 print("PASS simulated login, account linking and signed document dashboard")
 assert '/api/v2/my/booking-requests' in calls
 assert not errors,errors
 b.close()
