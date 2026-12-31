/** 带线性阻力、重力和风的运动解析解。必须与 SparkSystem 的着色器保持一致。 */
export const GRAVITY = -9.81;
export const WIND = { x: 0.7, z: 0.15 };
export const MIN_DRAG = 0.01;

export function axisAt(p0: number, v0: number, accel: number, drag: number, t: number): number {
  const k = Math.max(drag, MIN_DRAG);
  const term = accel / k;
  return p0 + term * t + ((v0 - term) * (1 - Math.exp(-k * t))) / k;
}

export function positionAt(
  p: { x: number; y: number; z: number }, vx: number, vy: number, vz: number,
  drag: number, grav: number, t: number,
) {
  const k = Math.max(drag, MIN_DRAG);
  return {
    x: axisAt(p.x, vx, k * WIND.x * grav, k, t),
    y: axisAt(p.y, vy, GRAVITY * grav, k, t),
    z: axisAt(p.z, vz, k * WIND.z * grav, k, t),
  };
}

/** 在 maxT 之前落地则返回落地时间，否则返回 maxT */
export function landingTime(y0: number, vy: number, drag: number, grav: number, maxT: number): number {
  const y = (t: number) => axisAt(y0, vy, GRAVITY * grav, drag, t);
  if (y(maxT) >= 0) return maxT;
  let lo = 0, hi = maxT;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (y(mid) >= 0) lo = mid; else hi = mid;
  }
  return lo;
}
