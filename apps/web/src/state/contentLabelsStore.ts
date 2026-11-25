import { create } from 'zustand';
import { CONTENT_LABEL_DEFAULTS, type ContentLabelKey, type ContentLabels } from '@puriflow/shared';
import { getContentLabels } from '../api/endpoints';

interface ContentLabelsState {
  labels: ContentLabels;
  loaded: boolean;
  fetch: () => Promise<void>;
  setLocal: (labels: ContentLabels) => void;
}

export const useContentLabelsStore = create<ContentLabelsState>((set) => ({
  labels: {},
  loaded: false,
  fetch: async () => {
    const { labels } = await getContentLabels();
    set({ labels, loaded: true });
  },
  setLocal: (labels) => set({ labels, loaded: true })
}));

export function useLabel(key: ContentLabelKey): string {
  return useContentLabelsStore((s) => s.labels[key] || CONTENT_LABEL_DEFAULTS[key]);
}
