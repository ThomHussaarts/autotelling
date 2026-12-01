# Autotelling: jaareinde voorraadtelling Louwman BYD

Een mobiele web-app (PWA) waarmee tellers op de vestigingen per auto een foto maken van het kenteken of het chassisnummer (VIN). Kenteken en VIN worden op het toestel herkend en komen in een lijst die je als Excel exporteert, samen met de foto's in een ZIP.

- **Geen login en geen server voor data.** Alles blijft op het toestel (IndexedDB).
- **Werkt offline** nadat de app één keer geopend is. Ook de tekstherkenning (OCR) werkt dan zonder internet.
- **Gratis.** Geen betaalde API's en geen cloud-OCR.

---

## Instructie voor tellers

1. **Open de link** die je van de coördinator hebt gekregen, op je eigen telefoon.
   - iPhone: in **Safari**.
   - Android: in **Chrome**.
2. **Zet de app op je beginscherm.** Doe dit, want dan blijven je gegevens veilig bewaard.
   - **iPhone:** tik op de deelknop (vierkantje met pijl omhoog) → **Zet op beginscherm** → **Voeg toe**.
   - **Android:** tik op het menu (⋮) → **App installeren** (of **Toevoegen aan startscherm**).
3. **Open de app via het nieuwe icoon** op je beginscherm.
4. Vul je **naam** in en kies je **vestiging**. Dit hoeft maar één keer. De vestiging kun je altijd bovenaan wijzigen.
5. **Tellen:**
   - Tik op **Foto maken** en fotografeer het kenteken (of de VIN-sticker).
   - De app leest het kenteken en/of de VIN. **Controleer het even** en verbeter het als dat nodig is.
   - Het VIN staat als barcode op de deurstijl of de voorruitsticker. Met **Scan VIN-barcode** lees je het meestal foutloos.
   - Eventueel een opmerking (plek op het terrein, demo, schade), en dan **Opslaan**. Het formulier is direct leeg voor de volgende auto.
   - Een gele melding **"Al eerder geteld"** betekent dat de auto al in je lijst staat. Controleer of het echt een tweede auto is.
6. **Aan het eind:** ga naar **Overzicht** → **Excel + foto's (ZIP)** → **Delen** of **Downloaden**. Stuur de ZIP naar de coördinator (mail, WhatsApp, Teams, OneDrive).

> Verwijder de app pas als de coördinator heeft bevestigd dat je ZIP goed is aangekomen. De gegevens staan alleen op je telefoon.

---

## Voor de coördinator: samenvoegen

1. Verzamel de ZIP-bestanden van alle tellers.
2. Open de app → **Overzicht** → **ZIP's van andere telefoons samenvoegen** en kies alle ZIP's (meerdere tegelijk mag).
   - Dezelfde ZIP twee keer inlezen geeft geen dubbelingen. Hetzelfde record wordt herkend en overgeslagen.
   - Dezelfde auto die door twee tellers is geteld, blijft wel staan en wordt gemeld.
3. Exporteer **Excel + foto's (ZIP)** met filter **Alle**. Die ZIP is het eindoverzicht voor de accountant.

Samenvoegen kan ook op een laptop: open de link in Chrome of Edge.

### Indeling van de Excel

| Tabblad | Inhoud |
|---|---|
| **Telling** | Eén regel per auto (ontdubbeld op VIN, anders op kenteken), gesorteerd op vestiging en tijd. Bovenste rij vast, autofilter, datum en tijd als echte Excel-waarden, VIN en kenteken als tekst. De kolom **Foto** is een link naar `fotos/<naam>.jpg`. |
| **Per vestiging** | Aantal per vestiging (`=COUNTIF`) met een totaalregel (`=SUM`). |
| **Dubbel geteld** | Alleen als er dubbelingen zijn: alle regels van auto's die vaker dan één keer zijn geteld, zodat je ze kunt beoordelen. |

**Foto's openen vanuit Excel:** pak de ZIP eerst uit (rechtsklik → *Alles uitpakken*) en open dan `autotelling.xlsx` uit de uitgepakte map. Dan opent een klik op de link de foto. Vanuit de ZIP zelf werken de links niet.

Fotonamen: het kenteken zonder streepjes (`GZ123B.jpg`), anders de VIN. Bestaat een naam al, dan krijgt hij `_2`, `_3`, enzovoort. In de app en in Excel staat het kenteken mét streepjes (`GZ-123-B`).

---

## Ontwikkelen

Vereist: Node.js 20 of nieuwer.

```bash
npm install        # kopieert ook de OCR-bestanden naar public/tesseract
npm run dev        # ontwikkelserver op http://localhost:5173
npm test           # unit-tests (Vitest)
npm run build      # productiebuild in dist/
npm run preview    # productiebuild lokaal bekijken op http://localhost:4173
```

De camera en de service worker werken alleen via **HTTPS** of op `localhost`. Wil je op je telefoon testen via het wifi-adres van je Mac, gebruik dan de online versie (GitHub Pages) of een tunnel.

### Publiceren op GitHub Pages

Eenmalig:

1. Maak op GitHub een **openbare** repository aan, bijvoorbeeld `autotelling`. De repo bevat alleen code, geen telgegevens.
2. Koppel en push:
   ```bash
   git remote add origin https://github.com/<jouw-account>/autotelling.git
   git push -u origin main
   ```
3. Op GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Na een minuut of twee staat de app op `https://<jouw-account>.github.io/autotelling/` (zie het tabblad **Actions**).

Daarna publiceert elke `git push` naar `main` automatisch een nieuwe versie (eerst draaien de tests). Tellers krijgen de update vanzelf als ze de app openen terwijl ze internet hebben.

### Structuur

```
src/
  app.tsx                 schermwissel, vestigingkiezer, tabbalk
  screens/                Setup, Tellen, Overzicht, BewerkDialoog, ExportDialoog
  components/             Kentekenplaat, VinVeld, Scanner, Dialoog, Toast
  lib/
    kenteken.ts           sidecodes 1–14, normaliseren en opmaken
    vin.ts                validatie, I/O/Q-correctie, controlecijfer
    ocrParse.ts           kenteken/VIN uit ruizige OCR-tekst halen
    plaatDetectie.ts      gele kentekenplaat in de foto vinden
    ocr.ts                tesseract.js (zelf gehost), voorbewerking
    foto.ts               EXIF-oriëntatie, max 1600 px, JPEG 0,8, thumbnail
    fotonaam.ts           bestandsnamen met _2, _3
    db.ts                 IndexedDB (tellingen, foto's, thumbnails)
    excel.ts, zip.ts      export en import
    merge.ts              samenvoegen en ontdubbelen
tests/                    Vitest
scripts/copy-tesseract.mjs  zet OCR-worker, -engine en taaldata in public/
```

### Bekende beperkingen

- **OCR is een hulpmiddel en geen garantie.** Gele kentekenplaten worden goed herkend, maar bij schuine foto's, vuil of reflectie kan een letter verkeerd zijn. De barcodescanner is voor de VIN het betrouwbaarst.
- **Een web-app mag niet ongevraagd in de fotobibliotheek schrijven.** Met de instelling "Foto ook in fotobibliotheek bewaren" krijg je op iPhone een knop *Bewaar in Foto's* (deelvenster) en op Android een download.
- **Opslag:** Safari kan gegevens van websites die je 7 dagen niet gebruikt opruimen. Een app op het beginscherm valt daar niet onder. Daarom stap 2 hierboven, en daarom waarschuwt de app bij meer dan 50 niet-geëxporteerde auto's.
