"""Feste Speichergrenzen, damit Bilder und Training nie die Festplatte füllen."""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RUNS = ROOT / "runs"
MAX_TOTAL_GB = 20
MIN_FREE_GB = 50


def used_bytes():
    return sum(f.stat().st_size for d in (DATA, RUNS) if d.exists() for f in d.rglob("*") if f.is_file())


def check(extra_bytes=0):
    """Bricht ab, bevor eine Grenze überschritten wird."""
    total = (used_bytes() + extra_bytes) / 1e9
    free = (shutil.disk_usage(ROOT).free - extra_bytes) / 1e9
    if total > MAX_TOTAL_GB:
        raise SystemExit(f"Abbruch: Bilder und Training lägen bei {total:.1f} GB, erlaubt sind {MAX_TOTAL_GB} GB.")
    if free < MIN_FREE_GB:
        raise SystemExit(f"Abbruch: Nur noch {free:.0f} GB frei, mindestens {MIN_FREE_GB} GB sollen frei bleiben.")
    return total, free
