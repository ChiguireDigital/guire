export function getLadder(percent?: number | null) {
  if (percent === null || percent === undefined) {
    return { label: 'Sin datos', color: '#cbd5e1', bg: 'rgba(148,163,184,.12)', border: 'rgba(148,163,184,.25)' };
  }
  if (percent < 5) return { label: 'Ultra raro', color: '#f0abfc', bg: 'rgba(192,38,211,.16)', border: 'rgba(192,38,211,.35)' };
  if (percent < 15) return { label: 'Muy raro', color: '#fda4af', bg: 'rgba(244,63,94,.14)', border: 'rgba(244,63,94,.3)' };
  if (percent < 30) return { label: 'Raro', color: '#fcd34d', bg: 'rgba(251,191,36,.13)', border: 'rgba(251,191,36,.28)' };
  if (percent < 60) return { label: 'Poco común', color: '#93c5fd', bg: 'rgba(59,130,246,.14)', border: 'rgba(59,130,246,.28)' };
  return { label: 'Común', color: '#cbd5e1', bg: 'rgba(148,163,184,.12)', border: 'rgba(148,163,184,.22)' };
}
