# Training der Dart-Erkennung

Zwei kleine Modelle: `board` findet vier Ankerpunkte der Scheibe, `tips` findet danach die Pfeilspitzen in der entzerrten Draufsicht. Punkte und Felder werden daraus berechnet.

Ist eine Spitze verdeckt, wird sie aus dem restlichen Pfeil geschätzt: Jeder sichtbare Pfeilpixel sagt vorher, wo seine Spitze liegt, und die Mehrheit entscheidet.

    python import_images.py paket.zip    # Bilderpaket aus der App übernehmen
    python train.py board
    python train.py tips
    python export_onnx.py board          # Modell für die App umwandeln

Die meisten Trainingsbilder entstehen künstlich im Arbeitsspeicher (`darts/synth.py`), eigene Fotos kommen anteilig dazu. Rund 15 % der eigenen Fotos dienen nur der Prüfung.

**Speicher:** `data/` und `runs/` zusammen höchstens 20 GB, mindestens 50 GB bleiben frei (`darts/limits.py`). Pro Modell werden nur der beste und der letzte Stand behalten. Beide Ordner liegen nicht im Repository.

Benötigt: Python ab 3.9, PyTorch, NumPy, Pillow, für die Umwandlung zusätzlich onnx und onnxruntime.
