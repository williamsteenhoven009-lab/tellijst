# Tellijst

Web-app om de wekelijkse Inventarisatielijst (PDF) op de telefoon te tellen en de ingevulde PDF terug te sturen.

1. Open de tellijst-PDF uit de mail in de app.
2. Tel per locatie: aantal verpakkingen (+/−) en eventueel losse kg. Inhoud per verpakking is aan te passen (tik op "25 kg ✎") en wordt per artikel onthouden.
3. Tik op "Klaar – PDF versturen": de getelde aantallen en de naam van de teller worden in de originele PDF gezet en via de deelknop verstuurd (bijv. Gmail).

Werkt voor elke vestiging met dezelfde lijstopmaak. Tellingen blijven alleen op de telefoon bewaard.

Testen: `npm i` en dan `node test.mjs pad/naar/tellijst.pdf`.
