"""Künstliche Scheibenfotos mit exakt bekannter Lage von Scheibe und Pfeilspitzen.

Entsteht im Arbeitsspeicher, es wird nichts auf die Festplatte geschrieben.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from .geometry import (ANCHORS, DOUBLE_INNER, DOUBLE_OUTER, INNER_BULL, OUTER_BULL, SEGMENTS,
                       TRIPLE_INNER, TRIPLE_OUTER, on_board, project)

TEXTURE_MM = 240  # halbe Kantenlänge der Scheibentextur
TEXTURE_PX = 1200
BOARD_RADIUS = 225.5

_zones = None
_grain = None


def _zone_map():
    """Zonen: 0 Wand, 1 Rand, 2 dunkel, 3 hell, 4 rot, 5 grün, 6 Draht."""
    global _zones
    if _zones is None:
        c = (np.arange(TEXTURE_PX) + 0.5) / TEXTURE_PX * 2 * TEXTURE_MM - TEXTURE_MM
        x, y = np.meshgrid(c, -c)
        r = np.hypot(x, y)
        angle = np.degrees(np.arctan2(x, y)) + 369
        even = (angle // 18).astype(int) % 2 == 0
        z = np.where(even, 2, 3)
        ring = ((r >= TRIPLE_INNER) & (r <= TRIPLE_OUTER)) | (r >= DOUBLE_INNER)
        z = np.where(ring, np.where(even, 4, 5), z)
        z = np.where(r <= OUTER_BULL, 5, z)
        z = np.where(r <= INNER_BULL, 4, z)
        wire = np.zeros_like(r, bool)
        for w in (INNER_BULL, OUTER_BULL, TRIPLE_INNER, TRIPLE_OUTER, DOUBLE_INNER, DOUBLE_OUTER):
            wire |= np.abs(r - w) < 0.5
        offset = np.abs((angle % 18 + 9) % 18 - 9)
        wire |= (np.radians(offset) * r < 0.5) & (r > OUTER_BULL) & (r < 182)
        z = np.where(wire, 6, np.where(r > DOUBLE_OUTER, 1, z))
        _zones = np.where(r > BOARD_RADIUS, 0, z)
    return _zones


def _grain_tile(rng):
    """Feines Rauschen; einmal erzeugt und dann zufällig verschoben, weil das viel schneller ist."""
    global _grain
    if _grain is None:
        _grain = np.random.default_rng(1).standard_normal((TEXTURE_PX, TEXTURE_PX), dtype=np.float32)
    return np.roll(_grain, rng.integers(0, TEXTURE_PX, 2), (0, 1))


def _noise(rng, size, cells):
    small = Image.fromarray(rng.integers(0, 256, (cells, cells), dtype=np.uint8))
    return np.asarray(small.resize((size, size), Image.BICUBIC), np.float32) / 127.5 - 1


def _texture(rng):
    def near(color, spread):
        return np.clip(np.array(color) + rng.normal(0, spread, 3), 0, 255)

    palette = np.stack([
        near(rng.uniform(40, 235) * np.ones(3), 14), near([18, 18, 20], 6), near([24, 23, 24], 7),
        near([205, 180, 140], 16), near([185, 25, 30], 16), near([20, 130, 60], 16),
        near(rng.choice([60, 130, 190]) * np.ones(3), 10),
    ])
    image = palette.astype(np.float32)[_zone_map()]
    image += (np.float32(rng.uniform(2, 9)) * _grain_tile(rng))[..., None]
    image += (np.float32(rng.uniform(0, 12)) * _noise(rng, TEXTURE_PX, 40))[..., None]
    texture = Image.fromarray(np.clip(image, 0, 255).astype(np.uint8))

    draw = ImageDraw.Draw(texture)
    scale = TEXTURE_PX / (2 * TEXTURE_MM)
    font = ImageFont.load_default()
    color = tuple(int(v) for v in near([215, 215, 215], 20))
    for i, number in enumerate(SEGMENTS):
        glyph = Image.new("L", font.getmask(str(number)).size)
        ImageDraw.Draw(glyph).text((0, 0), str(number), 255, font=font)
        box = glyph.getbbox() or (0, 0, 1, 1)
        glyph = glyph.crop(box)
        height = int(rng.uniform(22, 30) * scale)
        glyph = glyph.resize((max(1, glyph.width * height // glyph.height), height), Image.BICUBIC)
        glyph = glyph.rotate(-i * 18, expand=True, resample=Image.BICUBIC)
        x, y = on_board(203, i * 18.0)
        at = (int((x + TEXTURE_MM) * scale - glyph.width / 2), int((TEXTURE_MM - y) * scale - glyph.height / 2))
        texture.paste(color, at, glyph)
    for _ in range(rng.integers(0, 5)):  # Logos und Aufdrucke auf dem Rand
        x, y = on_board(rng.uniform(180, 190), rng.uniform(0, 360))
        cx, cy, s = (x + TEXTURE_MM) * scale, (TEXTURE_MM - y) * scale, rng.uniform(6, 30)
        draw.ellipse([cx - s, cy - s * 0.4, cx + s, cy + s * 0.4], fill=tuple(rng.integers(0, 256, 3).tolist()))
    return texture


def _background(rng, size):
    """Wand mit ein paar zufälligen Gegenständen."""
    wall = rng.uniform(40, 235) + rng.normal(0, 14, 3)
    small = 300
    image = wall + (rng.uniform(2, 14) * _noise(rng, small, int(rng.choice([8, 60, 150]))))[..., None]
    image = Image.fromarray(np.clip(image, 0, 255).astype(np.uint8))
    pen = ImageDraw.Draw(image)
    for _ in range(rng.integers(0, 7)):
        x, y = rng.uniform(0, small, 2)
        w, h = rng.uniform(5, 110, 2)
        shape = pen.ellipse if rng.random() < 0.3 else pen.rectangle
        shape([x - w / 2, y - h / 2, x + w / 2, y + h / 2], fill=tuple(rng.integers(0, 256, 3).tolist()))
    return image.resize((size, size), Image.BICUBIC)


def _camera(rng, size, fill):
    """Lochkamera, die aus zufälliger Richtung ungefähr aufs Bull schaut."""
    yaw, pitch = np.radians(rng.normal(0, 22)), np.radians(rng.normal(0, 16))
    yaw, pitch = np.clip([yaw, pitch], -1.0, 1.0)
    roll = np.radians(rng.normal(0, 4))
    distance = rng.uniform(600, 2200)
    forward = -np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)])
    right = np.cross(forward, [0, 1, 0])
    right /= np.linalg.norm(right)
    up = np.cross(right, forward)
    right, up = np.cos(roll) * right + np.sin(roll) * up, np.cos(roll) * up - np.sin(roll) * right
    rotation = np.stack([right, -up, forward])
    focal = size * distance / 500 * rng.uniform(*fill)
    intrinsics = np.array([[focal, 0, size / 2], [0, focal, size / 2], [0, 0, 1]])
    return intrinsics @ np.c_[rotation, -rotation @ (-forward * distance)]


def _view(camera, points):
    p = np.c_[np.asarray(points, float).reshape(-1, 3), np.ones(len(np.reshape(points, (-1, 3))))] @ camera.T
    return p[:, :2] / p[:, 2:]


def _sample_tips(rng, tight):
    count = 3 if tight else rng.choice([0, 1, 2, 3, 3, 3])
    spread = rng.choice([4, 9])  # mm; sehr enge Gruppen verdecken sich oft gegenseitig
    tips = []
    center = None
    for _ in range(count):
        if center is not None and (tight or rng.random() < 0.5):
            tip = center + rng.normal(0, 4 if tight else spread, 2)
        elif rng.random() < 0.35:
            tip = on_board(rng.choice([102, 165]) + rng.normal(0, 5), rng.uniform(0, 360))
        else:
            tip = on_board(190 * np.sqrt(rng.random()), rng.uniform(0, 360))
        if np.hypot(*tip) < 195 and all(np.hypot(*(tip - t)) > 2.5 for t in tips):
            tips.append(tip)
            center = tip
    return np.array(tips).reshape(-1, 2)


# Umriss halber Flights: (Anteil der Länge, Anteil der Breite)
FLIGHTS = (
    ((0, 0.05), (0.35, 1), (0.85, 1), (1, 0.75), (1, 0)),
    ((0, 0.05), (0.3, 0.75), (0.6, 1), (0.9, 0.9), (1, 0.3)),
    ((0, 0.05), (0.5, 0.65), (1, 0.7), (1, 0)),
    ((0, 0.05), (0.2, 0.9), (0.95, 1), (1, 0.85), (1, 0)),
)


def _tube(pen, marker, number, camera, tip, axis, span, widths, color, glare):
    """Rundes Teilstück eines Pfeils: Längsstreifen, die zum Rand hin dunkler werden."""
    a, b = _view(camera, [tip + axis * span[0], tip + axis * span[1]])
    unit = np.linalg.norm(np.diff(_view(camera, [tip + axis * span[0], tip + axis * span[0] + [1, 0, 0]]), axis=0))
    along = b - a
    length = np.linalg.norm(along)
    # Zeigt der Pfeil fast zur Kamera, ist das Stück kaum länger als breit.
    normal = np.array([-along[1], along[0]]) / length if length > 1e-6 else np.array([1.0, 0.0])
    start, end = (normal * max(0.7, w * unit / 2) for w in widths)
    whole = [tuple(v) for v in (a - start, b - end, b + end, a + start)]
    marker.polygon(whole, fill=number)
    pen.polygon(whole, fill=tuple(int(min(255, c * 0.45)) for c in color))
    for left, right in ((-0.75, -0.35), (-0.35, 0.05), (0.05, 0.45), (0.45, 0.8)):
        shade = 0.55 + 0.85 * np.exp(-(((left + right) / 2 - glare) ** 2) / 0.12)
        strip = [tuple(v) for v in (a + start * left, b + end * left, b + end * right, a + start * right)]
        pen.polygon(strip, fill=tuple(int(min(255, c * shade)) for c in color))


def _draw_darts(rng, image, camera, tips):
    """Zeichnet die Pfeile und liefert, welcher Pfeil an welchem Pixel sichtbar ist (0 = keiner)."""
    scale = image.width
    def metal(low, high):
        return tuple(np.clip(rng.uniform(low, high) + rng.normal(0, 8, 3), 0, 255).tolist())

    def paint():
        return tuple(rng.integers(10, 245, 3).tolist())

    # Meist Stahlspitze und Metall-Barrel, Schaft und Flight in allen Farben, oft schwarz.
    body = [metal(15, 150), metal(70, 200) if rng.random() < 0.75 else paint(), paint()]
    flight = metal(8, 50) if rng.random() < 0.45 else paint()
    outline_shape = FLIGHTS[rng.integers(len(FLIGHTS))]
    wing, grooves, groove_depth, glare = rng.uniform(14, 21), rng.integers(6, 22), rng.uniform(0, 0.7), rng.uniform(-0.6, 0.6)
    full = np.cumsum([rng.uniform(28, 42), rng.uniform(38, 55), rng.uniform(25, 50), rng.uniform(30, 42)])
    widths = (2.2, rng.uniform(5.5, 8), rng.uniform(3, 5.5))
    lean = rng.normal(0, 0.12, 2)
    darts = []
    for number, (x, y) in enumerate(tips, 1):
        axis = np.array([*(lean + rng.normal(0, 0.1, 2)), 1.0])
        axis /= np.linalg.norm(axis)
        # Jeder Pfeil steckt unterschiedlich tief. Gesucht ist immer der Eintrittspunkt (Höhe 0).
        depth = rng.uniform(4, 22)
        darts.append((np.array([x, y, 0.0]), axis, rng.uniform(0, np.pi / 2), number, full - depth))

    # Jede Lampe wirft einen eigenen Schatten. Er beginnt am Einstich und kann lang und scharf sein
    # wie ein zweiter Pfeil. Im Ziel kommt er nicht vor, damit das Modell ihn zu ignorieren lernt.
    for _ in range(rng.choice([1, 1, 2, 3])):
        light = rng.normal(0, rng.choice([0.4, 1.3]), 2)
        shadow = Image.new("L", image.size)
        pen = ImageDraw.Draw(shadow)
        for tip, axis, _, _, lengths in darts:
            start = 0.0
            for end, width in zip(lengths, (*widths, rng.uniform(8, 30))):
                ends = [(tip + axis * s) * [1, 1, 0] + np.array([*light, 0]) * s * axis[2] for s in (start, end)]
                p = _view(camera, ends)
                unit = np.linalg.norm(np.diff(_view(camera, [ends[0], ends[0] + [1, 0, 0]]), axis=0))
                pen.line([tuple(v) for v in p], fill=255, width=max(1, int(width * unit)))
                start = end
        shadow = shadow.filter(ImageFilter.GaussianBlur(scale * rng.uniform(0.0003, 0.005)))
        image.paste((0, 0, 0), (0, 0), shadow.point(lambda v, k=rng.uniform(0.2, 0.75): int(v * k)))

    pen = ImageDraw.Draw(image)
    visible = Image.new("L", image.size)
    marker = ImageDraw.Draw(visible)
    # Weiter entfernte Pfeile zuerst, damit nähere sie verdecken.
    position = -np.linalg.inv(camera[:, :3]) @ camera[:, 3]
    for tip, axis, turn, number, lengths in sorted(darts, key=lambda d: -np.linalg.norm(d[0] + d[1] * 80 - position)):
        nose = lengths[0] + 7  # Der Barrel läuft vorne kegelförmig zu.
        parts = [(0.0, lengths[0], 1.3, widths[0], body[0]), (lengths[0], nose, widths[0], widths[1], body[1])]
        edges = np.linspace(nose, lengths[1], grooves + 1)
        for i, (start, end) in enumerate(zip(edges, edges[1:])):
            shade = 1 + groove_depth * (i % 2 - 0.5)
            parts.append((start, end, widths[1], widths[1], tuple(c * shade for c in body[1])))
        parts.append((lengths[1], lengths[2], widths[2], widths[2] * 0.9, body[2]))
        for start, end, from_width, to_width, color in parts:
            _tube(pen, marker, number, camera, tip, axis, (start, end), (from_width, to_width), color, glare)
        side = np.cross(axis, [np.cos(turn), np.sin(turn), 0])
        side /= np.linalg.norm(side)
        for s in (side, np.cross(axis, side)):
            root, length = tip + axis * lengths[2], lengths[3] - lengths[2]
            half = [(along * length, across * wing) for along, across in outline_shape]
            shape = [root + axis * u + s * v for u, v in half] + [root + axis * u - s * v for u, v in half[::-1]]
            shade = rng.uniform(0.6, 1.3)
            outline = [tuple(v) for v in _view(camera, shape)]
            pen.polygon(outline, fill=tuple(int(min(255, c * shade)) for c in flight))
            marker.polygon(outline, fill=number)
            pen.line([tuple(v) for v in _view(camera, [root, root + axis * length])], fill=tuple(int(c * 0.6) for c in flight), width=2)
    return visible


def render(rng, size=640, fill=(0.8, 1.05), tight=False):
    """`fill` ist ungefähr der Anteil der Scheibe am Bild, `tight` steckt alle Pfeile eng zusammen.

    Liefert Bild, Ankerpunkte (4x2),
    Pfeilspitzen (nx2) in Bildpixeln und die Karte der sichtbaren Pfeile."""
    big = size * 2
    camera = _camera(rng, big, fill)
    plane = camera[:, [0, 1, 3]]
    scale = TEXTURE_PX / (2 * TEXTURE_MM)
    to_texture = np.array([[scale, 0, TEXTURE_MM * scale], [0, -scale, TEXTURE_MM * scale], [0, 0, 1]])
    inverse = to_texture @ np.linalg.inv(plane)
    inverse /= inverse[2, 2]
    coefficients = inverse.ravel()[:8]
    board = _texture(rng).transform((big, big), Image.PERSPECTIVE, coefficients, Image.BILINEAR)
    mask = Image.fromarray(np.where(_zone_map() > 0, 255, 0).astype(np.uint8))
    mask = mask.transform((big, big), Image.PERSPECTIVE, coefficients, Image.BILINEAR)
    image = _background(rng, big)
    if rng.random() < 0.7:  # Schatten der Scheibe an der Wand
        offset = rng.normal(0, 0.05 * big, 2).astype(int).tolist()
        shadow = mask.resize((200, 200)).filter(ImageFilter.GaussianBlur(rng.uniform(1, 5))).resize((big, big))
        image.paste((0, 0, 0), offset, shadow.point(lambda v, k=rng.uniform(0.2, 0.6): int(v * k)))
    image.paste(board, (0, 0), mask)
    tips = _sample_tips(rng, tight)
    visible = _draw_darts(rng, image, camera, tips).resize((size, size), Image.NEAREST)
    image = image.resize((size, size), Image.BOX)
    points = project(plane, tips) / 2 if len(tips) else np.zeros((0, 2))
    return image, project(plane, ANCHORS) / 2, points, visible
