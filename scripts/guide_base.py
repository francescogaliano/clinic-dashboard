"""
Gli attrezzi delle schermate delle guide «Come si fa»: aprono l'app vera in locale con persone inventate (regola 1),
fanno i passi e fotografano ognuno con il riquadro rosso su ciò che si tocca, in chiaro e in scuro.
Chi li usa: scripts/guide-schermate.py.
"""
import hashlib, io, os, re
from PIL import Image
from playwright.sync_api import sync_playwright

B = 'http://localhost:5173'
POSTA = 'http://localhost:8787/__posta'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps', 'web', 'public', 'guide')
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
STRATI = '.cf-corpo,.tf-ov,.cs-ov,.scambia,.modal,[role=dialog],.pn-p,.mc,.menu-cosa'
NASCOSTI = '.ns,.pk-invito,.cs-prova{display:none!important} *{caret-color:transparent!important} *,*::before,*::after{transition:none!important;animation-duration:0s!important}'
SOLO_PROVA = r"""() => { for (const e of document.querySelectorAll('button,p,div,a,li')) if (e.children.length < 8 && /^(🧪\s*)?(Solo per provare|Ambiente di prova)/.test(e.innerText || '')) e.style.display = 'none'; }"""
SEGNO = r"""([b, testo, scuro, b2]) => {
  const s = document.createElement('div'); s.id = 'gu-segno';
  const P = 6, z = 2147483646, W = innerWidth, H = innerHeight;
  const box = (q) => { const x = Math.max(3, q.x - P), y = Math.max(3, q.y - P); return [x, y, Math.min(W - 3, q.x + q.width + P) - x, Math.min(H - 3, q.y + q.height + P) - y]; };
  const B = [box(b), ...(b2 ? [box(b2)] : [])], [x, y, w, h] = B[0], giu = b2 && b2.y + 30 > H, sotto = y + h + 46 < (b2 && B[1][1] > y ? B[1][1] - 36 : H);
  const V = giu ? [B[0]] : B;
  const giro = ([x, y, w, h]) => `M${x + 14} ${y}h${w - 28}a14 14 0 0 1 14 14v${h - 28}a14 14 0 0 1 -14 14h${28 - w}a14 14 0 0 1 -14 -14v${28 - h}a14 14 0 0 1 14 -14z`;
  s.innerHTML = `<svg style="position:fixed;inset:0;z-index:${z};pointer-events:none" width="${W}" height="${H}"><path fill-rule="evenodd" fill="${scuro ? 'rgba(0,0,0,.42)' : 'rgba(20,24,23,.38)'}" d="M0 0H${W}V${H}H0z${V.map(giro).join('')}"/>${V.map((q, i) => `<path d="${giro(q)}" fill="none" stroke="#FF5A3C" stroke-width="3" ${i ? 'stroke-dasharray="7 5"' : ''}/>`).join('')}</svg>`
    + `<div id="gu-testo" style="position:fixed;left:${x}px;top:${sotto ? y + h + 6 : y - 36}px;white-space:nowrap;background:#E0452A;color:#fff;font:600 14px system-ui;padding:5px 10px;border-radius:8px;z-index:${z + 1};pointer-events:none"></div>`
    + (b2 ? `<div style="position:fixed;right:${W - B[1][0] - B[1][2]}px;top:${giu ? H - 40 : B[1][1] - 34}px;background:#E0452A;color:#fff;font:600 14px system-ui;padding:5px 10px;border-radius:8px;z-index:${z + 1};pointer-events:none">${giu ? 'poi «Avanti», più in basso ↓' : 'poi qui'}</div>` : '');
  document.body.appendChild(s);
  const t = document.getElementById('gu-testo'); t.textContent = testo;
  const r = t.getBoundingClientRect(); t.style.left = Math.max(6, Math.min(innerWidth - 6 - r.width, x + w - r.width)) + 'px';   /* a destra: non copre i nomi delle righe sotto */
}"""


def sotto_foto(poi): return '|poi' if poi else ''


class App:
    """Una persona che usa l'app: un telefono, un account."""
    fatte: set = set()        # le schermate già scattate in questo giro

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
            s.manda('/api/consensi', tipo=t, versione_documento=VERSIONI[t])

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

    # ---- una guida è un percorso solo: ogni passo parte dalla schermata lasciata da quello prima
    def inizia(s, dove, chi='Ada'):
        s.dove, s.passi, s.strada = dove, [], chi
        s.casa(chi)

    def riquadro(s, e, tutto=True):
        return e.evaluate("(e,t)=>{const q=(t&&e.closest('button,label,a,[role=button]'))||e,r=q.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}}", tutto)

    def avanti(s):
        v = [y for y in s.strato().locator('.pv-avanti,.ds-salva,.cs-cta,.cp-piede button').all() if y.is_visible() and y.is_enabled()]
        if not v: raise LookupError('non c’è «Avanti»')
        return v[-1]

    def passo(s, t, sotto, e, testo, tutto=True, poi=None):
        """Scrive il passo e fotografa la schermata, scura e chiara. La foto ha il nome della strada fatta: chi comincia uguale la condivide."""
        e.evaluate("e=>(e.closest('button,label,a,[role=button]')||e).scrollIntoView({block:'center'})"); s.w(250)
        s.strada += '|' + t + '|' + (e.inner_text() or '')[:40]
        nome = hashlib.sha256((s.strada + sotto_foto(poi)).encode()).hexdigest()[:12]
        tit = s.titolo() if s.a.locator(STRATI).count() else []; s.passi.append({'t': t, **({'s': sotto} if sotto else {}), 'img': nome, **({'sez': sez[0]} if (sez := [x.inner_text() for x in s.strato().locator('h3').all() if x.is_visible()][:1]) else {}), **({'tit': tit[0].replace('\n', ' ')} if tit else {})})
        if nome in App.fatte: return
        App.fatte.add(nome); s.a.evaluate(SOLO_PROVA)
        b = s.riquadro(e, tutto); b2 = s.riquadro(poi) if poi else None
        if b['height'] < 4 or b['y'] + b['height'] < 0 or b['y'] > 780: raise LookupError(f'«{t}»: ciò che si tocca non si vede')
        for tema in ('scuro', 'chiaro'):
            s.a.evaluate("t=>{document.documentElement.dataset.theme=t==='scuro'?'dark':'light';document.documentElement.style.colorScheme=t==='scuro'?'dark':'light'}", tema)
            s.a.evaluate(SEGNO, [b, testo, tema == 'scuro', b2])
            s.w(100)
            os.makedirs(os.path.join(OUT, tema), exist_ok=True)
            Image.open(io.BytesIO(s.a.screenshot(type='png'))).convert('RGB').save(os.path.join(OUT, tema, nome + '.webp'), quality=62, method=6)
            s.a.evaluate("document.getElementById('gu-segno')?.remove()")
        s.a.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.style.colorScheme='dark'")

    def da(s, t, x):
        """cosa si tocca: `x`, oppure la voce fra «» nel testo. Se il testo cita una voce, deve essere proprio quella"""
        m = re.search('«([^»]+)»', t); voce = m and m[1].replace('…', '').strip()
        if x is None:
            if not voce: raise LookupError(f'«{t}» non dice cosa toccare')
            try: e = s.el(voce)
            except LookupError: e = s.el('~' + voce)
        else: e = s.el(x)
        if voce:
            scritto = e.evaluate("e=>{const q=e.closest('button,label,a,[role=button]')||e;return (q.innerText||'')+' '+(q.getAttribute('aria-label')||'')}")
            if voce.lower() not in re.sub(r'\s+', ' ', scritto).lower(): raise LookupError(f'il passo dice «{voce}» ma si tocca «{scritto[:60]}»')
        return e

    def T(s, t, sotto='', x=None, testo='tocca qui'):
        """un tocco"""
        e = s.da(t, x); s.passo(t, sotto, e, testo); e.click(); s.w(650)

    def TA(s, t, sotto='', x=None, testo='tocca qui'):
        """un tocco su una scelta, poi Avanti (se la scelta non va avanti da sola)"""
        e = s.da(t, x); prima = s.segno_passo(); poi = s.av_c(); strada = s.strada
        s.passo(t, sotto, e, testo); sola = (s.passi.pop(), s.strada); s.strada = strada
        s.passo(t, sotto, e, testo, poi=poi); due = (s.passi.pop(), s.strada)
        e.click(); s.w(500); fermo = s.segno_passo() == prima
        p, s.strada = due if fermo and poi else sola; s.passi.append(p)      # «poi qui» solo se la scelta non va avanti da sola
        if fermo: s.avanti().click(); s.w(650)

    def segno_passo(s):
        """a che punto è la finestra: il titolo e il numero del passo (il totale può cambiare con la scelta)"""
        m = re.search(r'\d+(?= di \d+ ·)', s.strato().inner_text()); return (s.titolo(), m and m[0], [x.inner_text() for x in s.strato().locator('.tf-ov h3, h3').all() if x.is_visible()][:1])

    def av_c(s):
        v = [y for y in s.strato().locator('.pv-avanti,.ds-salva,.cs-cta,.cp-piede button').all() if y.is_visible()]
        return v[-1] if v else None

    def CA(s, t, sotto='', val=None, k=0, x=None, testo='scrivi qui', avanti=True):
        """si scrive (uno o più campi), poi Avanti"""
        c = s.campi(); vv = val if isinstance(val, (list, tuple)) else [val]
        for i, v in enumerate(vv):
            if v is not None: c[k + i].fill(v)
        s.w(300); e = s.el(x) if x else c[k]
        if avanti: b = s.avanti(); s.passo(t, sotto, e, testo, poi=b); avanti != 'mostra' and (b.click(), s.w(650))
        else: s.passo(t, sotto, e, testo)

    def VA(s, t, sotto='', x=None, testo='guarda qui'):
        """è già scelto, o si può saltare: si guarda e si va avanti"""
        e = s.el(x) if x else None; b = s.avanti(); s.passo(t, sotto, e or b, testo if e else 'tocca qui', poi=b if e else None, tutto=True); b.click(); s.w(650)

    def vai_in_fondo(s, fine='Salva', volte=10):
        """le domande che restano, una per passo con il loro titolo, fino al bottone che salva"""
        for _ in range(volte):
            b = s.avanti()
            if fine in b.inner_text() and 'Salta' not in b.inner_text(): s.V('Ricontrolla e tocca «%s»' % b.inner_text().strip(), 'prima di qui non si salva niente', b); return
            r = [y for y in s.strato().locator('.pv-corpo .pv-r').all() if y.is_visible()]
            s.VA(s.titolo()[0].replace('\n', ' '), 'scegli e vai avanti. Se non serve, salta', r[0] if r else None, 'scegli')
        raise LookupError('non arrivo in fondo')

    def V(s, t, sotto='', x=None, testo='tocca qui', tutto=True):
        """l'ultimo passo: si indica, senza farlo (le persone inventate restano come sono)"""
        s.passo(t, sotto, s.da(t, x), testo, tutto)

    def S(s, x, k=0):
        """tocca senza fotografare: solo per scegliere ciò che il passo dopo mostra già scelto"""
        s.el(x, k).click(); s.w(600)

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
        v = [y for y in s.strato().locator('.pv-avanti,.ds-salva,.cs-cta,.cp-piede button').all() if y.is_visible() and y.is_enabled()]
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


# le versioni in vigore, lette dal codice: qui non si scrivono a mano
VERSIONI = dict(re.findall(r"^  (termini|privacy): '([^']+)',", open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'packages', 'shared', 'src', 'index.ts')).read(), re.M))
