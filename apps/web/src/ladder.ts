export type LadderKey = 'ladder.noData' | 'ladder.ultraRare' | 'ladder.veryRare' | 'ladder.rare' | 'ladder.uncommon' | 'ladder.common';

export function getLadder(percent?: number | null): { labelKey: LadderKey; color: string; bg: string; border: string } {
  if (percent === null || percent === undefined) {
    return { labelKey: 'ladder.noData', color: '#cbd5e1', bg: 'rgba(148,163,184,.12)', border: 'rgba(148,163,184,.25)' };
  }
  if (percent < 5) return { labelKey: 'ladder.ultraRare', color: '#f0abfc', bg: 'rgba(192,38,211,.16)', border: 'rgba(192,38,211,.35)' };
  if (percent < 15) return { labelKey: 'ladder.veryRare', color: '#fda4af', bg: 'rgba(244,63,94,.14)', border: 'rgba(244,63,94,.3)' };
  if (percent < 30) return { labelKey: 'ladder.rare', color: '#fcd34d', bg: 'rgba(251,191,36,.13)', border: 'rgba(251,191,36,.28)' };
  if (percent < 60) return { labelKey: 'ladder.uncommon', color: '#93c5fd', bg: 'rgba(59,130,246,.14)', border: 'rgba(59,130,246,.28)' };
  return { labelKey: 'ladder.common', color: '#cbd5e1', bg: 'rgba(148,163,184,.12)', border: 'rgba(148,163,184,.22)' };
}
