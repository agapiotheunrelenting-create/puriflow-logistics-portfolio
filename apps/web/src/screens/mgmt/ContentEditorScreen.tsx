import { useEffect, useState } from 'react';
import { CONTENT_LABEL_DEFAULTS, CONTENT_LABEL_KEYS, CONTENT_LABEL_TITLES, type ContentLabelKey, type ContentLabels } from '@puriflow/shared';
import { useHeader } from '../../state/chromeStore';
import { useContentLabelsStore } from '../../state/contentLabelsStore';
import { putContentLabels, resetContentLabels } from '../../api/endpoints';

export function MgmtContentScreen() {
  useHeader('Management', 'Content editor');
  const labels = useContentLabelsStore((s) => s.labels);
  const setLocal = useContentLabelsStore((s) => s.setLocal);
  const [form, setForm] = useState<ContentLabels>(labels);

  useEffect(() => setForm(labels), [labels]);

  async function save() {
    const result = await putContentLabels(form);
    setLocal(result.labels);
  }

  async function restoreDefaults() {
    await resetContentLabels();
    setLocal({});
  }

  return (
    <div className="screen">
      <div className="muted-text">Empty falls back to the default.</div>
      <div className="card stack">
        {CONTENT_LABEL_KEYS.map((key: ContentLabelKey) => (
          <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 6, borderBottom: '1px solid var(--pf-hairline)', paddingBottom: 12 }}>
            <div className="kicker">{CONTENT_LABEL_TITLES[key]}</div>
            <input
              className="input"
              style={{ minHeight: 46 }}
              placeholder={CONTENT_LABEL_DEFAULTS[key]}
              value={form[key] ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
            />
          </div>
        ))}
        <button className="btn-outline-action btn" style={{ width: '100%' }} onClick={restoreDefaults}>
          Restore all defaults
        </button>
        <button className="btn btn-primary" onClick={save}>
          Save changes
        </button>
      </div>
    </div>
  );
}
