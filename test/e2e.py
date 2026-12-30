import sys,time,json
from playwright.sync_api import sync_playwright
U=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8110'; out='/tmp/shots';import os;os.makedirs(out,exist_ok=True)
with sync_playwright() as p:
    b=p.chromium.launch();errs=[];n=[0]
    def page(w=1280,h=860,**k):
        n[0]+=1;c=b.new_context(viewport={'width':w,'height':h},extra_http_headers={'cf-connecting-ip':f'10.0.0.{n[0]}'},**k);g=c.new_page();g.on('pageerror',lambda e:errs.append(str(e)));g.on('console',lambda m:errs.append(m.text) if m.type=='error' else None);g.goto(U);g.wait_for_selector('.vault');return g
    a=page();a.screenshot(path=out+'/1-home.png',full_page=True)
    a.click('.vault:nth-child(2) button');a.wait_for_selector('#info[open]');a.screenshot(path=out+'/1b-pick.png');assert a.locator('#infoActs button').count()==3;a.click('#infoActs button:nth-child(1)');a.wait_for_timeout(500);a.screenshot(path=out+'/2-crack.png')
    a.wait_for_selector('#cEnd:not([hidden])',timeout=90000);a.wait_for_timeout(300);a.screenshot(path=out+'/3-won.png');print(a.inner_text('#cTitle'),'|',a.inner_text('#cEnd')[:120])
    a.click('#cActs button');a.wait_for_timeout(1500)
    s=a.evaluate("fetch('/api/state').then(r=>r.json())");assert s['vaults'][0]['raidsWon']==1 and int(s['vaults'][0]['score'])>1000,s['vaults'][0];assert s['vaults'][1]['level']==4;assert a.is_disabled('.side:nth-of-type(2)')
    m=page(390,844,is_mobile=True,has_touch=True);m.click('.side:nth-of-type(1)');m.click('.vault:nth-child(1) button');m.wait_for_selector("#notice:has-text('counted')",timeout=20000);m.screenshot(path=out+'/4-mobile.png',full_page=True)
    print('mobile overflow',m.evaluate('document.documentElement.scrollWidth-innerWidth'))
    z=page();z.context.set_extra_http_headers({'cf-connecting-ip':'10.0.0.2'});z.click('.side:nth-of-type(1)');z.click('.vault:nth-child(1) button');z.wait_for_selector("#notice:has-text('Someone on your network')",timeout=20000);print('same-network signer refused')
    a.wait_for_timeout(1500);a.click('.vault:nth-child(1) button');a.wait_for_selector("#notice:has-text('Shield up')",timeout=20000);a.wait_for_timeout(1500)
    s=a.evaluate("fetch('/api/state').then(r=>r.json())");assert s['vaults'][0]['shields']==1;assert s['stats']['keys']==2 and s['counts']=={'defended':2,'cracked':1,'shields':1} and len(s['feed'])==4,(s['stats'],s['counts'],s['feed']);assert s['players']=='2' and s['actions']=='3',(s['players'],s['actions']);a.screenshot(path=out+'/5-after.png',full_page=True)
    m.click('#lang');m.wait_for_timeout(300);m.screenshot(path=out+'/6-zh.png');m.click('#howBtn');m.wait_for_timeout(200);m.screenshot(path=out+'/7-how.png')
    r=a.evaluate("""async()=>{const o=[];for(const [n,b] of [['garbage','x'],['empty','{}'],['big','"'+'a'.repeat(30000)+'"'],['badsig',JSON.stringify({kind:'defend',vault:2,lockId:'1',pk:'0x'+'11'.repeat(1952),sig:'0x'+'22'.repeat(3309)})]]){try{const r=await fetch('/api/play',{method:'POST',body:b});o.push([n,r.status,(await r.json()).error])}catch(e){o.push([n,'closed'])}}for(const u of ['/../package.json','/%2e%2e/package.json','/..%2f..%2fetc/passwd','/api/nope']){const r=await fetch(u);o.push([u,r.status])}return o}""");print(r)
    print('page errors',[e for e in errs if 'status of 4' not in e]);b.close()
