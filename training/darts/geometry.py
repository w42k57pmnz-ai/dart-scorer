"""Scheibengeometrie in mm, Ursprung im Bull, y nach oben. Muss zu src/core/board.ts passen."""
import numpy as np

SEGMENTS = (20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5)
INNER_BULL, OUTER_BULL = 6.35, 15.9
TRIPLE_INNER, TRIPLE_OUTER = 97.0, 107.0
DOUBLE_INNER, DOUBLE_OUTER = 160.0, 170.0
ANCHOR_NAMES = ("5 | 20", "13 | 6", "17 | 3", "8 | 11")


def on_board(radius, degrees):
    a = np.radians(degrees)
    return np.stack([radius * np.sin(a), radius * np.cos(a)], axis=-1)


ANCHORS = on_board(DOUBLE_OUTER, np.array([-9.0, 81.0, 171.0, 261.0]))


def homography(src, dst):
    """3x3-Matrix, die vier Punkte src auf dst abbildet."""
    rows, rhs = [], []
    for (x, y), (u, v) in zip(np.asarray(src, float), np.asarray(dst, float)):
        rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        rhs += [u, v]
    return np.append(np.linalg.solve(np.array(rows), np.array(rhs)), 1.0).reshape(3, 3)


def project(matrix, points):
    points = np.asarray(points, float).reshape(-1, 2)
    p = np.c_[points, np.ones(len(points))] @ matrix.T
    return p[:, :2] / p[:, 2:]


def label_at(x, y):
    r = float(np.hypot(x, y))
    if r > DOUBLE_OUTER:
        return "MISS"
    if r <= INNER_BULL:
        return "BULL"
    if r <= OUTER_BULL:
        return "25"
    segment = SEGMENTS[int((np.degrees(np.arctan2(x, y)) + 369) // 18) % 20]
    ring = "D" if r >= DOUBLE_INNER else "T" if TRIPLE_INNER <= r <= TRIPLE_OUTER else "S"
    return f"{ring}{segment}"
