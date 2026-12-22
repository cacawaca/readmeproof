export function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// The most similar candidate, or undefined when nothing is similar enough to be a likely typo.
export function closest(word, list) {
  const candidates = [...list];
  let best;
  let bestDistance = Math.max(1, Math.floor(word.length / 4)) + 1;
  for (const candidate of candidates) {
    if (Math.abs(candidate.length - word.length) >= bestDistance) continue;
    const d = distance(word, candidate);
    if (d < bestDistance) { best = candidate; bestDistance = d; }
  }
  if (best) return best;
  const partial = candidates.filter((candidate) => word.length > 3 && candidate.startsWith(word));
  return partial.length === 1 ? partial[0] : undefined;
}
