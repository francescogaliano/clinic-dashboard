"""
Gli attrezzi delle schermate delle guide «Come si fa»: aprono l'app vera in locale con persone inventate (regola 1),
fanno i passi e fotografano ognuno con il riquadro rosso su ciò che si tocca, in chiaro e in scuro.
Chi li usa: scripts/guide-schermate.py.
"""
import io, os, re
from PIL import Image
from playwright.sync_api import sync_playwright

B = 'http://localhost:5173'
POSTA = 'http://localhost:8787/__posta'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps', 'web', 'public', 'guide')
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
STRATI = '.cf-corpo,.tf-ov,.cs-ov,.scambia,.modal,[role=dialog],.pn-p,.mc,.menu-cosa'
NASCOSTI = '.ns,.pk-invito,.cs-prova{display:none!important} *{caret-color:transparent!important} *,*::before,*::after{transition:none!important;animation-duration:0s!important}'
SOLO_PROVA = r"""() => { for (const e of document.querySelectorAll('button,p,div,a,li')) if (e.children.length < 8 && /^(🧪\s*)?(Solo per provare|Ambiente di prova)/.test(e.innerText || '')) e.style.display = 'none'; }"""
SEGNO = r"""([b, testo, scuro]) => {
  const s = document.createElement('div'); s.id = 'gu-segno';
  const P = 6, x = Math.max(3, b.x - P), y = Math.max(3, b.y - P), w = Math.min(innerWidth - 3, b.x + b.width + P) - x, h = Math.min(innerHeight - 3, b.y + b.height + P) - y;
  const z = 2147483646, sotto = y + h + 46 < innerHeight;
  s.innerHTML = `<div style="position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px;box-sizing:border-box;border:3px solid #FF5A3C;border-radius:14px;box-shadow:0 0 0 4000px ${scuro ? 'rgba(0,0,0,.42)' : 'rgba(20,24,23,.38)'};z-index:${z};pointer-events:none"></div>`
    + `<div id="gu-testo" style="position:fixed;left:${x}px;top:${sotto ? y + h + 6 : y - 36}px;white-space:nowrap;background:#E0452A;color:#fff;font:600 14px system-ui;padding:5px 10px;border-radius:8px;z-index:${z + 1};pointer-events:none"></div>`;
  document.body.appendChild(s);
  const t = document.getElementById('gu-testo'); t.textContent = testo;
  const r = t.getBoundingClientRect(); if (r.right > innerWidth - 6) t.style.left = Math.max(6, innerWidth - 6 - r.width) + 'px';
}"""


# quello che in produzione non c'è, nelle schermate non deve esserci
class App:
    """Una persona che usa l'app: un telefono, un account."""
    fatte: dict = {}          # le schermate già scattate in questo giro: quelle in comune si scattano una volta sola
    giro = ''                 # la guida in corso, per il resoconto

    def __init__(s, br, email, nome, nuovo=True):
        """nuovo=False: un telefono appena aperto, senza essere entrati (per le guide sull'accesso)."""
        s.c = br.new_context(viewport=dict(width=390, height=780), device_scale_factor=1.5, color_scheme='dark', locale='it-IT', timezone_id='Europe/Rome',
                             user_agent=UA, has_touch=True, accept_downloads=True, extra_http_headers={'Origin': B})
        s.a = s.c.new_page(); s.a.set_default_timeout(5000); s.r = s.a.request; s.email = email
        s.a.on('pageerror', lambda e: print('  ERRORE DELLA PAGINA', e))
        cd = s.c.new_cdp_session(s.a); cd.send('WebAuthn.enable')
        cd.send('WebAuthn.addVirtualAuthenticator', dict(options=dict(protocol='ctap2', transport='internal', hasResidentKey=True, hasUserVerification=True, isUserVerified=True, automaticPresenceSimulation=True)))
        s.a.add_init_script("addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='%s';document.head.appendChild(s)})" % NASCOSTI)
        if not nuovo: return
        s.manda('/api/auth/codice', email=email); s.manda('/api/auth/verifica', email=email, codice=s.codice())
        s.r.patch(B + '/api/auth/io', data=dict(nome=nome)); s.r.post(B + '/api/auth/maggiorenne', data={})
        for t in ('termini', 'privacy'):
            s.manda('/api/consensi', tipo=t, versione_documento=VERSIONI['termini'])

    # ---- richieste dirette, solo per preparare le persone inventate
    def manda(s, via, **dati):
        q = s.r.post(B + via, data=dati); assert q.ok, (q.status, via, q.text()[:200]); return q.json() if q.text() else None

    def codice(s, email=None):
        m = [x for x in s.r.get(POSTA).json() if x['a'] == (email or s.email) and re.search(r'\b\d{6}\b', x['testo'])]
        return re.search(r'\b(\d{6})\b', m[-1]['testo'])[1]

    # ---- trovare e toccare
    def w(s, n=450): s.a.wait_for_timeout(n)

    def strato(s):
        c = s.a.locator('.cf-corpo')
        if c.count(): return c.last   # la conferma sta sempre sopra
        v = [x for x in s.a.locator(STRATI).all() if x.is_visible()]
        return v[-1] if v else s.a.locator('body')

    def el(s, x, k=0):
        """x: un testo esatto, «~» davanti per «contiene», o un selettore con «css:»; prima nel foglio più in alto, poi nella pagina."""
        if not isinstance(x, str): return x
        for dove in (s.strato(), s.a.locator('body')):
            if x.startswith('css:'): l = dove.locator(x[4:])
            elif x.startswith('~'): l = dove.get_by_text(x[1:])
            else: l = dove.get_by_text(x, exact=True)
            v = [y for y in l.all() if y.is_visible()]
            if v: return v[k]
        raise LookupError(f'non trovo «{x}»')

    def F(s, nome, x=None, testo='tocca qui', k=0, tutto=True):
        """La foto, in scuro e in chiaro. `tutto`: il riquadro prende l'intera riga o il campo, non solo la parola."""
        if nome in App.fatte: return
        App.fatte[nome] = App.giro
        s.a.evaluate(SOLO_PROVA)
        b = None
        if x is not None:
            e = s.el(x, k); e.evaluate("e=>(e.closest('button,label,a,[role=button]')||e).scrollIntoView({block:'center'})"); s.w(250)
            b = e.evaluate("(e,t)=>{const q=(t&&e.closest('button,label,a,[role=button]'))||e,r=q.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}}", tutto)
        for tema in ('scuro', 'chiaro'):
            s.a.evaluate("t=>{document.documentElement.dataset.theme=t==='scuro'?'dark':'light';document.documentElement.style.colorScheme=t==='scuro'?'dark':'light'}", tema)
            if b: s.a.evaluate(SEGNO, [b, testo, tema == 'scuro'])
            s.w(120)
            os.makedirs(os.path.join(OUT, tema), exist_ok=True)
            Image.open(io.BytesIO(s.a.screenshot(type='png'))).convert('RGB').save(os.path.join(OUT, tema, nome + '.webp'), quality=70, method=6)
            s.a.evaluate("document.getElementById('gu-segno')?.remove()")
        s.a.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.style.colorScheme='dark'")

    def S(s, x, k=0):
        s.el(x, k).click(); s.w(600)

    def P(s, nome, x, testo='tocca qui', k=0):
        s.F(nome, x, testo, k); s.S(x, k)

    def campi(s, tipi='input:not([type=file]):not([type=checkbox]):not([type=radio]),textarea'):
        return [y for y in s.strato().locator(tipi).all() if y.is_visible()]

    def scrivi(s, val, k=0, nome=None, testo='scrivi qui'):
        c = s.campi()[k]; c.fill(val); s.w(300)
        if nome: s.F(nome, c, testo)

    def lungo(s, x, k=0):
        e = s.el(x, k); e.scroll_into_view_if_needed(); b = e.bounding_box()
        e.dispatch_event('contextmenu') if False else None
        cd = s.c.new_cdp_session(s.a); p = [dict(x=b['x'] + b['width'] / 2, y=b['y'] + 20)]
        cd.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=p)); s.w(900)
        cd.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[])); s.w(500)

    def av(s, nome=None, testo='avanti'):
        """il bottone in fondo al percorso guidato"""
        v = [y for y in s.strato().locator('.pv-avanti,.ds-salva,.cs-cta').all() if y.is_visible() and y.is_enabled()]
        if not v: raise LookupError('non c’è «Avanti»')
        if nome: s.F(nome, v[-1], testo)
        v[-1].click(); s.w(650)

    def titolo(s): return [x.inner_text() for x in s.strato().locator('h2').all() if x.is_visible()][:1]

    def fino(s, tit, volte=8):
        """avanti finché il passo non ha quel titolo"""
        for _ in range(volte):
            if any(tit in t for t in s.titolo()): return
            s.av()
        raise LookupError(f'non arrivo a «{tit}», sono a {s.titolo()}')

    def casa(s, chi=None):
        s.a.goto('about:blank'); s.a.goto(B + '/'); s.a.locator('#fab, .hchi').first.wait_for(timeout=12000); s.w(1100)
        if chi and not s.a.locator('.hchi-nome').inner_text().startswith(chi):
            s.a.locator('.hchi').click(); s.w(300); s.a.locator('.scambia-riga', has_text=chi).first.click(); s.w(1300)
        x = s.a.get_by_role('button', name='salta: non chiederlo più')
        if x.count(): x.first.click(); s.w(500)

    def scheda(s, nome): s.a.locator('nav button', has_text=nome).last.click(); s.w(800)

    def dice(s, n=700):
        t = s.strato().inner_text(); print('     ', re.sub(r'\n+', ' | ', t)[:n])


VERSIONI = dict(termini='beta-2027-01c')
