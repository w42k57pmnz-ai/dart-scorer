"""Übernimmt ein Bilderpaket aus der App:  python import_images.py paket.zip"""
import json
import re
import sys
import zipfile

from darts import limits
from darts.geometry import ANCHORS, homography, label_at, project

ID = re.compile(r"[0-9]{17}-[0-9a-f]{4}")
MAX_IMAGE_BYTES = 20_000_000


def main(path):
    with zipfile.ZipFile(path) as archive:
        labels = json.loads(archive.read("labels.json"))
        # Nur erwartete Namen annehmen, nie Pfade aus dem Archiv übernehmen.
        items = [i for i in labels["images"] if ID.fullmatch(i["id"])]
        for folder in ("images", "labels"):
            (limits.DATA / folder).mkdir(parents=True, exist_ok=True)
        new = [i for i in items if not (limits.DATA / "labels" / f"{i['id']}.json").exists()]
        sizes = {i["id"]: archive.getinfo(f"images/{i['id']}.jpg").file_size for i in new}
        limits.check(sum(sizes.values()))
        changed = 0
        for item in new:
            if sizes[item["id"]] > MAX_IMAGE_BYTES:
                print(f"{item['id']}: übersprungen, Bild ist ungewöhnlich groß")
                continue
            to_board = homography([[p["x"], p["y"]] for p in item["anchors"]], ANCHORS)
            for dart in item["darts"]:
                label = label_at(*project(to_board, [[dart["x"], dart["y"]]])[0])
                changed += label != dart["label"]
                dart["label"] = label
            (limits.DATA / "images" / f"{item['id']}.jpg").write_bytes(archive.read(f"images/{item['id']}.jpg"))
            (limits.DATA / "labels" / f"{item['id']}.json").write_text(json.dumps(item), "utf-8")
    total, free = limits.check()
    darts = sum(len(i["darts"]) for i in new)
    print(f"{len(new)} neue Bilder mit {darts} Pfeilen übernommen, {len(items) - len(new)} waren schon da.")
    if changed:
        print(f"{changed} Felder nach den aktuellen Ringmaßen neu berechnet.")
    print(f"Belegt: {total:.2f} von {limits.MAX_TOTAL_GB} GB, frei: {free:.0f} GB.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
