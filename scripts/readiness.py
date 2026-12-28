"""Run against a local Vite preview on port 5240 with Python Playwright."""
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

origin = 'http://127.0.0.1:5240'
out = Path('.qa')
out.mkdir(exist_ok=True)
item = dict(id='x', chatId='c0', projectId=None, version=1, title='Counter', format='html',
            snippet='Interactive counter', pinned=False)
html = """<meta http-equiv=refresh content="0;url=https://example.test">
<img src="https://example.test"><style>body{padding:10%;background:#eee8fa;color:#282139}
button{border:0;background:#574183;color:white;border-radius:12px;padding:12px 22px}</style>
<h2>Daily counter</h2><button id="count">Start</button><p id="details">Click to count</p>
<script>let n=0;const el=document.getElementById('count');el.textContent='Count 0';
el.onclick=()=>{el.textContent='Count '+(++n);document.getElementById('details').textContent=
[typeof fetch,typeof parent,typeof localStorage].every(value=>value==='undefined')?
'Offline preview · click to increment':'Unexpected access'}</script>"""
models = [dict(id=k, name=k, ref=k, capabilities=[]) for k in ('Test Alpha','Test Beta')]
chats = [dict(id=f'c{i}', title=f'Field notes {i}', revision='rev', updated=1700000000000-i,
              reasoning='Fast', tools=[], model=models[0]['ref'], messages=[]) for i in range(300)]
for c in chats:
    c['messages'] = [dict(id=f'm{j}', role='assistant' if j%2 else 'user',
                          text='Entry '+str(j), at=1700000000000+j)
                     for j in range(600 if c==chats[0] else 20)]
chats[0]['messages'][-4].update(documents=[dict(id='doc',name='Notes.pdf',bytes=1240)])
chats[0]['messages'][-2].update(text="Make a counter prototype")
chats[0]['messages'][-1].update(text="Created an artifact.",artifactId='x',artifactVersion=1)
chats[0]['messages'][-3].update(text='```js\nconst title = "'+'ab'*150+'";\n```')
fixtures = {'config':dict(authUrl='https://example.test',authEnabled=True),
            'account':dict(userId='a',preferences=None),
            'providers':dict(connections=[dict(id='provider',provider='groq',mask='••••test',models=models)],
                             defaultModel=models[0]['ref'],favoriteModels=[]),
            'artifacts':dict(items=[item]),'artifacts/x/1':dict(**item,selected=1,content=html),
            'documents/doc':dict(name='Notes.pdf',chunks=[dict(label='Page 1',text='Private excerpt'),dict(label='Page 2',text='Second excerpt')]),
            'memory':dict(enabled=True,entries=[],revision='r'), 'skills':dict(skills=[])}
# Only substitute the SDK factory in the intercepted browser response.
client = """({getSession:async()=>({data:{user:{id:'a',name:'Tester',email:'qa@example.test'}}}),
token:async()=>({data:{token:'x.'+btoa(JSON.stringify({sub:'a'}))+'.x'}})})"""
errors = []
def intercept(route):
    url = route.request.url
    if not url.startswith(origin+'/'):
        errors.append('external '+url[:80])
        return route.abort()
    if '/assets/index-' in url and url.endswith('.js'):
        response = route.fetch()
        js = re.sub(r'(?<=Account service not configured"\);const )([\w$]+)=[\w$]+\([\w$]+\)',
                    r'\1='+client.replace('\n',''),response.text())
        return route.fulfill(response=response,body=js)
    if '/api/' in url:
        path = url.split('/api/')[1].split('?')[0]
        if path=='artifacts/x' and route.request.method=='PATCH':
            patch=route.request.post_data_json
            assert patch['version']==1 and set(patch)<= {'version','title','pinned'}
            item.update(patch)
            return route.fulfill(json={'version':1})
        if path=='artifacts/x/1' and 'download=html' in url:
            return route.fulfill(body=html, content_type='application/octet-stream')
        if path=='chats/c0' and route.request.method=='PATCH':
            chats[0]['model']=route.request.post_data_json['model']
            return route.fulfill(json=chats[0])
        if path=='chats':
            i=int(url.split('after=')[-1]) if 'after=' in url else 0
            return route.fulfill(json=dict(chats=chats[i:i+50],projects=[],after=str(i+50) if i<250 else None))
        if path=='chats/temporary/turn':
            return route.fulfill(body='{"started":true}\n{"delta":"Private result"}\n{"done":true}\n',
                                 content_type='application/x-ndjson')
        if path not in fixtures:
            errors.append('Unexpected API '+path)
            return route.abort()
        return route.fulfill(json=fixtures[path])
    route.continue_()

def journey(page,width):
    item.update(title='Counter',pinned=False)
    chats[0]['model']='Test Alpha'
    page.set_default_timeout(8000)
    page.on('pageerror',lambda e:errors.append(str(e)[:200]))
    page.route('**/*',intercept)
    def layout(name):
        report=page.evaluate("""()=>[...document.querySelectorAll('.fc-app,.fc-main,.fc-chat-scroll,.fc-live-canvas,.fc-composer,.fv-panel,.fc-model-dropdown,.fc-messages,.fc-canvas-card,.fc-doc-preview')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth,e.clientWidth])""")
        if report: errors.append((width,name,report))
    page.goto(origin+'/app/chat/c0')
    page.locator('.fc-earlier').wait_for()
    assert page.locator('.fc-messages>article').count()==40
    page.locator('.fc-earlier').click()
    assert page.locator('.fc-messages>article').count()==80
    if width<=800:
        page.get_by_label('Open navigation',exact=True).click()
        page.get_by_label('Close sidebar',exact=True).click()
    page.get_by_text('Notes.pdf',exact=True).first.click()
    page.get_by_text('Private excerpt').wait_for()
    page.get_by_text('Next',exact=True).click()
    page.get_by_text('Second excerpt').wait_for()
    layout('document')
    page.get_by_label('Close preview').click()
    page.locator('.fc-code pre').last.wait_for()
    page.get_by_label('Preview Counter').scroll_into_view_if_needed()
    layout('chat')
    page.get_by_label('Choose model',exact=True).click()
    page.get_by_text('Test Beta',exact=True).first.wait_for()
    layout('models')
    page.get_by_text('Test Beta',exact=True).first.click()
    page.get_by_label('Choose model',exact=True).get_by_text('Test Beta').wait_for()
    page.get_by_label('Preview Counter').click()
    page.locator('.fc-live-canvas:focus').wait_for()
    assert page.locator('iframe').get_attribute('sandbox')=='allow-scripts'
    frame=page.frame_locator('iframe[title="Offline interactive preview"]')
    frame.get_by_text('Count 0').click()
    frame.get_by_text('Offline preview · click to increment').wait_for()
    layout('canvas')
    page.get_by_label('Close canvas').focus()
    if width in (360,1440): page.screenshot(path=out/f'canvas-{width}.png')
    page.keyboard.press('Escape')
    page.locator('.fc-live-canvas').wait_for(state='detached')
    page.get_by_label('Preview Counter').and_(page.locator(':focus')).wait_for()
    page.get_by_label('Start voice mode').click()
    page.get_by_role('dialog',name='Voice mode').wait_for()
    layout('voice')
    page.keyboard.press('Escape')
    editor=page.get_by_label('Message Fathom')
    editor.fill('regular-draft')
    editor.press('Enter' if width<800 else 'Shift+Enter')
    assert editor.input_value()=='regular-draft\n'
    page.get_by_label('Temporary chat',exact=True).click()
    box=page.get_by_label('Message Fathom')
    box.fill('private-qa')
    page.get_by_label('Send',exact=True).click()
    page.get_by_text('Private result').wait_for()
    layout('temporary')
    box.fill('private-draft')
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
    assert box.input_value()=='' and page.get_by_text('Private result').count()==0
    box.fill('private-qa-again')
    page.go_back()
    page.locator('.fc-earlier').wait_for()
    assert editor.input_value()=='regular-draft\n'
    page.go_forward()
    box.wait_for()
    assert box.input_value()=='' and page.get_by_text('Private result').count()==0
    assert 'private-qa' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    page.goto(origin+'/app/library')
    page.get_by_label('Preview Counter').wait_for()
    page.get_by_role('button',name='Artifacts',exact=True).click()
    page.get_by_label('Pin',exact=True).click()
    page.get_by_label('Unpin',exact=True).wait_for()
    page.once('dialog',lambda dialog:dialog.accept('Daily count'))
    page.get_by_text('Rename',exact=True).click()
    page.get_by_label('Preview Daily count').wait_for()
    layout('library')
    with page.expect_download() as export:
        page.locator('.fc-canvas-card').get_by_text('Download').click()
    assert export.value.path().read_text()==html
    assert export.value.suggested_filename=='Daily count-v1.html'
    print(width,'journey complete',errors)
    page.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--disable-dev-shm-usage'])
    for width in (360,390,768,1024,1440):
        page=browser.new_page(viewport={'width':width,'height':820},has_touch=width<900,reduced_motion='reduce')
        try: journey(page,width)
        except Exception:
            print(page.locator('body').inner_text()[-480:],errors)
            page.screenshot(path=out/'failure.png')
            raise
    assert not errors, errors
