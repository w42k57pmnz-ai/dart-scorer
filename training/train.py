"""Trainiert ein Modell.

  python train.py board    findet die Scheibe (vier Ankerpunkte)
  python train.py tips     findet die Pfeilspitzen in der entzerrten Draufsicht
"""
import argparse
import copy
import csv
import os
import time

import numpy as np
import torch

from darts import limits, synth
from darts.dataset import (CHANNELS, SIZES, VOTE_SCALE, DartDataset, board_to_view, load_real, prepare, real_items, to_tensor)
from darts.geometry import label_at, project
from darts.model import PointNet, find_points, find_tips, focal_loss, tips_loss


def validation_samples(task, size, count):
    """Nie trainierte Bilder: künstliche (die Hälfte mit eng steckenden Pfeilen) und eigene Fotos."""
    made = (synth.render(np.random.default_rng((999, i)), 800, tight=i % 2 == 1) for i in range(count))
    sets = {"": [prepare(task, *r, size) for r in made]}
    real = [prepare(task, *load_real(i), size) for i in real_items(validation=True)]
    return sets | ({"echt_": real} if real else {})


@torch.no_grad()
def evaluate(model, task, samples, size, device):
    model.eval()
    errors, perfect, found, wanted, wrong = [], 0, 0, 0, 0
    hidden = np.zeros(3, int)  # verdeckte Spitzen: Anzahl, gefunden, davon ohne Stimmen gefunden
    to_board = np.linalg.inv(board_to_view(size))
    for image, points, visible, mm in samples:
        output = model(to_tensor(image)[None].to(device))[0]
        if task == "board":
            guess = [find_points(channel, 1, 0.0) for channel in output]
            distance = [np.hypot(g[0][0] - x, g[0][1] - y) * mm for g, (x, y) in zip(guess, points)]
            errors += distance
            perfect += max(distance) < 4
            continue
        guess = np.array([p[:2] for p in find_tips(output, mm, VOTE_SCALE)]).reshape(-1, 2)
        if visible is not None:
            direct = np.array([p[:2] for p in find_tips(output, mm, VOTE_SCALE, use_votes=False)]).reshape(-1, 2)
            numbers = np.asarray(visible)
            for i, (x, y) in enumerate(points, 1):
                if numbers[min(size - 1, int(y)), min(size - 1, int(x))] in (0, i):
                    continue
                hits = [bool(len(g)) and np.hypot(*(g - [x, y]).T).min() * mm < 8 for g in (guess, direct)]
                hidden += [1, *hits]
        free = list(range(len(guess)))
        for point in points:
            distance = [np.hypot(*(guess[i] - point)) * mm for i in free]
            if distance and min(distance) < 8:
                errors.append(min(distance))
                free.pop(int(np.argmin(distance)))
                found += 1
        wanted += len(points)
        wrong += len(free)
        fields = [sorted(label_at(*p) for p in project(to_board, q)) if len(q) else [] for q in (guess, points)]
        perfect += fields[0] == fields[1]
    result = {"fehler_mm": float(np.median(errors)) if errors else float("nan"), "bilder_richtig": perfect / len(samples)}
    if task == "tips":
        result |= {"gefunden": found / max(1, wanted), "falsche": wrong / len(samples)}
        if hidden[0]:
            result |= {"verdeckt_gefunden": hidden[1] / hidden[0], "verdeckt_ohne_stimmen": hidden[2] / hidden[0]}
    return result


def save(path, content):
    """Erst daneben schreiben, dann ersetzen: Es gibt immer nur best.pt und last.pt."""
    temporary = path.with_suffix(".tmp")
    torch.save(content, temporary)
    os.replace(temporary, path)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("task", choices=SIZES)
    parser.add_argument("--steps", type=int, default=20000)
    parser.add_argument("--batch", type=int, default=12)
    parser.add_argument("--size", type=int)
    parser.add_argument("--workers", type=int, default=min(8, (os.cpu_count() or 2) - 2))
    parser.add_argument("--every", type=int, default=1000, help="Prüfung alle n Schritte")
    parser.add_argument("--val", type=int, default=100, help="Anzahl künstlicher Prüfbilder")
    args = parser.parse_args()

    size = args.size or SIZES[args.task]
    if size % 32:
        parser.error("--size muss durch 32 teilbar sein")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    limits.check()
    folder = limits.RUNS / args.task
    folder.mkdir(parents=True, exist_ok=True)

    torch.manual_seed(0)
    model = PointNet(CHANNELS[args.task]).to(device)
    # Gleitender Mittelwert der Gewichte: ruhigeres und meist besseres Ergebnis.
    smooth = copy.deepcopy(model).requires_grad_(False)
    optimizer = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-3)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 2e-3, total_steps=args.steps, pct_start=0.1)
    scaler = torch.cuda.amp.GradScaler(enabled=device == "cuda")
    real = real_items(validation=False)
    data = DartDataset(args.task, args.steps * args.batch, size, real)
    loader = torch.utils.data.DataLoader(data, args.batch, num_workers=args.workers, pin_memory=device == "cuda")
    sets = validation_samples(args.task, size, args.val)
    print(f"{args.task} auf {device}, {sum(p.numel() for p in model.parameters()) / 1e6:.1f} Mio. Parameter")
    print(f"Training: {len(real)} eigene Bilder (Anteil {data.real_share:.0%}), Rest künstlich. "
          f"Prüfung: {' + '.join(str(len(s)) for s in sets.values())} Bilder (künstlich + eigene).", flush=True)

    best, losses, start = -1.0, [], time.time()
    with open(folder / "verlauf.csv", "w", newline="") as log:
        writer = None
        for step, (images, target) in enumerate(loader, 1):
            model.train()
            images, target = images.to(device, non_blocking=True), target.to(device, non_blocking=True)
            with torch.autocast(device, enabled=device == "cuda"):
                logits = model(images)
            loss = (tips_loss if args.task == "tips" else focal_loss)(logits, target)
            optimizer.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5)
            scaler.step(optimizer)
            scaler.update()
            schedule.step()
            with torch.no_grad():
                keep = min(0.998, step / (step + 20))
                for s, m in zip(smooth.state_dict().values(), model.state_dict().values()):
                    s.copy_(torch.lerp(m, s, keep) if s.is_floating_point() else m)
            losses.append(loss.item())
            if step % args.every and step != args.steps:
                continue

            limits.check()
            results = {name: evaluate(smooth, args.task, s, size, device) for name, s in sets.items()}
            result = {name + k: v for name, r in results.items() for k, v in r.items()}
            row = {"schritt": step, "verlust": float(np.mean(losses)), **result}
            losses = []
            writer = writer or csv.DictWriter(log, row)
            if log.tell() == 0:
                writer.writeheader()
            writer.writerow(row)
            log.flush()
            print("  ".join(f"{k} {v:.3f}" if isinstance(v, float) else f"{k} {v}" for k, v in row.items()),
                  f" {(time.time() - start) / 60:.1f} min", flush=True)
            state = {"task": args.task, "size": size, "model": smooth.state_dict(), "result": row}
            save(folder / "last.pt", state)
            # Nur künstliche Bilder entscheiden, sonst wären die eigenen Prüffotos kein ehrlicher Test mehr.
            score = results[""]["bilder_richtig"] - 0.001 * np.nan_to_num(results[""]["fehler_mm"], nan=100)
            if score > best:
                best = score
                save(folder / "best.pt", state)
    print(f"Fertig. Bestes Modell: {folder / 'best.pt'}")


if __name__ == "__main__":
    main()
