// Difference function with cumulative normalization; use the first clear period,
// rather than the strongest spectral bin (often a guqin harmonic).
export function estimatePitch(samples: Float32Array, rate: number): number | null {
  const stride = 4;
  const n = Math.floor(samples.length / stride);
  const x = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < stride; j++) x[i] += samples[i * stride + j] / stride;
    mean += x[i] / n;
  }
  let energy = 0;
  for (let i = 0; i < n; i++) energy += (x[i] - mean) ** 2;
  if (energy / n < 0.000001) return null;

  const minLag = Math.max(2, Math.floor(rate / stride / 700));
  const maxLag = Math.min(Math.ceil(rate / stride / 45), n >> 1);
  const width = n - maxLag;
  const d = new Float32Array(maxLag + 1);
  let sum = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let diff = 0;
    for (let i = 0; i < width; i++) diff += (x[i] - x[i + lag]) ** 2;
    sum += diff;
    d[lag] = sum > 0 ? diff * lag / sum : 1;
  }
  for (let lag = minLag; lag < maxLag; lag++) {
    if (d[lag] >= 0.17 || d[lag] > d[lag + 1]) continue;
    const a = d[lag - 1], b = d[lag], c = d[lag + 1];
    const correction = a + c > 2 * b ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * (a + c - 2*b)))) : 0;
    return rate / (stride * (lag + correction));
  }
  return null;
}

export function semitoneDifference(reference: number, target: number) {
  return 12 * Math.log2(target / reference);
}

export function stablePitch(readings: number[]): number | null {
  if (readings.length < 3) return null;
  const sorted = readings.filter(f => Number.isFinite(f) && f > 0).sort((a, b) => a - b);
  let best: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j < sorted.length && semitoneDifference(sorted[i], sorted[j]) < 0.4) j++;
    if (j - i > best.length) best = sorted.slice(i, j);
  }
  return best.length >= 3 && best.length >= Math.ceil(sorted.length * 0.65)
    ? best[Math.floor(best.length / 2)] : null;
}
