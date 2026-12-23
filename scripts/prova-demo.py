#!/usr/bin/env python3
"""Prova della demo in un browser vero (23/12/2026): dalla porta a «Registrati», contando ogni richiesta che esce verso /api.
Vuole l'app costruita: cd apps/web && npx vite preview --port 4199. Il server dell'API NON serve: è la prova che la demo sta nel browser."""
import re, sys
from playwright.sync_api import sync_playwright
U = 'http://localhost:4199/'
CSP = re.search(r'Content-Security-Policy: (.*)', open('apps/web/public/_headers').read()).group(1)
with sync_playwright() as p:
    b = p.chromium.launch(); tutto = True
    for nome, w, h in [('tel', 390, 844), ('pc', 1440, 900)]:
        c = b.new_context(viewport=dict(width=w, height=h), locale='it-IT', timezone_id='Europe/Rome'); g = c.new_page()
        uscite, errori, conti = [], [], []
        def api(r):
            if r.request.url.endswith('/api/conta-demo'):
                conti.append(r.request.post_data); intest = r.request.headers
                if 'cookie' in intest: errori.append('conteggio con il cookie')
                r.fulfill(status=204); return
            uscite.append(f'{r.request.method} {r.request.url[21:]}'); r.fulfill(status=401, json=dict(errore='Accedi'))
        def pagina(r):
            x = r.fetch(); r.fulfill(response=x, headers={**x.headers, 'content-security-policy': CSP})
        c.route('**/*', lambda r: api(r) if '/api/' in r.request.url else pagina(r) if r.request.resource_type == 'document' else r.continue_())
        g.on('pageerror', lambda e: errori.append(str(e))); g.on('console', lambda m: errori.append(m.text) if m.type == 'error' and '401' not in m.text else None)
        g.goto(U); g.get_by_role('button', name='Guarda prima la demo').click(); g.wait_for_selector('.demo-box'); g.wait_for_selector('text=Segna presa'); prima = len(uscite)
        g.get_by_text('Segna presa').first.click(); g.wait_for_selector('.ann-barra'); g.wait_for_timeout(1200)
        g.screenshot(path=f'/tmp/demo/L-{nome}-1.png')
        prese = g.get_by_text(re.compile(r'\d pres[ae] su \d')).first.inner_text()
        for t in ['Percorsi', 'Archivio', 'Valori', 'Cure', 'Oggi']:
            (g.locator('.barra-sotto button', has_text=t) if nome == 'tel' else g.get_by_role('tab', name=t).first).click(); g.wait_for_timeout(400)
        in_demo = uscite[prima:]
        g.reload(); g.wait_for_selector('.demo-box'); g.wait_for_selector('text=Segna presa'); g.wait_for_timeout(800)
        dopo = g.get_by_text(re.compile(r'\d pres[ae] su \d')).first.inner_text()
        g.locator('.demo-box button').click(); g.get_by_role('button', name='Torna alla demo').click(); g.wait_for_selector('.demo-box'); g.wait_for_timeout(800)
        # l'indirizzo diretto, da condividere
        g3 = c.new_page(); g3.goto(U + 'demo?da=instagram'); g3.wait_for_selector('.demo-box'); g3.close()
        # un altro visitatore ha la sua demo, intatta
        c2 = b.new_context(viewport=dict(width=w, height=h), locale='it-IT', timezone_id='Europe/Rome'); c2.route('**/api/**', lambda r: r.fulfill(status=401, json=dict(errore='Accedi'))); g2 = c2.new_page(); g2.goto(U); g2.get_by_role('button', name='Guarda prima la demo').click(); g2.wait_for_selector('text=Segna presa'); g2.wait_for_timeout(800)
        altro = g2.get_by_text(re.compile(r'\d pres[ae] su \d')).first.inner_text()
        # 24 ore dopo: sparita
        g.evaluate("""() => new Promise((ok) => { const r = indexedDB.open('quadro-demo'); r.onsuccess = () => { const t = r.result.transaction('demo','readwrite'), s = t.objectStore('demo'), x = s.get('demo'); x.onsuccess = () => s.put({ ...x.result, creata: Date.now() - 86400001 }, 'demo'); t.oncomplete = () => { r.result.close(); ok(1); }; }; })""")
        g.reload(); g.get_by_role('button', name='Guarda prima la demo').wait_for(); sparita = g.locator('.demo-box').count() == 0
        # quattro ingressi nella stessa demo contano uno; «Registrati» una volta
        conta_ok = conti == ['{"passo":"aperta","da":"ingresso"}', '{"passo":"registrati","da":"ingresso"}']
        ok = conta_ok and not in_demo and not errori and prese == dopo != altro and sparita and set(uscite) <= {'GET /api/auth/io', 'POST /api/auth/passkey/accesso/opzioni'}  # solo la porta d'ingresso
        tutto &= ok
        print('OK ' if ok else 'NO ', nome, dict(conteggi=conti, uscite_in_demo=in_demo, tutte=sorted(set(uscite)), dopo_dose=prese, ricaricata=dopo, altro_visitatore=altro, sparita=sparita, errori=errori[:4]))
    b.close(); sys.exit(0 if tutto else 1)
