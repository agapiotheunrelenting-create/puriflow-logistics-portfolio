import { useNavigate } from 'react-router-dom';
import { getSurveys } from '../api/endpoints';
import { useLiveData } from '../hooks/useLiveData';

/* Ops release 12: site evaluations — the call-outs to evaluate and the notebooks. PH-MENUS (the owner, 15 November): they
   belong to Installations ("installations and site evaluations"), and Home keeps the same card as today's way in. */
export function SiteEvaluationsCard({ testid = 'home-surveys' }: { testid?: string }) {
  const navigate = useNavigate();
  const surveys = useLiveData('tech-surveys', getSurveys, 60_000);
  const open = (surveys.data?.surveys ?? []).filter((x) => !['approved', 'blocked'].includes(x.status)).length;
  const callOuts = surveys.data?.callOuts.length ?? 0;
  return (
    <div className="card row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }} data-testid={testid}>
      <div style={{ flex: '1 1 160px', minWidth: 0 }}>
        <div className="kicker">Site evaluations</div>
        <div style={{ font: '600 15px/1.35 Inter', color: 'var(--pf-ink)', marginTop: 4 }} data-testid={`${testid}-count`}>
          {!surveys.loaded ? 'Loading…' : `${open} open${callOuts ? ` · ${callOuts} call-out${callOuts === 1 ? '' : 's'} to start` : ''}`}
        </div>
      </div>
      <button className="btn-outline-action btn" style={{ width: 'auto' }} data-testid={`${testid}-open`} onClick={() => navigate('/technician/surveys')}>Open</button>
    </div>
  );
}
