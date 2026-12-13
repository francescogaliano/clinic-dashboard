/* Ogni caso qui sotto e' un errore realmente successo (docs/03-DECISIONI).
   Il database deve rifiutarli tutti. Uso: node scripts/prova-vincoli.mjs */
import { databaseVuoto, conSpazio } from './schema.mjs';
const db = databaseVuoto();
conSpazio(db);
const T = "'2026-10-15T00:00:00Z'";
db.exec(`INSERT INTO persone(id,spazio_id,nome,creato,modificato) VALUES('p','s_prova','Prova',${T},${T});
  INSERT INTO aree(persona_id,id,nome) VALUES('p','cardio','Cuore');
  INSERT INTO analiti(id,persona_id,nome,area_id,tipo) VALUES('a1','p','LDL','cardio','numero');
  INSERT INTO eventi(id,persona_id,data,tipo) VALUES('e1','p','2026-09-03','visita');
  INSERT INTO farmaci(id,persona_id,nome) VALUES('f1','p','Crestor');
  INSERT INTO farmaci_fasi(id,farmaco_id,dal) VALUES('fa1','f1','2026-09-03');`);
const casi = [
  ['impegno con data presa E finestra indicativa', "INSERT INTO scadenze(id,persona_id,tit,data,entro) VALUES('s1','p','x','2026-11-01','2026-12-01')"],
  ['due scalini di dose con la stessa data', "INSERT INTO farmaci_fasi(id,farmaco_id,dal) VALUES('fa2','f1','2026-09-03')"],
  ['due parametri con lo stesso nome', "INSERT INTO analiti(id,persona_id,nome,area_id,tipo) VALUES('a2','p','LDL','cardio','numero')"],
  ['misura senza valore ne esito', "INSERT INTO misure(id,persona_id,data,analita_id) VALUES('m1','p','2026-09-03','a1')"],
  ['misura su parametro inesistente', "INSERT INTO misure(id,persona_id,data,analita_id,valore) VALUES('m2','p','2026-09-03','zzz',1)"],
  ['data scritta male', "INSERT INTO eventi(id,persona_id,data,tipo) VALUES('e2','p','3/9/2026','visita')"],
  ['area che non esiste', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr','p','x','boh')"],
  ['allegato attaccato a due cose insieme', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s2','p','x'); INSERT INTO allegati(id,persona_id,evento_id,scadenza_id) VALUES('al','p','e1','s2')"],
  ['passaggio di tipo inventato', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s3','p','x'); INSERT INTO passaggi(id,persona_id,scadenza_id,chiave) VALUES('pa1','p','s3','telefonata')"],
  ['passaggio «altro» senza nome', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s4','p','x'); INSERT INTO passaggi(id,persona_id,scadenza_id,chiave) VALUES('pa2','p','s4','altro')"],
  ['passaggio non fatto con una data', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s5','p','x'); INSERT INTO passaggi(id,persona_id,scadenza_id,chiave,stato,fatto_il) VALUES('pa3','p','s5','referto','saltato','2026-12-10')"],
  ['due prenotazioni nello stesso impegno', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s6','p','x'); INSERT INTO passaggi(id,persona_id,scadenza_id,chiave) VALUES('pa4','p','s6','prenotazione'); INSERT INTO passaggi(id,persona_id,scadenza_id,chiave) VALUES('pa5','p','s6','prenotazione')"],
  ['priorita\' inventata', "INSERT INTO scadenze(id,persona_id,tit,priorita) VALUES('s7','p','x','Z')"],
  ['canale inventato', "INSERT INTO scadenze(id,persona_id,tit,canale) VALUES('s8','p','x','convenzionato')"],
  ['cancellare un parametro che ha misure', "INSERT INTO misure(id,persona_id,data,analita_id,valore) VALUES('m3','p','2026-09-03','a1',112); DELETE FROM analiti WHERE id='a1'"],
  ['persona senza spazio', `INSERT INTO persone(id,nome,creato,modificato) VALUES('p2','X',${T},${T})`],
  ['persona in uno spazio inesistente', `INSERT INTO persone(id,spazio_id,nome,creato,modificato) VALUES('p3','boh','X',${T},${T})`],
  ['base giuridica inventata', `INSERT INTO persone(id,spazio_id,nome,base_giuridica,creato,modificato) VALUES('p4','s_prova','X','perche_si',${T},${T})`],
  ['email utente con maiuscole (doppioni nascosti)', `INSERT INTO utenti(id,email,creato) VALUES('u2','Mario@Esempio.it',${T})`],
  ['due utenti con la stessa email', `INSERT INTO utenti(id,email,creato) VALUES('u3','u_prova@esempio.it',${T})`],
  ['ruolo inventato in uno spazio', `INSERT INTO utenti(id,email,creato) VALUES('u4','x@esempio.it',${T}); INSERT INTO membri(spazio_id,utente_id,ruolo,aggiunto) VALUES('s_prova','u4','capo',${T})`],
  ['invito come titolare', `INSERT INTO inviti(id,spazio_id,email,ruolo,token_hash,creato,creato_da,scade) VALUES('i1','s_prova','y@esempio.it','titolare','h1',${T},'u_prova',${T})`],
  ['consenso di tipo inventato', `INSERT INTO consensi(id,utente_id,tipo,versione_documento,dato) VALUES('c1','u_prova','tutto','v1',${T})`],
  ['chiamata AI senza consenso', `INSERT INTO chiamate_ai(id,quando,utente_id,spazio_id,consenso_id,fornitore,modello,scopo,byte_inviati,pseudonimizzato,esito) VALUES('a1',${T},'u_prova','s_prova','manca','x','y','estrazione_referto',10,1,'ok')`],
  ['chiamata AI per interpretare', `INSERT INTO consensi(id,utente_id,tipo,versione_documento,dato) VALUES('c2','u_prova','ai_estrazione','v1',${T}); INSERT INTO chiamate_ai(id,quando,utente_id,spazio_id,consenso_id,fornitore,modello,scopo,byte_inviati,pseudonimizzato,esito) VALUES('a2',${T},'u_prova','s_prova','c2','x','y','diagnosi',10,1,'ok')`],
  ['due parametri sulla stessa voce del catalogo', "UPDATE analiti SET catalogo='ldl' WHERE id='a1'; INSERT INTO analiti(id,persona_id,nome,area_id,tipo,catalogo) VALUES('a4','p','LDL calcolato','cardio','numero','ldl')"],
  ['voce di catalogo scritta male', "INSERT INTO analiti(id,persona_id,nome,area_id,tipo,catalogo) VALUES('a5','p','HDL','cardio','numero','Colesterolo HDL')"],
  ['voce di catalogo vuota', "INSERT INTO analiti(id,persona_id,nome,area_id,tipo,catalogo) VALUES('a6','p','HDL','cardio','numero','')"],
  ['unione con origine non JSON', "INSERT INTO fusioni(id,persona_id,verso_id,origine_id,origine,creato) VALUES('f1','p','a1','x','nome','2026-12-10T10:00:00Z')"],
  ['unione di un parametro con se stesso', "INSERT INTO fusioni(id,persona_id,verso_id,origine_id,origine,creato) VALUES('f2','p','a1','a1','{}','2026-12-10T10:00:00Z')"],
  ['unione annullata prima di essere fatta', "INSERT INTO fusioni(id,persona_id,verso_id,origine_id,origine,creato,annullata) VALUES('f3','p','a1','x','{}','2026-12-10T10:00:00Z','2026-12-09T10:00:00Z')"],
  ['provenienza senza figlio', "INSERT INTO provenienze(persona_id,da_id) VALUES('p','e1')"],
  ['provenienza con due figli', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s11','p','x'); INSERT INTO eventi(id,persona_id,data,tipo) VALUES('e11','p','2026-09-04','esame'); INSERT INTO provenienze(persona_id,da_id,evento_id,scadenza_id) VALUES('p','e1','e11','s11')"],
  ['evento che nasce da se stesso', "INSERT INTO provenienze(persona_id,da_id,evento_id) VALUES('p','e1','e1')"],
  ['stessa provenienza due volte', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s10','p','x'); INSERT INTO provenienze(persona_id,da_id,scadenza_id) VALUES('p','e1','s10'); INSERT INTO provenienze(persona_id,da_id,scadenza_id) VALUES('p','e1','s10')"],
  ['modalita inventata', "UPDATE eventi SET modalita='piccione' WHERE id='e1'"],
  ['richiesta di accesso con data scritta male', "INSERT INTO utenti(id,email,creato) VALUES('u9','x@y.it','2026-12-10T10:00:00Z'); INSERT INTO richieste_accesso(id,persona_id,utente_id,creato) VALUES('r1','p','u9','10/12/2026')"],
  ['parentela inventata', "INSERT INTO parentele(persona_id,utente_id,relazione) VALUES('p','u_prova','cugino di campagna')"],
  ['«sono io» in un verso solo', "INSERT INTO parentele(persona_id,utente_id,relazione,inversa) VALUES('p','u_prova','io','figlia')"],
  ['due persone che sono «io» per lo stesso utente', `INSERT INTO persone(id,spazio_id,nome,creato,modificato) VALUES('p2','s_prova','Altra',${T},${T}); INSERT INTO parentele(persona_id,utente_id,relazione,inversa) VALUES('p','u_prova','io','io'); INSERT INTO parentele(persona_id,utente_id,relazione,inversa) VALUES('p2','u_prova','io','io')`],
  ['una persona che e\' «io» per due utenti', `INSERT INTO utenti(id,email,creato) VALUES('u8','z@y.it',${T}); INSERT INTO parentele(persona_id,utente_id,relazione,inversa) VALUES('p','u_prova','io','io'); INSERT INTO parentele(persona_id,utente_id,relazione,inversa) VALUES('p','u8','io','io')`],
  ['persona con sesso scritto male', "UPDATE persone SET sesso='maschio' WHERE id='p'"],
  ['parentele di un invito che non sono un oggetto', `INSERT INTO inviti(id,spazio_id,email,ruolo,token_hash,creato,creato_da,scade,parentele) VALUES('i9','s_prova','a@b.it','caregiver','h9',${T},'u_prova',${T},'[1]')`],
  ['richiesta ignorata prima di essere fatta', `INSERT INTO utenti(id,email,creato) VALUES('u7','w@y.it',${T}); INSERT INTO richieste_accesso(id,persona_id,utente_id,creato,ignorata) VALUES('r2','p','u7','2026-12-10T10:00:00Z','2026-12-09T10:00:00Z')`],
  ['sfida di attivazione passkey senza utente', `INSERT INTO sfide_passkey(id,scopo,sfida_hash,creata,scade) VALUES('sf1','registrazione','h','2026-12-10T10:00:00Z','2026-12-10T10:05:00Z')`],
  ['sfida di accesso legata a un utente', `INSERT INTO sfide_passkey(id,scopo,utente_id,sfida_hash,creata,scade) VALUES('sf2','accesso','u_prova','h','2026-12-10T10:00:00Z','2026-12-10T10:05:00Z')`],
  ['impegno fatto E «non si farà»', "INSERT INTO scadenze(id,persona_id,tit,fatto,non_si_fa,non_si_fa_motivo) VALUES('s20','p','x',1,'2026-12-13','non_serve')"],
  ['«non si farà» senza motivo', "INSERT INTO scadenze(id,persona_id,tit,non_si_fa) VALUES('s21','p','x','2026-12-13')"],
  ['motivo di «non si farà» senza il giorno', "INSERT INTO scadenze(id,persona_id,tit,non_si_fa_motivo) VALUES('s22','p','x','deciso')"],
  ['motivo di «non si farà» inventato', "INSERT INTO scadenze(id,persona_id,tit,non_si_fa,non_si_fa_motivo) VALUES('s23','p','x','2026-12-13','pigrizia')"],
  ['«non si farà», poi segnato fatto', "INSERT INTO scadenze(id,persona_id,tit,non_si_fa,non_si_fa_motivo) VALUES('s24','p','x','2026-12-13','deciso'); UPDATE scadenze SET fatto=1 WHERE id='s24'"],
  ['medicina «alcuni giorni» senza i giorni', "INSERT INTO farmaci(id,persona_id,nome,modo) VALUES('fm1','p','X','giorni')"],
  ['medicina con giorni scritti male', "INSERT INTO farmaci(id,persona_id,nome,giorni) VALUES('fm2','p','X','Lun; Mer')"],
  ['medicina mensile senza il giorno del mese', "INSERT INTO farmaci(id,persona_id,nome,modo) VALUES('fm3','p','X','mese')"],
  ['medicina il 32 del mese', "INSERT INTO farmaci(id,persona_id,nome,modo,giorno_mese) VALUES('fm4','p','X','mese',32)"],
  ['medicina «ogni N giorni» senza N', "INSERT INTO farmaci(id,persona_id,nome,modo) VALUES('fm5','p','X','ogni')"],
  ['medicina a cicli senza i giorni di pausa', "INSERT INTO farmaci(id,persona_id,nome,modo,ciclo_si) VALUES('fm6','p','X','ciclo',21)"],
  ['medicina «il giorno dopo» se stessa', "INSERT INTO farmaci(id,persona_id,nome,modo,dopo_id) VALUES('fm7','p','X','dopo','fm7')"],
  ['medicina «una volta sola» senza il giorno', "INSERT INTO farmaci(id,persona_id,nome,modo) VALUES('fm8','p','X','una_volta')"],
  ['medicina al bisogno con un massimo senza «al giorno» o «a settimana»', "INSERT INTO farmaci(id,persona_id,nome,modo,bisogno_max) VALUES('fm9','p','X','bisogno',2)"],
  ['modo di prendere inventato', "INSERT INTO farmaci(id,persona_id,nome,modo) VALUES('fm10','p','X','quando capita')"],
  ['esame con uno scopo inventato', "INSERT INTO eventi(id,persona_id,tipo,tit,data,scopo) VALUES('es1','p','esame','x','2026-12-01','curiosità')"],
  ['motivo «da capire» su un esame che segue una diagnosi', "INSERT INTO eventi(id,persona_id,tipo,tit,data,scopo,scopo_motivo) VALUES('es2','p','esame','x','2026-12-01','segue','capire il nodulo')"],
  ['risposta su un esame che non era «da capire»', "INSERT INTO eventi(id,persona_id,tipo,tit,data,scopo,risposta) VALUES('es3','p','esame','x','2026-12-01','nuovo','trovato')"],
  ['risposta inventata', "INSERT INTO eventi(id,persona_id,tipo,tit,data,scopo,risposta) VALUES('es4','p','esame','x','2026-12-01','capire','forse')"],
  ['esame fatto per capire se stesso', "INSERT INTO eventi(id,persona_id,tipo,tit,data,scopo,scopo_disturbo) VALUES('es5','p','esame','x','2026-12-01','capire','es5')"],
  ['disturbo di un esame che non esiste', "INSERT INTO eventi(id,persona_id,tipo,tit,data,scopo,scopo_disturbo) VALUES('es6','p','esame','x','2026-12-01','capire','e_nessuno')"],
  ['diagnosi con una certezza inventata', "INSERT INTO problemi(id,persona_id,nome,area_id,certezza) VALUES('pr9','p','x','generale','quasi')"],
  ['sfida che scade prima di nascere', `INSERT INTO sfide_passkey(id,scopo,sfida_hash,creata,scade) VALUES('sf3','accesso','h','2026-12-10T10:00:00Z','2026-12-10T09:00:00Z')`],
  ['sfida con scopo inventato', `INSERT INTO sfide_passkey(id,scopo,sfida_hash,creata,scade) VALUES('sf4','prova','h','2026-12-10T10:00:00Z','2026-12-10T10:05:00Z')`],
  ['due dispositivi con lo stesso nome', `INSERT INTO passkey(id,utente_id,chiave_pubblica,nome,creata) VALUES('k1','u_prova','x','iPhone',${T}); INSERT INTO passkey(id,utente_id,chiave_pubblica,nome,creata) VALUES('k2','u_prova','y','iPhone',${T})`],
  ['passkey sincronizzata scritta male', `INSERT INTO passkey(id,utente_id,chiave_pubblica,nome,creata,sincronizzata) VALUES('k3','u_prova','x','Mac',${T},2)`],
  ['percorso con nome vuoto', `INSERT INTO nomi_percorso(radice_id,persona_id,nome,modificato) VALUES('e1','p','   ','2026-12-10T10:00:00Z')`],
  ['percorso con spazi intorno al nome', `INSERT INTO nomi_percorso(radice_id,persona_id,nome,modificato) VALUES('e1','p',' Spalla','2026-12-10T10:00:00Z')`],
  ['nome di un percorso che non esiste', `INSERT INTO nomi_percorso(radice_id,persona_id,nome,modificato) VALUES('e_nessuno','p','Spalla','2026-12-10T10:00:00Z')`],
  ['passaggio sentito in un modo inventato', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s9','p','x'); INSERT INTO passaggi(id,persona_id,scadenza_id,chiave,modalita) VALUES('pa9','p','s9','prenotazione','piccione')"],
  ['passaggio con un medico che non esiste', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s10','p','x'); INSERT INTO passaggi(id,persona_id,scadenza_id,chiave,medico_id) VALUES('pa10','p','s10','prenotazione','m_nessuno')"],
  ['richiesta che chiede un esame a se stesso', "INSERT INTO richieste_valori(persona_id,evento_id,da_id,analita_id) VALUES('p','e1','e1','a1')"],
  ['richiesta di un parametro che non esiste', "INSERT INTO eventi(id,persona_id,tipo,tit,data) VALUES('e9','p','visita','v','2026-09-01'); INSERT INTO richieste_valori(persona_id,evento_id,da_id,analita_id) VALUES('p','e1','e9','a_nessuno')"],
  ['collegamento senza passo di partenza', "INSERT INTO collegamenti(id,persona_id,a_farmaco,creato) VALUES('c1','p','f1','2026-12-10T10:00:00Z')"],
  ['collegamento a due cose insieme', "INSERT INTO collegamenti(id,persona_id,da_evento,a_farmaco,a_scadenza,creato) VALUES('c2','p','e1','f1',NULL,'2026-12-10T10:00:00Z'); INSERT INTO scadenze(id,persona_id,tit) VALUES('s11','p','x'); INSERT INTO collegamenti(id,persona_id,da_evento,a_farmaco,a_scadenza,creato) VALUES('c3','p','e1','f1','s11','2026-12-10T10:00:00Z')"],
  ['due impegni collegati nel verso sbagliato', "INSERT INTO scadenze(id,persona_id,tit) VALUES('sa','p','x'); INSERT INTO scadenze(id,persona_id,tit) VALUES('sb','p','x'); INSERT INTO collegamenti(id,persona_id,da_scadenza,a_scadenza,creato) VALUES('c4','p','sb','sa','2026-12-10T10:00:00Z')"],
  ['stesso collegamento due volte', "INSERT INTO collegamenti(id,persona_id,da_evento,a_farmaco,creato) VALUES('c5','p','e1','f1','2026-12-10T10:00:00Z'); INSERT INTO collegamenti(id,persona_id,da_evento,a_farmaco,creato) VALUES('c6','p','e1','f1','2026-12-10T10:00:00Z')"],
  ['percorso concluso con una data non valida', "INSERT INTO percorsi_conclusi(radice_id,persona_id,concluso) VALUES('e1','p','ieri')"],
  ['percorso concluso su un passo che non esiste', "INSERT INTO percorsi_conclusi(radice_id,persona_id,concluso) VALUES('e_nessuno','p','2026-12-10T10:00:00Z')"],
  ['unione di un percorso con se stesso', "INSERT INTO unioni_percorso(id,persona_id,tronco_id,ramo_id,attacco_id,creato) VALUES('u1','p','e1','e1','e1','2026-12-10T10:00:00Z')"],
  ['unione attaccata a un passo che non esiste', "INSERT INTO eventi(id,persona_id,tipo,tit,data) VALUES('e8','p','visita','v','2026-09-01'); INSERT INTO unioni_percorso(id,persona_id,tronco_id,ramo_id,attacco_id,creato) VALUES('u2','p','e1','e8','e_nessuno','2026-12-10T10:00:00Z')"],
  ['esito con uno stato inventato', "INSERT INTO esiti_evento(evento_id,persona_id,stato,segnato) VALUES('e1','p','forse','2026-12-10T10:00:00Z')"],
  ['esito con una data non valida', "INSERT INTO esiti_evento(evento_id,persona_id,stato,segnato) VALUES('e1','p','ricevuto','ieri')"],
  ['esito di un esame che non esiste', "INSERT INTO esiti_evento(evento_id,persona_id,stato,segnato) VALUES('e_nessuno','p','ricevuto','2026-12-10T10:00:00Z')"],
  ['impegno con un costo negativo', "INSERT INTO scadenze(id,persona_id,tit,costo_cent) VALUES('s20','p','x',-5)"],
  ['impegnativa con scadenza scritta male', "INSERT INTO scadenze(id,persona_id,tit,nre_scade) VALUES('s21','p','x','08/04/2027')"],
  ['preparazione troppo lunga', "INSERT INTO scadenze(id,persona_id,tit,preparazione) VALUES('s22','p','x',printf('%.1001c','a'))"],
  ['tipo di parametro inventato', "INSERT INTO analiti(id,persona_id,nome,area_id,tipo) VALUES('a3','p','X','cardio','numerico')"],
  ['condizione con stato scritto male (sparisce dalla sintesi)', "INSERT INTO problemi(id,persona_id,nome,area_id,stato) VALUES('pr2','p','x','cardio','Attivo')"],
  ['condizione con tipo di esito inventato', "INSERT INTO problemi(id,persona_id,nome,area_id,stato,tipo_esito) VALUES('pr3','p','x','cardio','esito','grave')"],
  ['condizione senza nome', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr4','p','','cardio')"],
  ['condizione che segue un parametro che non esiste', "INSERT INTO problemi(id,persona_id,nome,area_id,analita_id) VALUES('pr5','p','x','cardio','boh')"],
  ['cura per una condizione e insieme «non lo so»', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr6','p','x','cardio'); UPDATE farmaci SET problema_id='pr6', problema_da_chiedere=1 WHERE id='f1'"],
  ['cura per una condizione che non esiste', "UPDATE farmaci SET problema_id='boh' WHERE id='f1'"],
  ['«non lo so» scritto male', "UPDATE farmaci SET problema_da_chiedere=2 WHERE id='f1'"],
  ['referto collegato a una condizione che non esiste', "INSERT INTO problemi_eventi(persona_id,problema_id,evento_id) VALUES('p','boh','e1')"],
  ['stesso referto collegato due volte', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr7','p','x','cardio'); INSERT INTO problemi_eventi(persona_id,problema_id,evento_id) VALUES('p','pr7','e1'); INSERT INTO problemi_eventi(persona_id,problema_id,evento_id) VALUES('p','pr7','e1')"],
  ['proposta scartata senza cosa', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr8','p','x','cardio'); INSERT INTO problemi_scartati(persona_id,problema_id) VALUES('p','pr8')"],
  ['proposta scartata con cura e referto insieme', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr9','p','x','cardio'); INSERT INTO problemi_scartati(persona_id,problema_id,farmaco_id,evento_id) VALUES('p','pr9','f1','e1')"],
  ['stessa cura scartata due volte', "INSERT INTO problemi(id,persona_id,nome,area_id) VALUES('pr10','p','x','cardio'); INSERT INTO problemi_scartati(persona_id,problema_id,farmaco_id) VALUES('p','pr10','f1'); INSERT INTO problemi_scartati(persona_id,problema_id,farmaco_id) VALUES('p','pr10','f1')"],
  ['garanzia del presidio con data scritta male', "INSERT INTO presidi(id,persona_id,nome,garanzia) VALUES('pd1','p','Apparecchio','31/12/2027')"],
  ['presidio in un\'area che non esiste', "INSERT INTO presidi(id,persona_id,nome,area_id) VALUES('pd2','p','Occhiali','boh')"],
  ['documento sotto un evento e un impegno insieme', "INSERT INTO scadenze(id,persona_id,tit) VALUES('s9','p','x'); INSERT INTO allegati(id,persona_id,evento_id,scadenza_id) VALUES('al9','p','e1','s9')"],
  ['tipo di documento inventato', "INSERT INTO allegati(id,persona_id,tipo_doc) VALUES('al8','p','pergamena')"],
  ['data del documento scritta male', "INSERT INTO allegati(id,persona_id,data_doc) VALUES('al7','p','16/11/2026')"],
];
let ko = 0;
for (const [nome, q] of casi) {
  db.exec('SAVEPOINT t');
  try { db.exec(q); console.log('  ✗ ACCETTATO:', nome); ko++; }
  catch (e) {
    /* conta solo un rifiuto da VINCOLO: un errore di sintassi nella prova non e' una protezione */
    const m = e.message.split('\n')[0];
    if (/constraint failed/i.test(m)) console.log('  ✓ rifiutato:', nome, '—', m);
    else { console.log('  ✗ ERRORE NELLA PROVA (non un vincolo):', nome, '—', m); ko++; }
  }
  db.exec('ROLLBACK TO t; RELEASE t');
}
process.exit(ko ? 1 : 0);
