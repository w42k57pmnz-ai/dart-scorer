# Dart Scorer

Web-App (PWA) fürs iPhone: Dart-Zähler mit Checkout-Vorschlägen und später automatischer Treffererkennung per Kamera und KI. Alles läuft auf dem Gerät.

## Aufbau

- `src/core/`: reine Logik (Scheibengeometrie, Spielregeln, Checkouts, Statistik), ohne Browser-Abhängigkeit
- `src/ui/`: Oberfläche und Gerätezugriff
- `tests/`: Tests für die Logik
- `.github/workflows/deploy.yml`: testet, baut und veröffentlicht bei jedem Push auf `main`

## Befehle

    npm install
    npm run dev
    npm test
    npm run build

## Fahrplan

- [x] Grundgerüst, Scheibengeometrie, Geräte-Check
- [x] Phase 0a: Spielzähler, Checkout-Vorschläge, Statistik
- [ ] Phase 0b: Sammelmodus für Trainingsbilder, Datensicherung (Export und Import)
- [ ] Phase 1: automatische Scheibenerkennung mit Overlay
- [ ] Phase 2: Training des Pfeilmodells
- [ ] Phase 3: Wurfablauf, Nachfrage bei Unsicherheit, Nachtraining
- [ ] Phase 4 (optional): zweite Kamera, native App mit Core ML
