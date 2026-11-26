type Connection = { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean };
export function historyPageSize(connection?: Connection, lastPageMs?: number): 25 | 50 {
  if (connection?.saveData || /^(slow-2g|2g|3g)$/.test(connection?.effectiveType || '') ||
    (connection?.downlink !== undefined && connection.downlink < 3) || (connection?.rtt !== undefined && connection.rtt > 300)) return 25;
  if (lastPageMs !== undefined) return lastPageMs <= 1500 ? 50 : 25;
  return connection?.effectiveType === '4g' && (connection.downlink ?? 0) >= 3 ? 50 : 25;
}
export function compareMessages(a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) {
  const milliseconds = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (milliseconds) return milliseconds;
  const fraction = (date: string) => (date.match(/\.(\d+)/)?.[1] || '').padEnd(6,'0').slice(3,6);
  return fraction(a.createdAt).localeCompare(fraction(b.createdAt)) || a.id.localeCompare(b.id);
}
