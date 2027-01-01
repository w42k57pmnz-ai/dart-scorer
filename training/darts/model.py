"""Kleines U-Net, das für jeden gesuchten Punkt eine Wahrscheinlichkeitskarte ausgibt."""
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F


MIN_GAP_MM = 2.5  # dichter können zwei Spitzen kaum stecken


class Block(nn.Module):
    def __init__(self, a, b, stride=1):
        super().__init__()
        self.conv1 = nn.Conv2d(a, b, 3, stride, 1, bias=False)
        self.norm1 = nn.BatchNorm2d(b)
        self.conv2 = nn.Conv2d(b, b, 3, 1, 1, bias=False)
        self.norm2 = nn.BatchNorm2d(b)
        self.skip = nn.Identity() if a == b and stride == 1 else nn.Conv2d(a, b, 1, stride, bias=False)

    def forward(self, x):
        y = F.relu(self.norm1(self.conv1(x)))
        return F.relu(self.norm2(self.conv2(y)) + self.skip(x))


class PointNet(nn.Module):
    def __init__(self, outputs, widths=(24, 48, 80, 128, 192)):
        super().__init__()
        self.stem = nn.Conv2d(3, widths[0], 3, 2, 1)
        self.first = Block(widths[0], widths[0])
        self.down = nn.ModuleList(Block(a, b, 2) for a, b in zip(widths, widths[1:]))
        self.middle = Block(widths[-1], widths[-1])
        pairs = list(zip(widths[::-1], widths[-2::-1]))
        self.reduce = nn.ModuleList(nn.Conv2d(a, b, 1) for a, b in pairs)
        self.up = nn.ModuleList(Block(b, b) for _, b in pairs)
        self.head = nn.Conv2d(widths[0], outputs, 1)
        nn.init.constant_(self.head.bias, -4.0)

    def forward(self, x):
        x = self.first(F.relu(self.stem(x)))
        skips = []
        for down in self.down:
            skips.append(x)
            x = down(x)
        x = self.middle(x)
        for reduce, up in zip(self.reduce, self.up):
            x = up(F.interpolate(reduce(x), scale_factor=2.0, mode="nearest") + skips.pop())
        return self.head(x)


def focal_loss(logits, target):
    """Focal Loss für Punktkarten (wie bei CenterNet), gemittelt pro Punkt."""
    logits = logits.float()
    p = torch.sigmoid(logits).clamp(1e-5, 1 - 1e-5)
    peak = target == 1
    positive = (1 - p) ** 2 * torch.log(p) * peak
    negative = (1 - target) ** 4 * p**2 * torch.log(1 - p) * ~peak
    return -(positive.sum() + negative.sum()) / peak.sum().clamp(min=1)


def tips_loss(logits, target):
    """Spitzen plus "wo ist ein Pfeil und wo liegt seine Spitze". NaN heißt: bei Fotos unbekannt."""
    loss = focal_loss(logits[:, :1], target[:, :1])
    known = ~torch.isnan(target[:, 1, 0, 0])
    if known.any():
        logits, target = logits[known].float(), target[known]
        weight = torch.tensor(5.0, device=logits.device)
        loss = loss + F.binary_cross_entropy_with_logits(logits[:, 1], target[:, 1], pos_weight=weight)
        dart = target[:, 1:2] > 0.5
        error = F.smooth_l1_loss(logits[:, 2:], target[:, 2:], beta=0.05, reduction="none")
        loss = loss + 2 * (error * dart).sum() / dart.sum().clamp(min=1)
    return loss


def find_tips(logits, mm, vote_scale, limit=3, use_votes=True):
    """Pfeilspitzen (x, y, Sicherheit, geschätzt).

    Sichtbare Spitzen kommen aus der Punktkarte. Zeigen genügend Pfeilpixel gemeinsam auf eine
    Stelle ohne gefundene Spitze, ist diese verdeckt und wird aus den Stimmen geschätzt.
    """
    # Schmale Spitzenwerte und kleiner Mindestabstand, damit dicht steckende Pfeile getrennt bleiben.
    found = []
    for x, y, sure in find_points(logits[0], 12, radius=1):
        if len(found) < limit and all(np.hypot(x - f[0], y - f[1]) * mm > MIN_GAP_MM for f in found):
            found.append((x, y, sure, False))
    if not use_votes:
        return found
    size = logits.shape[-1] * 2
    ys, xs = torch.where(logits[1] > 0)
    if len(xs) == 0:
        return found
    grid = torch.stack([xs, ys], 1) * 2 + 0.5
    target = grid + logits[2:, ys, xs].float().T * size / vote_scale
    near = 7 / mm  # Umkreis, in dem Stimmen zur selben Spitze zählen
    minimum = 120 / (2 * mm) ** 2  # Stimmen, die einer sichtbaren Pfeilfläche von 120 mm² entsprechen
    free = torch.ones(len(target), dtype=torch.bool, device=target.device)
    for x, y, *_ in found:
        free &= (target - target.new_tensor([x, y])).norm(dim=1) > near * 1.5
    while len(found) < limit and free.sum() >= minimum:
        votes = target[free]
        sample = votes[torch.linspace(0, len(votes) - 1, min(len(votes), 200)).long()]
        support = (torch.cdist(sample, votes) < near).sum(1)
        center = sample[support.argmax()]
        for _ in range(3):
            center = votes[(votes - center).norm(dim=1) < near].median(0).values
        count = int(((votes - center).norm(dim=1) < near).sum())
        if count < minimum:
            break
        found.append((float(center[0]), float(center[1]), count / max(1, int(free.sum())), True))
        free &= (target - center).norm(dim=1) > near * 1.5
    return found


def find_points(logits, limit, threshold=0.3, radius=3):
    """Spitzenwerte einer Karte (h, w) als Liste (x, y, Sicherheit) in Eingabepixeln."""
    p = torch.sigmoid(logits.float())
    top = F.max_pool2d(p[None, None], 2 * radius + 1, 1, radius)[0, 0]
    ys, xs = torch.where((p == top) & (p >= threshold))
    order = p[ys, xs].argsort(descending=True)[:limit]
    found = []
    for y, x in zip(ys[order].tolist(), xs[order].tolist()):
        reach = min(2, radius)
        y0, x0 = max(0, y - reach), max(0, x - reach)
        window = p[y0 : y + reach + 1, x0 : x + reach + 1]
        gy = torch.arange(y0, y0 + window.shape[0], device=p.device)
        gx = torch.arange(x0, x0 + window.shape[1], device=p.device)
        total = window.sum()
        cx, cy = (window.sum(0) * gx).sum() / total, (window.sum(1) * gy).sum() / total
        found.append((float(cx) * 2 + 0.5, float(cy) * 2 + 0.5, float(p[y, x])))
    return found
