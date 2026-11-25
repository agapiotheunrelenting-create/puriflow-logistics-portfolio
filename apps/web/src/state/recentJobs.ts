/* v140 (the review, §56.3, for the phone): the last five jobs this login opened, on this phone, for Home's
   "Recently opened". Kept beside the jobs the phone already holds for working without signal. */
export type RecentJob = { orderId: string; name: string; reference: string; path: string; at: number };
const KEY = (driverId: string) => `puriflow:recent-jobs:${driverId}`;

export function recentJobs(driverId?: string | null): RecentJob[] {
  if (!driverId) return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY(driverId)) || '[]');
    return Array.isArray(v) ? v.filter((j) => j && typeof j.orderId === 'string' && typeof j.path === 'string').slice(0, 5) : [];
  } catch { return []; }
}

export function noteRecentJob(driverId: string | null | undefined, job: Omit<RecentJob, 'at'>) {
  if (!driverId || !job.orderId) return;
  const next = [{ ...job, at: Date.now() }, ...recentJobs(driverId).filter((j) => j.orderId !== job.orderId)].slice(0, 5);
  try { localStorage.setItem(KEY(driverId), JSON.stringify(next)); } catch { /* this visit only */ }
}
