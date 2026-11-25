import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../state/authStore';
import { recentJobs } from '../state/recentJobs';

/* v140: Home's "Recently opened" — a tap back into a job. */
export function RecentJobs() {
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.driver?.id);
  const jobs = recentJobs(me);
  if (!jobs.length) return null;
  return (
    <div className="card stack--sm" data-testid="recent-jobs" style={{ padding: 16 }}>
      <div className="kicker">Recently opened</div>
      {jobs.map((j) => (
        <button key={j.orderId} type="button" className="recent-job" data-testid="recent-job" onClick={() => navigate(j.path)}>
          <span className="recent-job__name">{j.name || j.reference}</span>
          <span className="recent-job__ref">{j.reference}</span>
        </button>
      ))}
    </div>
  );
}
