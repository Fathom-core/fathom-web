"""Run after npm run build with Python Playwright and local Chromium."""
import json
import os
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

def run(browser, config):
    origin = config['origin']
    errors = []

    def device(session, width):
        page = browser.new_page(viewport=dict(width=width, height=840), reduced_motion='reduce')
        page.set_default_timeout(8000)
        page.on('pageerror', lambda error: errors.append(str(error)[:120]))
        user = dict(id=session['id'], name='Tester', email='fixture@example.test')
        sdk = ('({getSession:async()=>({data:{user:' + json.dumps(user) +
               '}}),token:async()=>({data:{token:' + json.dumps(session['token']) + '}})})')

        def intercept(route):
            url = route.request.url
            if not url.startswith(origin+'/'):
                errors.append('Unexpected external request')
                return route.abort()
            # Substitute only the hosted identity SDK. All API traffic hits
            # the loopback Express routers with signed session credentials.
            if '/assets/index-' in url and url.endswith('.js'):
                response = route.fetch()
                js = re.sub(r'(?<=Account service not configured"\);const )([\w$]+)=[\w$]+\([\w$]+\)',
                            r'\1='+sdk, response.text())
                return route.fulfill(response=response, body=js)
            route.continue_()

        page.route('**/*', intercept)
        page.goto(origin+'/app')
        page.get_by_label('Message Fathom').wait_for()
        return page

    def send(page, text):
        page.get_by_label('Message Fathom').fill(text)
        with page.expect_response(lambda r: r.url.endswith('/turn')) as pending:
            page.locator('.fc-composer .fc-send').click()
        response = pending.value
        assert response.status == 200, response.text()[:200]
        page.get_by_title('Stop response').wait_for(state='detached')

    def get(page, who, path, status=200):
        result = page.request.get(origin + '/api/' + path,
                                  headers={'Authorization': 'Bearer '+config[who]['token']})
        assert result.status == status, (path, result.status)
        return result

    a = device(config['owner'], 1440)
    a.get_by_text('Local QA', exact=True).first.wait_for()
    a.locator('.fc-composer input[type=file][multiple]').first.set_input_files(
        dict(name='evidence.txt', mimeType='text/plain', buffer=b'Private record: Cedar 426'))
    a.get_by_text('Ready', exact=True).first.wait_for()
    send(a, 'Read the record')
    a.get_by_text('Cedar 426').first.wait_for()
    original = a.url
    chat = get(a, 'owner', 'chats').json()['chats'][0]
    file_id = chat['messages'][0]['documents'][0]['id']
    assert chat['messages'][1]['documentSources'][0]['id'] == file_id
    get(a, 'other', 'documents/'+file_id, 404)
    a.goto(origin+'/app/library')
    a.get_by_role('button', name=re.compile('Delete evidence.txt from')).click()
    a.get_by_role('button', name='Confirm', exact=True).click()
    a.get_by_text('evidence.txt', exact=True).wait_for(state='detached')
    get(a, 'owner', 'documents/'+file_id, 404)
    a.goto(original)
    a.get_by_text('Cedar 426').first.wait_for()
    send(a, 'Continue')
    a.get_by_text('Fixture response 2').wait_for()
    print('Upload, extraction, citation, deletion and next-turn privacy passed')

    send(a, 'Create a Markdown file')
    a.get_by_label('Preview Trip notes').first.click()
    canvas = a.get_by_label('Artifact canvas')
    canvas.get_by_text('Start at dawn.').wait_for()
    canvas.get_by_text('Edit', exact=True).click()
    canvas.get_by_label('Edit artifact source').fill('# Revised\nLeave at noon.')
    canvas.get_by_text('Save', exact=True).click()
    canvas.get_by_text('Leave at noon.').wait_for()
    b = device(config['second'], 390)
    b.goto(origin+'/app/library')
    b.get_by_label('Preview Trip notes').click()
    b.get_by_text('Leave at noon.', exact=True).wait_for()
    b.get_by_label('Version history').select_option('1')
    b.get_by_text('Restore', exact=True).click()
    expect(b.get_by_label('Version history')).to_have_value('3')
    with b.expect_download() as saved:
        b.locator('.fc-live-canvas footer').get_by_text('Download', exact=True).click()
    assert saved.value.path().read_text() == '# Itinerary\nStart at dawn.'
    artifact = get(b, 'second', 'artifacts').json()['items'][0]
    assert artifact['version'] == 3
    get(b, 'other', 'artifacts/'+artifact['id']+'/3?download=md', 404)
    assert not get(b, 'other', 'chats').json()['chats']
    b.get_by_label('Close canvas').click()
    b.once('dialog', lambda dialog: dialog.accept())
    b.get_by_label('Delete Trip notes').click()
    b.get_by_label('Preview Trip notes').wait_for(state='detached')
    for version in (1, 2, 3):
        get(a, 'owner', f"artifacts/{artifact['id']}/{version}?download=md", 404)
    print('Desktop creation, mobile restore, download, deletion and account isolation passed')

    a.get_by_label('Temporary chat', exact=True).click()
    send(a, 'Isolated question')
    a.get_by_text('Fixture response 4').wait_for()
    a.get_by_label('Message Fathom').fill('Isolated draft')
    a.go_back()
    a.get_by_text('Cedar 426').first.wait_for()
    a.go_forward()
    expect(a.get_by_label('Message Fathom')).to_have_value('')
    assert not a.get_by_text('Fixture response 4').count()
    saved_state = get(b, 'second', 'chats').text() + a.evaluate('JSON.stringify([localStorage, sessionStorage])')
    assert not re.search('Isolated question|Isolated draft|Fixture response 4', saved_state)
    print('Temporary chat, draft clearing and second-session history isolation passed')

    a.goto(origin+'/app/create-image')
    model = a.get_by_label('Image model')
    expect(model.locator('option')).to_have_count(2)
    model.select_option(index=1)
    send(a, 'Blue tile')
    a.get_by_text('Edit image', exact=True).click()
    send(a, 'Orange tile')
    expect(a.locator('.fc-result img')).to_have_count(2)
    files = []
    for link in a.locator('.fc-result a').all():
        with a.expect_download() as saved:
            link.click()
        files.append(saved.value.path().read_bytes())
    assert files[0] != files[1] and all(data.startswith(b'\x89PNG') for data in files)
    print('Image generation, reference edit and PNG download passed')
    assert not errors, errors

with subprocess.Popen(['node', 'scripts/journey-server.mjs'], stdout=subprocess.PIPE,
                      text=True, env={key: os.environ[key] for key in ('PATH','HOME')}) as server:
    try:
        configuration = json.loads(server.stdout.readline())
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
            try:
                run(browser, configuration)
            except Exception:
                for context in browser.contexts:
                    print(context.pages[0].locator('body').inner_text()[-520:])
                raise
    finally:
        server.terminate()
