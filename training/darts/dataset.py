"""Mischt eigene Fotos und künstliche Bilder und bereitet sie für das Modell auf."""
import io
import json
import zlib

import numpy as np
import torch
from PIL import Image, ImageFilter

from . import synth
from .geometry import ANCHORS, homography, project
from .limits import DATA

VIEW_MM = 200  # halbe Kantenlänge der entzerrten Draufsicht
SIZES = {"board": 512, "tips": 800}
# tips: Spitze, "hier ist ein Pfeil" und der Weg von dort zur Spitze (x, y)
CHANNELS = {"board": 4, "tips": 4}
VOTE_SCALE = 10  # Der Weg zur Spitze wird in Zehnteln der Bildbreite gelernt.
STRIDE = 2  # Auflösung der Ausgabe: halbe Eingabegröße


def board_to_view(size):
    """Abbildung von mm auf Pixel der entzerrten Draufsicht."""
    s = size / (2 * VIEW_MM)
    return np.array([[s, 0, VIEW_MM * s], [0, -s, VIEW_MM * s], [0, 0, 1]])


def real_items(validation):
    """Eigene Bilder; rund 15 % bleiben fest für die Prüfung reserviert.

    Steht "validation" im Etikett, gilt das. So landen Fotos desselben Wurfs nicht auf beiden Seiten.
    """
    items = []
    for path in sorted((DATA / "labels").glob("*.json")):
        item = json.loads(path.read_text("utf-8"))
        if item.get("validation", zlib.crc32(item["id"].encode()) % 100 < 15) == validation:
            items.append(item)
    return items


def load_real(item):
    image = Image.open(DATA / "images" / f"{item['id']}.jpg").convert("RGB")
    anchors = np.array([[p["x"], p["y"]] for p in item["anchors"]], float)
    tips = np.array([[p["x"], p["y"]] for p in item["darts"]], float).reshape(-1, 2)
    return image, anchors, tips, None  # Welche Pixel zum Pfeil gehören, ist bei Fotos unbekannt.


def warp(image, matrix, size, fill=(0, 0, 0), exact=False):
    """Wendet eine Abbildung Bild -> Ausgabe an, mit Vorverkleinerung gegen Treppeneffekte."""
    corners = project(matrix, [[0, 0], [image.width, 0], [image.width, image.height], [0, image.height]])
    edges = np.linalg.norm(corners - np.roll(corners, 1, 0), axis=1).max() / max(image.size)
    factor = int(1 / edges) if edges < 0.5 and not exact else 1
    if factor > 1:
        image = image.reduce(factor)
        matrix = matrix @ np.diag([factor, factor, 1.0])
    inverse = np.linalg.inv(matrix)
    inverse /= inverse[2, 2]
    return image.transform((size, size), Image.PERSPECTIVE, inverse.ravel()[:8],
                           Image.NEAREST if exact else Image.BILINEAR, fillcolor=fill)


def photometric(rng, image):
    if rng.random() < 0.35:
        image = image.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.4)))
    x = np.asarray(image, np.float32) / 255
    x = np.clip(x, 0, 1) ** rng.uniform(0.65, 1.5)
    x = x * rng.uniform(0.6, 1.3) * rng.normal(1, 0.07, 3).astype(np.float32) + rng.uniform(-0.06, 0.06)
    h, w = x.shape[:2]  # Lichtverlauf quer übers Bild
    gx, gy = rng.uniform(-0.35, 0.35, 2)
    x *= 1 + (np.linspace(-1, 1, w)[None, :, None] * gx + np.linspace(-1, 1, h)[:, None, None] * gy)
    x += rng.normal(0, rng.uniform(0, 0.03), x.shape)
    image = Image.fromarray((np.clip(x, 0, 1) * 255).astype(np.uint8))
    if rng.random() < 0.3:
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=int(rng.integers(45, 90)))
        image = Image.open(buffer)
    return image


def heatmap(points, size, sigma):
    grid = np.arange(size // STRIDE) * STRIDE + (STRIDE - 1) / 2
    out = np.zeros((size // STRIDE, size // STRIDE), np.float32)
    for x, y in points:
        out = np.maximum(out, np.exp(-((grid[None] - x) ** 2 + (grid[:, None] - y) ** 2) / (2 * sigma**2)))
        # Der nächste Rasterpunkt ist genau 1, sonst gäbe es für manche Punkte kein klares Ziel.
        if 0 <= x < size and 0 <= y < size:
            out[int(y) // STRIDE, int(x) // STRIDE] = 1
    return out.astype(np.float32)


def votes(visible, points, size):
    """Für jeden sichtbaren Pfeilpixel der Weg zu seiner Spitze, auch wenn diese verdeckt ist."""
    grid = np.arange(size // STRIDE) * STRIDE + (STRIDE - 1) / 2
    number = np.asarray(visible)[::STRIDE, ::STRIDE]
    way = np.zeros((2, size // STRIDE, size // STRIDE), np.float32)
    for i, (x, y) in enumerate(points, 1):
        ys, xs = np.nonzero(number == i)
        way[0, ys, xs] = (x - grid[xs]) / size * VOTE_SCALE
        way[1, ys, xs] = (y - grid[ys]) / size * VOTE_SCALE
    return np.concatenate([(number > 0)[None].astype(np.float32), way])


def same_pattern(rng):
    """Drehung um Vielfache von 36° und Spiegelung: Das Muster der Felder bleibt dabei gleich."""
    a = np.radians(36 * rng.integers(-5, 5))
    turn = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
    turn[:, 0] *= rng.choice([-1, 1])
    return turn


def loose_pose(rng):
    """Freie Drehung, Größe und Verschiebung, damit sich das Modell keine Stellen merkt."""
    a = np.radians(rng.uniform(-180, 180) if rng.random() < 0.5 else rng.normal(0, 3))
    s = rng.uniform(0.85, 1.15)
    x, y = rng.normal(0, 10, 2)
    return np.array([[s * np.cos(a), -s * np.sin(a), x], [s * np.sin(a), s * np.cos(a), y], [0, 0, 1]])


def prepare(task, image, anchors, tips, visible, size, rng=None, pose=None):
    """Ausschnitt fürs Modell. Mit rng zufällig verändert (Training), sonst neutral (Prüfung).

    Liefert Bild, Zielpunkte in Pixeln, Karte der sichtbaren Pfeile und mm pro Pixel.
    """
    if task == "tips":
        source = anchors
        if rng is not None:  # Die Scheibe wird später auch nicht perfekt gefunden.
            source = anchors + rng.normal(0, 0.8, (4, 2)) * np.linalg.norm(anchors[0] - anchors[2]) / 340
        turn = np.eye(3)
        if rng is not None:
            turn = (loose_pose(rng) if pose is None else pose) @ same_pattern(rng)
        matrix = board_to_view(size) @ turn @ homography(source, ANCHORS)
        view = warp(image, matrix, size)
        if visible is not None:
            visible = warp(visible, matrix, size, 0, exact=True)
        return view, project(matrix, tips) if len(tips) else tips, visible, 2 * VIEW_MM / size

    center = anchors.mean(0)
    span = np.linalg.norm(anchors - center, axis=1).mean() * 2  # Durchmesser Doppelring in Bildpixeln
    share, shift, roll = 0.55, np.zeros(2), 0.0
    if rng is not None:
        share = rng.uniform(0.35, 0.72)
        shift = rng.uniform(-1, 1, 2) * (0.95 - share * 1.3) / 2
        roll = np.radians(rng.normal(0, 4))
    s = share * size / span
    c, n = np.cos(roll) * s, np.sin(roll) * s
    target = (0.5 + shift) * size
    matrix = np.array([[c, -n, target[0] - c * center[0] + n * center[1]],
                       [n, c, target[1] - n * center[0] - c * center[1]], [0, 0, 1]])
    fill = image.getpixel((2, 2))  # Rand in Wandfarbe auffüllen
    return warp(image, matrix, size, fill), project(matrix, anchors), None, 340 / (span * s)


def to_tensor(image):
    return torch.from_numpy(np.asarray(image, np.float32).transpose(2, 0, 1) / 255 - 0.5)


def splice(rng, size, first, second):
    """Setzt zwei entzerrte Fotos entlang einer Linie zusammen: neue Würfe aus vorhandenen Bildern."""
    (a, tips_a, _, mm), (b, tips_b, _, _) = first, second
    both = np.concatenate([tips_a, tips_b])
    for _ in range(20):
        angle = rng.uniform(0, 2 * np.pi)
        normal = np.array([np.cos(angle), np.sin(angle)])
        offset = normal @ (size / 2 + rng.normal(0, 60, 2) / mm)
        if len(both) == 0 or np.abs(both @ normal - offset).min() * mm > 8:
            break
    else:
        return first
    grid = np.arange(size)
    side = grid[None] * normal[0] + grid[:, None] * normal[1] - offset
    mask = Image.fromarray((np.clip(side / rng.uniform(1, 12) + 0.5, 0, 1) * 255).astype(np.uint8))
    tips = np.concatenate([tips_a[tips_a @ normal > offset], tips_b[tips_b @ normal < offset]])
    return Image.composite(a, b, mask), tips, None, mm


class DartDataset(torch.utils.data.Dataset):
    def __init__(self, task, length, size=None, real=(), real_share=0.6, seed=0):
        self.task, self.length, self.size = task, length, size or SIZES[task]
        self.real, self.seed = list(real), seed
        # Wenige eigene Bilder nicht zu oft wiederholen: Anteil wächst mit der Anzahl.
        self.real_share = min(real_share, len(self.real) / (100 if self.task == "board" else 40))
        self.recent = []  # zuletzt gerenderte Szenen zum Wiederverwenden

    def __len__(self):
        return self.length

    def scene(self, rng):
        """Rendern ist das Langsamste. Jede Szene wird deshalb mehrfach in anderer Lage benutzt."""
        if len(self.recent) >= 16 and rng.random() < 0.6:
            return self.recent[rng.integers(len(self.recent))]
        if self.task == "tips":
            sample = synth.render(rng, 800, tight=rng.random() < 0.3)
        else:
            sample = synth.render(rng, 560, (0.35, 1.0))
        self.recent = [*self.recent[-31:], sample]
        return sample

    def __getitem__(self, index):
        rng = np.random.default_rng((self.seed, index))
        if rng.random() < self.real_share:
            def pick():
                return load_real(self.real[rng.integers(len(self.real))])

            if self.task == "tips":
                pose = loose_pose(rng)
                sample = prepare("tips", *pick(), self.size, rng, pose)
                if rng.random() < 0.6:
                    sample = splice(rng, self.size, sample, prepare("tips", *pick(), self.size, rng, pose))
                view, points, visible, _ = sample
            else:
                view, points, visible, _ = prepare("board", *pick(), self.size, rng)
        else:
            view, points, visible, _ = prepare(self.task, *self.scene(rng), self.size, rng)
        # Schmaler Zielfleck bei den Pfeilen (1,2 mm), sonst verschmelzen Nachbarn.
        sigma = self.size / 200 if self.task == "board" else 1.2 * self.size / (2 * VIEW_MM)
        groups = [[p] for p in points] if self.task == "board" else [points]
        target = np.stack([heatmap(g, self.size, sigma) for g in groups])
        if self.task == "tips":
            known = visible is not None
            extra = votes(visible, points, self.size) if known else np.full((3, *target.shape[1:]), np.nan, np.float32)
            target = np.concatenate([target, extra])
        return to_tensor(photometric(rng, view)), torch.from_numpy(target)
