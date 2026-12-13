"""
Corpus sintetico di documenti clinici, con la verita' attesa accanto.

Regola 1: niente dati reali. Persone, strutture, medici e numeri sono inventati.
Due insiemi con impaginazioni e formulazioni DIVERSE:
  sviluppo/   si usano per scrivere e tarare gli estrattori
  validazione/ si guardano solo per il rapporto
Ogni documento esiste come PDF digitale (testo selezionabile) e come scansione
simulata (immagine con rumore, leggera rotazione, PDF senza testo).

  python3 bench-lettura/genera_documenti.py
"""
import sys
import json, os, random, subprocess, hashlib, zlib
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm

QUI = os.path.dirname(os.path.abspath(__file__))
PAZIENTE = {"nome": "Ugo Dimostrativo", "nascita": "12/04/1948", "cf": "DMSGUO48D12X000Z"}


class Foglio:
    """Scrive righe dall'alto verso il basso, con colonne a posizioni fisse."""

    def __init__(self, percorso, font="Helvetica"):
        self.c = canvas.Canvas(percorso, pagesize=A4, invariant=1)  # stessi byte a ogni generazione
        self.font = font
        self.y = 280 * mm

    def nome_font(self, grassetto):
        if self.font == "Times":
            return "Times-Bold" if grassetto else "Times-Roman"
        return self.font + ("-Bold" if grassetto else "")

    def riga(self, testo, x=18, dim=10, grassetto=False, passo=5.2):
        if self.y < 20 * mm:
            self.c.showPage()
            self.y = 280 * mm
        self.c.setFont(self.nome_font(grassetto), dim)
        self.c.drawString(x * mm, self.y, testo)
        self.y -= passo * mm

    def colonne(self, valori, xs, dim=9.5, grassetto=False):
        if self.y < 20 * mm:
            self.c.showPage()
            self.y = 280 * mm
        self.c.setFont(self.nome_font(grassetto), dim)
        for v, x in zip(valori, xs):
            self.c.drawString(x * mm, self.y, v)
        self.y -= 5 * mm

    def spazio(self, n=1):
        self.y -= n * 4 * mm

    def fine(self):
        self.c.save()


def num(x, virgola):
    s = ("%g" % x) if isinstance(x, (int, float)) else x
    return s.replace(".", ",") if virgola else s


def rif(v, virgola):
    lo, hi = v.get("min"), v.get("max")
    if lo is not None and hi is not None:
        return f"{num(lo, virgola)} - {num(hi, virgola)}"
    if hi is not None:
        return f"< {num(hi, virgola)}"
    if lo is not None:
        return f"> {num(lo, virgola)}"
    return v.get("rif_testo", "")


# --------------------------------------------------------------------- laboratorio

def referto_lab(percorso, d):
    f = Foglio(percorso, d.get("font", "Helvetica"))
    for r in d["intestazione"]:
        f.riga(r, dim=11 if r == d["intestazione"][0] else 9, grassetto=r == d["intestazione"][0])
    f.spazio()
    f.riga(f"Paziente: {PAZIENTE['nome'].upper()}    Nato il: {PAZIENTE['nascita']}    C.F.: {PAZIENTE['cf']}", dim=9)
    for r in d["date_righe"]:
        f.riga(r, dim=9)
    if d.get("rettifica"):
        f.riga(d["rettifica"], dim=10, grassetto=True)
    f.spazio()
    xs = d["colonne_x"]
    if d.get("titoli"):
        f.colonne(d["titoli"], xs, grassetto=True)
    virgola = d.get("virgola", False)
    for sez, righe in d["sezioni"]:
        f.spazio(0.5)
        f.riga(sez, dim=9.5, grassetto=True)
        for v in righe:
            val = v["testo"] if "testo" in v else num(v["valore"], virgola)
            if v.get("segno"):
                val = val + " " + v["segno"]
            if d.get("unita_incollata") and v.get("um") and "testo" not in v:
                val = f"{num(v['valore'], virgola)} {v['um']}" + (" " + v["segno"] if v.get("segno") else "")
            celle = {"nome": v["stampa"], "valore": val, "um": v.get("um", ""), "rif": rif(v, virgola), "metodo": v.get("metodo", "")}
            f.colonne([celle[k] for k in d["ordine"]], xs)
    f.spazio(2)
    for r in d["firma"]:
        f.riga(r, dim=9)
    f.fine()


# --------------------------------------------------------------- testo libero

def lettera(percorso, d):
    f = Foglio(percorso, d.get("font", "Helvetica"))
    for i, r in enumerate(d["intestazione"]):
        f.riga(r, dim=11 if i == 0 else 9, grassetto=i == 0)
    f.spazio()
    f.riga(d["titolo"], dim=12, grassetto=True)
    f.riga(f"Sig. {PAZIENTE['nome']}, nato il {PAZIENTE['nascita']}", dim=9.5)
    for r in d.get("date_righe", []):
        f.riga(r, dim=9.5)
    f.spazio()
    for titolo, corpo in d["sezioni"]:
        if titolo:
            f.riga(titolo, dim=10, grassetto=True)
        for r in corpo:
            f.riga(r, dim=9.5)
        f.spazio(0.6)
    f.spazio()
    for r in d["firma"]:
        f.riga(r, dim=9.5)
    f.fine()


# --------------------------------------------------------------------- ricette

def ricetta(percorso, d):
    """Promemoria della ricetta elettronica SSN: etichette piccole sopra i valori, a riquadri."""
    f = Foglio(percorso, d.get("font", "Helvetica"))
    f.riga("SERVIZIO SANITARIO NAZIONALE", dim=11, grassetto=True)
    f.riga(d["regione"] + " - RICETTA ELETTRONICA - PROMEMORIA PER L'ASSISTITO", dim=9)
    f.spazio(0.5)
    if d.get("in_linea"):
        for r in d["righe"]:
            f.riga(r, dim=9.5)
    else:
        for etichette, valori, xs in d["blocchi"]:
            f.colonne(etichette, xs, dim=7)
            f.colonne(valori, xs, dim=10)
            f.spazio(0.4)
    f.spazio(0.5)
    f.colonne(["PRESCRIZIONE", "QTA", "NOTA"], [18, 160, 175], dim=7)
    for codice, desc, qta in d["prestazioni"]:
        f.colonne([f"{codice} {desc}", str(qta), ""], [18, 160, 175], dim=9.5)
    f.spazio()
    for r in d["piede"]:
        f.riga(r, dim=9)
    f.fine()


# ------------------------------------------------------------------- documenti

def V(stampa, voce, valore=None, um="", mn=None, mx=None, testo=None, segno="", metodo="", rif_testo=""):
    v = {"stampa": stampa, "voce": voce, "um": um, "min": mn, "max": mx, "segno": segno, "metodo": metodo, "rif_testo": rif_testo}
    if testo is not None:
        v["testo"] = testo
    else:
        v["valore"] = valore
    return v


LAB_A_SEZIONI = [
    ("EMOCROMO", [
        V("Globuli bianchi (WBC)", "leucociti", 6.8, "10^3/uL", 4, 10),
        V("Globuli rossi (RBC)", "eritrociti", 4.52, "10^6/uL", 4.2, 5.8),
        V("Emoglobina", "emoglobina", 13.1, "g/dL", 13, 17),
        V("Ematocrito", "ematocrito", 39.8, "%", 40, 52, segno="*"),
        V("Piastrine", "piastrine", 231, "10^3/uL", 150, 400),
        V("Neutrofili %", "neutrofili_pct", 61.2, "%", 40, 75),
        V("Linfociti %", "linfociti_pct", 28.4, "%", 20, 45),
    ]),
    ("CHIMICA CLINICA", [
        V("Glucosio", "glicemia", 112, "mg/dL", 70, 100, segno="*"),
        V("Creatinina", "creatinina", 1.08, "mg/dL", 0.7, 1.2),
        V("Colesterolo totale", "colesterolo_totale", 214, "mg/dL", mx=200, segno="*"),
        V("Colesterolo HDL", "hdl", 46, "mg/dL", mn=40),
        V("Colesterolo LDL (calcolato)", "ldl", 139, "mg/dL", mx=115, segno="*"),
        V("Trigliceridi", "trigliceridi", 145, "mg/dL", mx=150),
        V("AST (GOT)", "ast", 24, "U/L", mx=40),
        V("ALT (GPT)", "alt", 31, "U/L", mx=41),
        V("Gamma GT", "ggt", 38, "U/L", 8, 61),
        V("TSH", "tsh", 2.1, "mUI/L", 0.27, 4.2),
    ]),
    ("URINE - ESAME CHIMICO", [
        V("Proteine", "proteine_urine", testo="Negativo", um="mg/dL", rif_testo="Negativo"),
        V("Glucosio", None, testo="Negativo", um="mg/dL", rif_testo="Negativo"),
    ]),
]

LAB_C_SEZIONI = [
    ("BIOCHIMICA", [
        V("GLICEMIA", "glicemia", 95, "mg/dL", 70, 100),
        V("CREATININA", "creatinina", 0.92, "mg/dL", 0.6, 1.3),
        V("SODIO", "sodio", 140, "mmol/L", 135, 145),
        V("POTASSIO", "potassio", 4.3, "mmol/L", 3.5, 5.1),
        V("FERRITINA", "ferritina", 85, "ng/mL", 30, 400),
        V("VITAMINA D 25-OH", "vitamina_d", 18, "ng/mL", 30, 100, segno="L"),
    ]),
    ("EMATOLOGIA", [
        V("EMOGLOBINA", "emoglobina", 14.2, "g/dL", 13, 17),
        V("PIASTRINE", "piastrine", 245, "10^3/uL", 150, 400),
    ]),
]

LAB_D_SEZIONI = [
    ("Chimica clinica", [
        V("Glucosio a digiuno", "glicemia", 104, "mg/dL", 70, 100, segno="H"),
        V("Colesterolo totale", "colesterolo_totale", 188, "mg/dL", mx=200),
        V("Trigliceridi", "trigliceridi", 120, "mg/dL", mx=150),
        V("PSA totale", "psa", 1.4, "ng/mL", mx=4),
        V("TSH", "tsh", 1.8, "mUI/L", 0.27, 4.2),
    ]),
]

LAB_B_SEZIONI = [
    ("Ematologia", [
        V("B-Emoglobina", "emoglobina", 12.7, "g/dl", 13.5, 17.5, segno="L"),
        V("B-Leucociti", "leucociti", 7.9, "x10^9/L", 4, 11),
        V("B-Piastrine", "piastrine", 198, "x10^9/L", 150, 450),
        V("Neutrofili #", "neutrofili_n", 4.9, "x10^9/L", 2, 7.5),
        V("VES", "ves", 22, "mm/h", mx=20, segno="H"),
    ]),
    ("Chimica", [
        V("S-Glucosio", "glicemia", 96, "mg/dl", 70, 100),
        V("Emoglobina glicata HbA1c", "hba1c_ifcc", 49, "mmol/mol", mx=42, segno="H"),
        V("S-Creatinina", "creatinina", 1.31, "mg/dl", 0.67, 1.17, segno="H"),
        V("eGFR (CKD-EPI)", "egfr", 54, "mL/min/1.73m2", mn=60, segno="L"),
        V("S-Potassio", "potassio", 4.6, "mmol/l", 3.5, 5.1),
        V("S-Sodio", "sodio", 139, "mmol/l", 136, 145),
        V("Bilirubina totale", "bilirubina_totale", 0.8, "mg/dl", 0.3, 1.2),
        V("Bilirubina diretta", "bilirubina_diretta", 0.2, "mg/dl", mx=0.3),
        V("Ferritina", "ferritina", 85, "ng/ml", 30, 400),
        V("Vitamina D (25-OH)", "vitamina_d", 18, "ng/ml", 30, 100, segno="L"),
        V("PSA totale", "psa", 1.9, "ng/ml", mx=4),
        V("Proteina C reattiva", "pcr", "<0.5", "mg/l", mx=5),
    ]),
    ("Urine", [
        V("U-Proteine", "proteine_urine", testo="Tracce", rif_testo="Assenti"),
        V("Microalbuminuria", "microalbuminuria", 41, "mg/l", mx=20, segno="H"),
        V("Creatinina urinaria", "creatinina_urine", 96, "mg/dl"),
    ]),
]


def documenti():
    lab_a = dict(
        intestazione=["LABORATORIO ANALISI AURORA S.r.l.", "Via dei Tigli 14 - 20100 Milano (MI) - Tel. 02 0000000",
                      "Direttore Sanitario: Dott. Paolo Neri"],
        date_righe=["Data prelievo: 03/11/2026    Data refertazione: 04/11/2026", "N. accettazione: 2026-118934"],
        titoli=["ESAME", "RISULTATO", "U.M.", "VALORI DI RIFERIMENTO"], ordine=["nome", "valore", "um", "rif"],
        colonne_x=[18, 92, 122, 150], sezioni=LAB_A_SEZIONI,
        firma=["Referto validato elettronicamente da Dott.ssa Sara Galli", "Milano, 04/11/2026"],
    )
    lab_a_rett = json.loads(json.dumps(lab_a))
    lab_a_rett["rettifica"] = "REFERTO RETTIFICATO - sostituisce il referto del 04/11/2026"
    lab_a_rett["date_righe"] = ["Data prelievo: 03/11/2026    Data refertazione: 06/11/2026", "N. accettazione: 2026-118934"]
    lab_a_rett["sezioni"][1][1][1] = V("Creatinina", "creatinina", 1.18, "mg/dL", 0.7, 1.2)
    lab_a_rett["firma"] = ["Referto validato elettronicamente da Dott.ssa Sara Galli", "Milano, 06/11/2026"]

    lab_b = dict(
        font="Times",
        intestazione=["Poliambulatorio Nord - Laboratorio di Patologia Clinica", "ASST Valle Immaginaria - Presidio di Borgo Alto",
                      "Responsabile: Dr.ssa Chiara Fontana"],
        date_righe=["Data e ora prelievo 15.11.2026 08:12        Data stampa 16.11.2026", "Richiesta n. 7781203"],
        titoli=["Analisi", "Esito", "Intervallo", "Unità", "Metodo"], ordine=["nome", "valore", "rif", "um", "metodo"],
        colonne_x=[15, 85, 108, 140, 165], virgola=True, sezioni=LAB_B_SEZIONI,
        firma=["Il Dirigente Medico", "Dr. Giorgio Sala"],
    )

    visita_cardio = dict(
        intestazione=["OSPEDALE CIVILE SAN LORENZO", "U.O. di Cardiologia - Ambulatorio di Cardiologia", "Viale della Salute 3, Pianura (PN)"],
        titolo="VISITA CARDIOLOGICA", date_righe=["Data visita: 12/10/2026"],
        sezioni=[
            ("Motivo della visita", ["Controllo per ipertensione arteriosa nota da 2018."]),
            ("Esame obiettivo", ["PA 135/85 mmHg, FC 72 bpm ritmica. Toni validi, pause libere.", "Non edemi declivi."]),
            ("ECG", ["Ritmo sinusale, FC 70 bpm. Non alterazioni della ripolarizzazione."]),
            ("Conclusioni", ["Ipertensione arteriosa in buon compenso.", "Dislipidemia.", "Non segni di scompenso cardiaco."]),
            ("Terapia consigliata", ["Ramipril 5 mg 1 cp al mattino", "Atorvastatina 20 mg 1 cp la sera"]),
            ("Si consiglia", ["Controllo cardiologico tra 6 mesi con ecocardiogramma.", "Esami ematici (profilo lipidico, creatinina) tra 3 mesi."]),
        ],
        firma=["Il Cardiologo", "Dott. Marco Bianchi"],
        atteso=dict(tipo_doc="referto", tipo_evento="visita", data="2026-10-12", disciplina="Cardiologia",
                    valori=[{"stampa": "PA", "voce": "pressione_sistolica", "valore": 135, "um": "mmHg", "min": None, "max": None},
                            {"stampa": "PA", "voce": "pressione_diastolica", "valore": 85, "um": "mmHg", "min": None, "max": None},
                            {"stampa": "FC", "voce": "frequenza_cardiaca", "valore": 72, "um": "bpm", "min": None, "max": None}],
                    struttura="Ospedale Civile San Lorenzo", medico="Marco Bianchi",
                    diagnosi=[{"nome": "Ipertensione arteriosa", "certezza": "certo"}, {"nome": "Dislipidemia", "certezza": "certo"}],
                    farmaci=[{"nome": "Ramipril", "dose": "5 mg"}, {"nome": "Atorvastatina", "dose": "20 mg"}],
                    controlli=[{"tipo": "visita", "entro": "2027-04-12"}, {"tipo": "esame", "entro": "2027-04-12"}, {"tipo": "esame", "entro": "2027-01-12"}]),
    )
    eco = dict(
        intestazione=["CENTRO DIAGNOSTICO MEDICO DELTA", "Servizio di Diagnostica per Immagini", "Corso Roma 120, Pianura"],
        titolo="ECOGRAFIA ADDOME COMPLETO", date_righe=["Data esame: 20/09/2026"],
        sezioni=[
            ("Quesito clinico", ["Ipertransaminasemia lieve."]),
            ("Descrizione", ["Fegato di dimensioni nei limiti, ecostruttura diffusamente iperecogena come da steatosi.",
                             "Colecisti alitiasica. Vie biliari non dilatate. Pancreas nei limiti per quanto esplorabile.",
                             "Reni in sede, di normali dimensioni, senza dilatazione delle cavita' calicopieliche."]),
            ("Conclusioni", ["Steatosi epatica di grado lieve.", "Non lesioni focali epatiche."]),
        ],
        firma=["Il Medico Radiologo", "Dott. Luca Ferri"],
        atteso=dict(tipo_doc="referto", tipo_evento="imaging", data="2026-09-20", disciplina="Radiologia",
                    struttura="Centro Diagnostico Medico Delta", medico="Luca Ferri",
                    diagnosi=[{"nome": "Steatosi epatica di grado lieve", "certezza": "certo"}], farmaci=[], controlli=[]),
    )
    dimissione = dict(
        intestazione=["AZIENDA OSPEDALIERA DI BORGO ALTO", "Struttura Complessa di Medicina Interna", "Direttore: Prof. Enrico Valli"],
        titolo="LETTERA DI DIMISSIONE", date_righe=["Ricoverato dal 02/08/2026 al 09/08/2026"],
        sezioni=[
            ("Motivo del ricovero", ["Febbre e tosse produttiva da 4 giorni."]),
            ("Decorso", ["Il paziente e' stato trattato con terapia antibiotica endovenosa con progressivo miglioramento clinico.",
                         "Esami all'ingresso: PCR 86 mg/L, leucociti 14.200/uL."]),
            ("Diagnosi di dimissione", ["Polmonite comunitaria lobare inferiore destra.", "Diabete mellito tipo 2."]),
            ("Terapia alla dimissione", ["Amoxicillina/acido clavulanico 875/125 mg 1 cp x 2/die per 5 giorni",
                                         "Metformina 500 mg 1 cp x 2/die ai pasti"]),
            ("Controlli", ["RX torace di controllo tra 4 settimane.", "Visita diabetologica entro 2 mesi."]),
        ],
        firma=["Il Medico di reparto", "Dott.ssa Giulia Russo"],
        atteso=dict(tipo_doc="lettera_dimissione", tipo_evento="visita", data="2026-08-09", disciplina="Medicina interna",
                    struttura="Azienda Ospedaliera di Borgo Alto", medico="Giulia Russo",
                    diagnosi=[{"nome": "Polmonite comunitaria lobare inferiore destra", "certezza": "certo"}, {"nome": "Diabete mellito tipo 2", "certezza": "certo"}],
                    farmaci=[{"nome": "Amoxicillina/acido clavulanico", "dose": "875/125 mg"}, {"nome": "Metformina", "dose": "500 mg"}],
                    controlli=[{"tipo": "imaging", "entro": "2026-09-06"}, {"tipo": "visita", "entro": "2026-10-09"}]),
    )

    # ----- validazione: altre strutture, altre parole
    neuro = dict(
        font="Times",
        intestazione=["Casa di Cura Villa Serena", "Ambulatorio di Neurologia", "Via del Lago 8, Collina"],
        titolo="Consulenza neurologica", date_righe=["Collina, 5 dicembre 2026"],
        sezioni=[
            ("Anamnesi", ["Parestesie ai piedi da alcuni mesi, peggiorate di notte. Diabete noto."]),
            ("Obiettivita'", ["Riflessi achillei ridotti bilateralmente. Forza conservata."]),
            ("Diagnosi", ["Sospetta polineuropatia sensitiva distale (da confermare con EMG)."]),
            ("Terapia", ["Prosegue terapia in atto.", "Pregabalin 75 mg 1 cp la sera."]),
            ("Programma", ["Elettromiografia arti inferiori entro 60 giorni.", "Rivalutazione neurologica con esito."]),
        ],
        firma=["Dott.ssa Anna Moretti", "Specialista in Neurologia"],
        atteso=dict(tipo_doc="referto", tipo_evento="visita", data="2026-12-05", disciplina="Neurologia",
                    struttura="Casa di Cura Villa Serena", medico="Anna Moretti",
                    diagnosi=[{"nome": "Polineuropatia sensitiva distale", "certezza": "da_confermare"}],
                    farmaci=[{"nome": "Pregabalin", "dose": "75 mg"}],
                    controlli=[{"tipo": "esame", "entro": "2027-02-03"}, {"tipo": "visita", "entro": None}]),
    )
    rx = dict(
        intestazione=["OSPEDALE CIVILE SAN LORENZO", "S.C. Radiologia", "Viale della Salute 3, Pianura (PN)"],
        titolo="RX TORACE (2 proiezioni)", date_righe=["Esame eseguito il 02/09/2026 alle ore 10:35", "Accettazione n. RX-2026-55120"],
        sezioni=[
            ("Referto", ["Non addensamenti parenchimali in atto.", "Esiti fibrotici basali a destra.",
                         "Seni costo-frenici liberi. Ombra cardiaca nei limiti."]),
        ],
        firma=["Medico Radiologo: Dr. Fabio Conti"],
        atteso=dict(tipo_doc="referto", tipo_evento="imaging", data="2026-09-02", disciplina="Radiologia",
                    struttura="Ospedale Civile San Lorenzo", medico="Fabio Conti",
                    diagnosi=[{"nome": "Esiti fibrotici basali a destra", "certezza": "certo"}], farmaci=[], controlli=[]),
    )
    ps = dict(
        intestazione=["ASST VALLE IMMAGINARIA", "Pronto Soccorso - Presidio di Borgo Alto"],
        titolo="VERBALE DI PRONTO SOCCORSO", date_righe=["Data accesso 14/07/2026 ore 22:40", "Codice di dimissione: verde"],
        sezioni=[
            ("Anamnesi", ["Distorsione della caviglia sinistra durante attivita' sportiva."]),
            ("Accertamenti", ["RX caviglia sinistra: non lesioni ossee traumatiche in atto."]),
            ("Diagnosi", ["Trauma distorsivo caviglia sinistra."]),
            ("Terapia", ["Paracetamolo 1000 mg al bisogno, massimo 3 volte al giorno", "Ghiaccio e riposo"]),
            ("Indicazioni", ["Controllo ortopedico tra 10 giorni se persiste il dolore."]),
        ],
        firma=["Il medico di Pronto Soccorso", "Dr. Stefano Marino"],
        atteso=dict(tipo_doc="referto", tipo_evento="visita", data="2026-07-14", disciplina="Pronto soccorso",
                    struttura="ASST Valle Immaginaria", medico="Stefano Marino",
                    diagnosi=[{"nome": "Trauma distorsivo caviglia sinistra", "certezza": "certo"}],
                    farmaci=[{"nome": "Paracetamolo", "dose": "1000 mg"}],
                    controlli=[{"tipo": "visita", "entro": "2026-07-24"}]),
    )

    def atteso_lab(d, data, struttura, medico, tipo_ev="esame"):
        valori = []
        for sez, righe in d["sezioni"]:
            for v in righe:
                x = {"stampa": v["stampa"], "sezione": sez, "voce": v["voce"], "um": v["um"], "min": v["min"], "max": v["max"]}
                if "testo" in v:
                    x["testo"] = v["testo"]
                elif isinstance(v["valore"], str):
                    x["testo"] = num(v["valore"], d.get("virgola", False))
                else:
                    x["valore"] = v["valore"]
                valori.append(x)
        return dict(tipo_doc="referto", tipo_evento=tipo_ev, data=data, disciplina="Laboratorio", struttura=struttura,
                    medico=medico, valori=valori, diagnosi=[], farmaci=[], controlli=[])

    lab_c = dict(
        intestazione=["CENTRO ANALISI COLLINA", "Via del Belvedere 9 - Collina (CL)"],
        date_righe=["Prelievo del 20/11/2026"], titoli=None, unita_incollata=True,
        ordine=["nome", "valore", "rif"], colonne_x=[18, 90, 140], virgola=True, sezioni=LAB_C_SEZIONI,
        firma=["Il Biologo responsabile", "Dott. Marco Ferri"],
    )
    lab_c["atteso"] = atteso_lab(lab_c, "2026-11-20", "Centro Analisi Collina", "Marco Ferri")
    lab_d = dict(
        intestazione=["Laboratorio Analisi Mediche Valverde", "Via Roma 1 - Valverde"],
        date_righe=["Data accettazione: 25/11/2026"],
        titoli=["Prestazione", "Risultato", "Unità di misura", "Intervalli di riferimento"], ordine=["nome", "valore", "um", "rif"],
        colonne_x=[18, 90, 118, 152], sezioni=LAB_D_SEZIONI,
        firma=["Firmato digitalmente da Dott.ssa Elena Riva"],
    )
    lab_d["atteso"] = atteso_lab(lab_d, "2026-11-25", "Laboratorio Analisi Mediche Valverde", "Elena Riva")
    lab_a["atteso"] = atteso_lab(lab_a, "2026-11-03", "Laboratorio Analisi Aurora S.r.l.", "Sara Galli")
    lab_a_rett["atteso"] = {**atteso_lab(lab_a_rett, "2026-11-03", "Laboratorio Analisi Aurora S.r.l.", "Sara Galli"), "rettifica": True}
    lab_b["atteso"] = atteso_lab(lab_b, "2026-11-15", "Poliambulatorio Nord - Laboratorio di Patologia Clinica", "Giorgio Sala")

    ric_eco = dict(
        regione="REGIONE IMMAGINARIA",
        blocchi=[
            (["COGNOME E NOME / INIZIALI DELL'ASSISTITO", "CODICE FISCALE"], ["DIMOSTRATIVO UGO", PAZIENTE["cf"]], [18, 120]),
            (["INDIRIZZO", "CAP", "CITTA'", "PROV"], ["VIA DELLE PROVE 1", "00000", "PIANURA", "PN"], [18, 100, 120, 170]),
            (["ESENZIONE", "SIGLA PROVINCIA", "CODICE ASL", "DISPOSIZIONI REGIONALI"], ["048", "PN", "201", ""], [18, 60, 100, 140]),
            (["TIPOLOGIA PRESCRIZIONE (S,H)", "ALTRO", "PRIORITA' DELLA PRESCRIZIONE (U,B,D,P)"], ["", "", "D"], [18, 80, 120]),
            (["CODICE NRE"], ["1200A4012345678"], [18]),
        ],
        prestazioni=[("88.74.1", "ECOGRAFIA DELL'ADDOME SUPERIORE", 1)],
        piede=["QUESITO DIAGNOSTICO: CONTROLLO STEATOSI EPATICA", "TIPO RICETTA: ASSISTITO SSN",
               "DATA: 02/12/2026", "COGNOME E NOME DEL MEDICO: ROSSI LUCIA", "CODICE FISCALE DEL MEDICO: RSSLCU70A41X000A"],
        atteso=dict(tipo_doc="impegnativa", tipo_evento="nota", data="2026-12-02", disciplina="", struttura="", medico="Lucia Rossi",
                    nre="1200A4012345678", priorita="D", esenzione="048", quesito="Controllo steatosi epatica",
                    prestazioni=[{"codice": "88.74.1", "tipo": "imaging", "descrizione": "Ecografia dell'addome superiore"}],
                    diagnosi=[], farmaci=[], controlli=[{"tipo": "imaging", "entro": "2027-01-31"}]),
    )
    ric_visita = dict(
        font="Times", regione="REGIONE DI PROVA", in_linea=True,
        righe=[f"Assistito: DIMOSTRATIVO UGO    Codice fiscale: {PAZIENTE['cf']}", "Esenzione: NON ESENTE",
               "Classe di priorita': B    NRE: 0300A 7712345678", "Quesito diagnostico: dolore toracico atipico, da valutare"],
        prestazioni=[("89.7", "VISITA CARDIOLOGICA", 1), ("89.52", "ELETTROCARDIOGRAMMA", 1)],
        piede=["Data compilazione 10.12.2026", "Medico prescrittore: Dott. Paolo Verdi"],
        atteso=dict(tipo_doc="impegnativa", tipo_evento="nota", data="2026-12-10", disciplina="", struttura="", medico="Paolo Verdi",
                    nre="0300A7712345678", priorita="B", esenzione="", quesito="Dolore toracico atipico, da valutare",
                    prestazioni=[{"codice": "89.7", "tipo": "visita", "descrizione": "Visita cardiologica"}, {"codice": "89.52", "tipo": "esame", "descrizione": "Elettrocardiogramma"}],
                    diagnosi=[], farmaci=[], controlli=[{"tipo": "visita", "entro": "2026-12-20"}, {"tipo": "esame", "entro": "2026-12-20"}]),
    )

    return {
        "sviluppo": {"ricetta_ecografia": ("ricetta", ric_eco), "lab_aurora": ("lab", lab_a), "lab_aurora_rettifica": ("lab", lab_a_rett), "visita_cardiologica": ("lettera", visita_cardio),
                     "ecografia_addome": ("lettera", eco), "dimissione_medicina": ("lettera", dimissione),
                     "lab_intervalli": ("lab", lab_d)},
        "validazione": {"ricetta_visita": ("ricetta", ric_visita), "lab_poliambulatorio": ("lab", lab_b), "neurologia": ("lettera", neuro), "rx_torace": ("lettera", rx),
                        "pronto_soccorso": ("lettera", ps), "lab_senza_titoli": ("lab", lab_c)},
    }


def scansione(pdf, png, pdf_scan, seme):
    """Stampa, scansiona: 150 dpi, grigi, rotazione lieve, rumore. Solo la prima pagina per l'immagine."""
    r = random.Random(seme)
    base = pdf[:-4] + "_tmp"
    subprocess.run(["pdftoppm", "-r", "150", "-gray", "-png", pdf, base], check=True)
    pagine = sorted(p for p in os.listdir(os.path.dirname(pdf)) if p.startswith(os.path.basename(base)))
    immagini = []
    for i, p in enumerate(pagine):
        src = os.path.join(os.path.dirname(pdf), p)
        dst = png if i == 0 else png[:-4] + f"_p{i + 1}.png"
        subprocess.run(["convert", src, "-rotate", "%.2f" % r.uniform(-1.2, 1.2), "-background", "white",
                        "-attenuate", "0.35", "+noise", "Gaussian", "-blur", "0x0.6", "-level", "8%,92%", dst], check=True)
        os.remove(src)
        immagini.append(dst)
    subprocess.run(["convert", *immagini, pdf_scan], check=True)


if __name__ == "__main__":
    solo = set(sys.argv[1:])  # nomi da rigenerare; senza: tutti
    for insieme, docs in documenti().items():
        cartella = os.path.join(QUI, "corpus", insieme)
        os.makedirs(cartella, exist_ok=True)
        for i, (nome, (genere, d)) in enumerate(docs.items()):
            if solo and nome not in solo:
                continue
            pdf = os.path.join(cartella, nome + ".pdf")
            {"lab": referto_lab, "lettera": lettera, "ricetta": ricetta}[genere](pdf, d)
            scansione(pdf, os.path.join(cartella, nome + "_scansione.png"), os.path.join(cartella, nome + "_scansione.pdf"), seme=zlib.crc32(nome.encode()) + i)
            atteso = {**d["atteso"], "paziente": PAZIENTE["nome"], "sha256_pdf": hashlib.sha256(open(pdf, "rb").read()).hexdigest()}
            atteso.setdefault("valori", [])
            json.dump(atteso, open(os.path.join(cartella, nome + ".atteso.json"), "w"), ensure_ascii=False, indent=1)
            print(insieme, nome)
