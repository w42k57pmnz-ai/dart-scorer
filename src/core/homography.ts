export interface Point {
  x: number;
  y: number;
}

/** 3×3-Matrix (zeilenweise), die eine Ebene perspektivisch auf eine andere abbildet. */
export type Homography = readonly number[];

/** Berechnet die Abbildung aus vier Punktpaaren; null, wenn die Punkte entartet liegen. */
export function homography(from: readonly Point[], to: readonly Point[]): Homography | null {
  // Lineares Gleichungssystem mit 8 Unbekannten, letzte Spalte ist die rechte Seite.
  const rows = from.slice(0, 4).flatMap(({ x, y }, i) => {
    const { x: u, y: v } = to[i];
    return [
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v],
    ];
  });
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) {
      if (Math.abs(rows[r][col]) > Math.abs(rows[pivot][col])) pivot = r;
    }
    if (Math.abs(rows[pivot][col]) < 1e-9) return null;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const factor = rows[r][col] / rows[col][col];
      for (let c = col; c < 9; c++) rows[r][c] -= factor * rows[col][c];
    }
  }
  return [...rows.map((row, i) => row[8] / row[i]), 1];
}

export function project(m: Homography, { x, y }: Point): Point {
  const w = m[6] * x + m[7] * y + m[8];
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
}
