/** Verlet 绳：第 0 个点固定在挂钩上，用来让整挂鞭炮甩动 */
export class Rope {
  readonly p: Float32Array;
  private o: Float32Array;
  private acc = 0;
  private static H = 1 / 120;
  constructor(readonly n: number, readonly gap: number) {
    this.p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.p[i * 3 + 1] = -i * gap;
    this.o = this.p.slice();
  }
  get length() { return (this.n - 1) * this.gap; }

  /** 在离挂钩 s 米处推一把，速度单位 m/s */
  kick(s: number, x: number, y: number, z: number) {
    const c = s / this.gap;
    for (let i = Math.max(1, Math.floor(c) - 1); i <= Math.min(this.n - 1, Math.ceil(c) + 1); i++) {
      const w = Math.max(0, 1 - Math.abs(i - c) / 2) * Rope.H;
      this.o[i * 3]! -= x * w; this.o[i * 3 + 1]! -= y * w; this.o[i * 3 + 2]! -= z * w;
    }
  }
  update(dt: number) {
    const { p, o, n, gap } = this, h = Rope.H;
    for (this.acc = Math.min(this.acc + dt, 0.1); this.acc >= h; this.acc -= h) {
      for (let i = 3; i < n * 3; i++) {
        const v = (p[i]! - o[i]!) * 0.992;
        o[i] = p[i]!;
        p[i]! += v - (i % 3 === 1 ? 9.81 * h * h : 0);
      }
      for (let it = 0; it < 14; it++) for (let i = 1; i < n; i++) {
        const a = i * 3 - 3, b = i * 3, dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!;
        const l = Math.hypot(dx, dy, dz) || 1e-6, k = (l - gap) / l * (i === 1 ? 1 : 0.5);
        if (i > 1) { p[a]! += dx * k; p[a + 1]! += dy * k; p[a + 2]! += dz * k; }
        p[b]! -= dx * k; p[b + 1]! -= dy * k; p[b + 2]! -= dz * k;
      }
    }
  }
  /** 离挂钩 s 米处的位置写入 out，返回该处朝下的单位方向 */
  at(s: number, out: { set(x: number, y: number, z: number): unknown }, dir: { set(x: number, y: number, z: number): unknown }) {
    const f = Math.max(0, Math.min(this.n - 1.0001, s / this.gap)), i = Math.floor(f), t = f - i, a = i * 3, b = a + 3, p = this.p;
    const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!, l = Math.hypot(dx, dy, dz) || 1;
    out.set(p[a]! + dx * t, p[a + 1]! + dy * t, p[a + 2]! + dz * t);
    dir.set(dx / l, dy / l, dz / l);
  }
}
