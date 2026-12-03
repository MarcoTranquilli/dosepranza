# Ordini programmati Russo

Implementazione locale: nessun deploy o attivazione cloud eseguito.

## Contratto

- La data di consegna usa Europe/Rome. Oggi resta soggetto alle 10:30.
- Date future: lunedi-venerdi; ulteriori chiusure sono configurabili dal backend
  in `app_config/russo_service_calendar.closedDates` (array YYYY-MM-DD).
  In assenza del documento, sono esclusi solo i weekend. Nessun calendario
  festivo o chiusura del fornitore viene inventato.
- `createRussoScheduledOrder` richiede Google verificato @dos.design.
  UID/email provengono dal token, mai dal payload client. Valida data, articoli,
  somma in centesimi e chiusure. Non applica nuovi prezzi al giorno di consegna.
- Ogni richiesta ha un requestId. Il documento e deterministico per UID/requestId;
  un retry identico restituisce lo stesso ID, un payload diverso viene respinto.
- Campi: supplierId=russo, isScheduled=true, scheduledDate, status/orderStatus=scheduled,
  paymentStatus=deferred. createdAt rimane la data reale di prenotazione.
- Le regole negano la creazione diretta di prenotazioni e di flag di conferma;
  gli utenti leggono solo le proprie prenotazioni, manager e Russo seguono i ruoli esistenti.

## Attivazione, soglia e pagamento

Le dashboard acquisiscono le prenotazioni per data di consegna e le mostrano
nella vista operativa dalle 09:00. Un timer aggiorna la vista anche senza nuovi
snapshot. Non serve un job alle 09:00 e createdAt non viene riscritto.

Il batch `russoDailyConfirmation` delle 10:30 include ordini ordinari del giorno
piu prenotazioni della stessa data, una sola volta. Soglia Russo: 20 euro.
Dopo l'accettazione SMTP di tutti i messaggi, una transazione finale aggiorna
batch e prenotazioni con confirmationStatus, confirmationBatchId,
confirmationUpdatedAt e scheduledBatchProcessed=true. Sotto soglia le
prenotazioni diventano cancelled; sopra soglia diventano confirmed/pending.
Le ricevute abilitano Satispay solo dopo le 10:30 e con conferma server.
Un errore SMTP incerto mantiene il pagamento bloccato e richiede revisione.
I destinatari del batch restano quelli esistenti: nessun destinatario aggiunto.

`russoScheduledThreshold` restituisce solo aggregati ai colleghi verificati,
non email, note o prodotti altrui. Include le prenotazioni dalle 09:00.
Limiti espliciti del batch: 1000 ordini ordinari, 400 programmati.

## File principali e rilascio futuro

- `shared/russo-scheduling.js` e bridge CJS: date, visibilita e autorizzazione UI al saldo.
- `app.v20260325.js`, `russo/index.html`: selezione data, callable, ricevute.
- `functions/russo-scheduled-orders.js`, `functions/index.js`, `functions/russo-batch.js`:
  scrittura server, aggregato privato, batch e conferme.
- `russo/ordini.html`, `admin/`, `shared/customer-panel.js`,
  `netlify/functions/orders_daily.cjs`: viste operative e riepiloghi.
- `FIRESTORE_RULES_ENTERPRISE.txt`, `firestore.indexes.json`: protezioni e indice supplierId/scheduledDate.

Prima di abilitare la UI pubblica servono funzioni nuove + batch aggiornato,
regole, indice pronto e frontend aggiornato. Se usato, anche l'endpoint Netlify
orders_daily richiede la propria distribuzione. Gli ordini standard, Pagnottella
ed Honesty Bar mantengono il proprio invio; solo le prenotazioni differiscono il saldo.
Il refresh di una pagina vecchia e necessario dopo l'aggiornamento delle regole:
la vecchia query collettiva client non include le prenotazioni e non e piu usata
per il totale condiviso.

## Collaudo locale

- `node --test tests/*.test.cjs`
- `npm --prefix functions test`
- Firestore emulator locale sulle porte 8194 e 8089, progetti demo; quindi
  `node --test --test-concurrency=1 tests/*.test.mjs`.
- Build integrata e `BASE_URL=http://127.0.0.1:8110/?e2e=1 npx playwright test`.

I test E2E mockano il salvataggio: nessun ordine, pagamento o messaggio reale.
La disponibilita effettiva del servizio e delle consegne festive richiede
configurazione/riscontro del fornitore; i test non certificano la produzione.


## Rilascio isolato - 2026-12-03

Branch `feat/russo-scheduled-orders`, baseline `main` locale `38f9e67`.
Worktree dedicato: `/Users/marcotranquilli/Documents/dosepranza-russo-scheduled-release`.
Il worktree originale `dosepranza` resta sul branch `codex/russo-confirm-and-pay`:
status e SHA-256 di tutti i 35 file modificati/nuovi sono rimasti identici.

### Perimetro

Inclusi: date-picker, callable server, batch soglia, ricevute programmate,
visibilita dalle 09:00, protezioni enterprise, indice e test relativi.
Il checkout programmato usa un handler separato. L'handler di conferma degli
ordini ordinari coincide con main, salvo il dispatch al nuovo handler quando
isScheduled=true. Non viene introdotta l'apertura automatica di Satispay.

Esclusi dal commit:

- Modifiche ai cataloghi/prezzi Russo e Honesty Bar (incluse le definizioni
  FRIGE_DEFAULTS in app.v20260325.js e assets/russo-stock-menu.json).
- Nuovi panini/polente Pagnottella e relativi asset/test.
- Checkout Russo "Conferma e paga", scripts/test_v211_browser.cjs e test relativi.
- Modifiche WIP Honesty Bar. Il blocco FRIGE MVP e identico byte per byte alla
  baseline. La funzionalita WIP gia presente in main non viene eliminata.
- Nessuna modifica ad autenticazione, workflow Pages, dipendenze o lockfile.

La modifica a pagnottella-gourmet/index.html e solo il cache-busting del
riepilogo soglia Russo condiviso, ora basato su callable privata.
Gli strumenti di pagamento preesistenti degli ordini odierni restano invariati;
sono nascosti quando si seleziona una consegna futura. Le ricevute programmate
abilitano il saldo solo con conferma server post-10:30.

### Risultati sul worktree isolato

| Suite | Risultato |
| --- | --- |
| CommonJS `node --test tests/*.test.cjs` | 141/141 |
| Functions `npm --prefix functions test` | 50/50 |
| ESM e Rules `node --test --test-concurrency=1 tests/*.test.mjs` | 52/52 |
| Playwright `BASE_URL=http://127.0.0.1:8111/?e2e=1 npx playwright test` | 19/19 |
| Totale suite | 262/262, zero skip |
| Stock Rules aggiuntive, emulatore demo | PASS |
| Build integrata + produzione | PASS, catalogo baseline di 102 prodotti |
| `git diff --check` | PASS |

Il totale e 269 - 11 test delle funzionalita escluse + 4 nuovi test di
isolamento del checkout programmato = 262. Non sono stati disabilitati test.
I quattro nuovi casi coprono doppio click, errore server/carrello preservato,
errore storage dopo salvataggio e data scaduta. Le fixture browser verificano
anche l'assenza del QR e del link Satispay selezionando una consegna futura.
Suite ripetute con Node 22.23.3, coerente con runtime Functions e CI Node 22,
oltre al primo passaggio con Node 20.19.5. Nessun collaudo con identita o
pagamenti reali. Il test non-E2E del countdown verifica anche che selezionare
domani riabiliti il pulsante gia bloccato per oggi dopo le 10:30.

Resta il rilievo legacy gia documentato: tests/firestore.supplier-rules.mjs
usa firestore.pagnottella-production.proposed.rules, non la configurazione
enterprise di firebase.json. Il vecchio test non e incluso nelle suite sopra;
i due file restano invariati. Non usare quella configurazione per il deploy.

### Comandi di rilascio, SOLO dopo approvazione

Da questo worktree, verificare prima che non siano intervenute nuove modifiche
remote e che la revisione autorizzata coincida con HEAD. Nessun comando sotto
viene eseguito automaticamente dalla preparazione del commit.

```bash
cd /Users/marcotranquilli/Documents/dosepranza-russo-scheduled-release
git status --short
git fetch origin main
git merge-base --is-ancestor origin/main HEAD
# Se il controllo precedente fallisce: fermarsi, integrare e ripetere i test.
```

Creare prima gli indici e attendere che risultino READY nella console Firestore
(il successo del comando non prova che la costruzione sia terminata):

```bash
firebase deploy --project app-ordini-pranzo-alimentari \
  --config firebase.json --only firestore:indexes
```

Distribuire solo i tre target necessari. Il batch mantiene lo scheduler
10:30 Europe/Rome, lunedi-venerdi. Verificare che identita runtime/IAM,
SMTP_PASS e parametri SMTP_USER/ORDER_CONFIRM_FROM siano quelli di produzione;
non abilitare promemoria/digest o sostituire le credenziali:

```bash
firebase deploy --project app-ordini-pranzo-alimentari \
  --config firebase.russo-email.json \
  --only functions:russo-email:createRussoScheduledOrder,functions:russo-email:russoScheduledThreshold,functions:russo-email:russoDailyConfirmation
```

Le regole enterprise sono quelle referenziate da firebase.json:

```bash
firebase deploy --project app-ordini-pranzo-alimentari \
  --config firebase.json --only firestore:rules
```

Frontend su GitHub Pages, NON Firebase Hosting. La pipeline compila anche il
bundle integrato e aggiorna gh-pages preservando la sua cronologia:

```bash
git push -u origin feat/russo-scheduled-orders
gh workflow run pages-release.yml --repo MarcoTranquilli/dosepranza \
  --ref feat/russo-scheduled-orders
gh run list --repo MarcoTranquilli/dosepranza \
  --workflow pages-release.yml --branch feat/russo-scheduled-orders --limit 5
# Identificare la run con headSha uguale al commit autorizzato:
gh run watch --repo MarcoTranquilli/dosepranza
gh run list --repo MarcoTranquilli/dosepranza --workflow pages-build-deployment --limit 5
```

Controllare anche la run di pubblicazione Pages relativa al nuovo commit
su gh-pages prima dello smoke test su:
https://marcotranquilli.github.io/dosepranza/russo/

La revoca della vecchia lettura collettiva richiede frontend aggiornato:
effettuare Rules e Pages nella stessa finestra di manutenzione e richiedere
refresh ai client gia aperti. In caso di rollback UI, non ripristinare per
comodita la regola che espone ordini altrui; mantenere il provider aggregato.
Il rilascio frontend non effettua merge su main: quello resta una decisione
separata. Se in uso via override o hosting Netlify, orders_daily richiede
anche una distribuzione Netlify sul sito effettivo, non identificato/verificato
in questo collaudo. Il frontend GitHub Pages usa Firestore direttamente.
