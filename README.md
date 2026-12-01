# Tellijst

Web-app om de wekelijkse Inventarisatielijst (PDF) snel te tellen op telefoon en desktop, en de ingevulde PDF in de originele opmaak terug te mailen.

## Wat de app doet
- **Lijst inladen:** de PDF uit de mail openen. Alle regels worden ingelezen, gegroepeerd per opslaglocatie.
- **Tellen:** aantal verpakkingen met + / −, plus losse kg. De app rekent dat om naar de eenheid van de lijst.
- **✓ Klopt:** het systeemaantal met één tik overnemen.
- **Inhoud aanpassen:** de inhoud van een verpakking aanpassen, bijvoorbeeld van 20 naar 12 kg. Wordt per artikel onthouden.
- **Afwijkingen:** groen als de telling klopt, oranje bij een verschil van meer dan 2%. Filters: Nog tellen / Afwijkingen / zoeken.
- **Versturen:** de getelde aantallen en de naam van de teller worden in de originele PDF gezet (kolom "Aantal (Geteld)" en "Teller") en via de deelknop gedeeld, bijvoorbeeld met Gmail.
- **Koppeling** (alleen met server): desktop en telefoon zien elkaars invoer binnen een paar seconden. Zonder bereik wordt de telling bewaard en later verstuurd.
- Werkt voor elke vestiging met dezelfde lijstopmaak.

## Waar staat wat
| Onderdeel | Plek |
|---|---|
| Code | deze map en GitHub `williamsteenhoven009-lab/tellijst` |
| Versie zonder koppeling (live) | https://williamsteenhoven009-lab.github.io/tellijst/ |
| App | `index.html`, `app.mjs` |
| Lijst lezen en PDF invullen | `tellijst.mjs` |
| Server (Cloudflare) | `functions/api/[[pad]].js`, `schema.sql`, `wrangler.toml` |
| Offline werken | `sw.js` |
| Testserver op eigen pc | `testserver.mjs` (data in `testdata.sqlite`) |

Tellijsten (PDF's) en telgegevens komen nooit in GitHub (zie `.gitignore`).

## Testen
Eerst één keer `npm i`. Daarna:
- `node test.mjs tellijst.pdf`: lijst inlezen en PDF invullen.
- `node e2e.mjs <map> tellijst.pdf`: de app los, in de browser.
- `node sync-test.mjs <map> tellijst.pdf`: desktop en telefoon tegelijk, inclusief offline.
- `node testserver.mjs`: testen met je eigen telefoon via wifi. Op de pc: http://localhost:8766. Op de telefoon: het adres dat de server toont.

## Status (1 december 2026)
- [x] App gebouwd en getest met de echte tellijst (104 regels).
- [x] Versie zonder koppeling live op GitHub Pages.
- [x] Koppeling desktop ↔ telefoon gebouwd en getest (lokaal).
- [ ] Eigen test door William met de testserver.
- [ ] Laten zien aan de directeur.
- [ ] Online zetten op het Cloudflare-bedrijfsaccount (zie hieronder).

## Volgende stap: online zetten op Cloudflare
1. `npx wrangler@4 login` met het bedrijfsaccount.
2. `npx wrangler@4 d1 create tellijst` en de `database_id` invullen in `wrangler.toml`.
3. `npx wrangler@4 d1 execute tellijst --remote --file schema.sql`
4. `sh publiceer.sh`: zet de app en de server op `tellijst.pages.dev`.
5. In Cloudflare Zero Trust: een Access-applicatie maken voor dat adres, met als regel "alleen deze e-mailadressen". Daarna in het Pages-project de variabelen `TEAM_DOMEIN` (`<team>.cloudflareaccess.com`) en `ACCESS_AUD` (AUD-tag van de Access-app) invullen en opnieuw publiceren.
6. Controleren dat inloggen en koppelen werken. Daarna GitHub Pages uitzetten en de repo privé maken.

Zonder `TEAM_DOMEIN` en `ACCESS_AUD` weigert de server alle verzoeken. Zo staat er nooit per ongeluk een open versie online.
