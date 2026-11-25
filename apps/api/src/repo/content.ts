import type { ContentLabelKey, ContentLabels } from '@puriflow/shared';
import { CONTENT_LABEL_KEYS } from '@puriflow/shared';
import { pool } from '../db/pool.js';

export async function getContentLabels(): Promise<ContentLabels> {
  const { rows } = await pool.query<{ key: string; value: string }>('select key, value from content_labels');
  const out: ContentLabels = {};
  for (const r of rows) {
    if ((CONTENT_LABEL_KEYS as readonly string[]).includes(r.key)) {
      out[r.key as ContentLabelKey] = r.value;
    }
  }
  return out;
}

export async function setContentLabel(key: ContentLabelKey, value: string, updatedBy: string): Promise<void> {
  if (value === '') {
    await pool.query('delete from content_labels where key = $1', [key]);
    return;
  }
  await pool.query(
    `insert into content_labels (key, value, updated_by, updated_at) values ($1,$2,$3, now())
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [key, value, updatedBy]
  );
}

export async function resetContentLabels(): Promise<void> {
  await pool.query('delete from content_labels');
}
