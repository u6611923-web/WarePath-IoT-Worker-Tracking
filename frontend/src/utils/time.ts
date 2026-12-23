// "just now", "40 s ago", "5 min ago", "2 h ago", or the date for older times.
export function timeAgo(iso: string | undefined, now = Date.now()): string {
  if (!iso) return "unknown";
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}
