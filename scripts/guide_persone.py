"""Le persone inventate delle guide: Ada (anziana), Marta (terapia a cicli), Leo (bambino)."""


def prepara(a):
    if a.r.get('http://localhost:5173/api/persone').json(): return
    a.manda('/api/sviluppo/profili', fenotipi=['anziano', 'oncologico', 'bambino', 'cicli'], chiedi_segue=False)
    for f in a.r.get('http://localhost:5173/api/famiglie').json():
        q = a.r.patch(f"http://localhost:5173/api/famiglie/{f['id']}", data=dict(nome='Famiglia Rossi')); assert q.ok, q.text()
