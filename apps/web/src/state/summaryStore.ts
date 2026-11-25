import { create } from 'zustand';

/**
 * Lightweight cross-screen counts for header/bottom-nav badges (rentals done,
 * refills waiting, GPS on-duty, label overrides). Screens that already fetch
 * the underlying data push updates here rather than every nav render
 * re-fetching everything just to size a badge.
 */
interface SummaryState {
  rentalsTotal: number;
  rentalsDone: number;
  pendingRefills: number;
  pendingBranded: number;
  pendingProducts: number;
  customersCount: number;
  gpsOn: boolean;
  /* v113 (WT-15): the technician's two sections. */
  techFilterService: number;
  techInstallations: number;
  /* PH-MENUS: Call-outs and Dispensers. */
  techCallouts: number;
  techDispensers: number;
  /* When the counts were last read from the server (null: not yet). */
  countsAt: string | null;
  setTechCounts: (filterService: number, installations: number, callouts?: number, dispensers?: number) => void;
  setCountsAt: (at: string) => void;
  setRentals: (total: number, done: number) => void;
  setPendingRefills: (n: number) => void;
  setPendingBranded: (n: number) => void;
  setPendingProducts: (n: number) => void;
  setCustomersCount: (n: number) => void;
  setGpsOn: (on: boolean) => void;
}

export const useSummaryStore = create<SummaryState>((set) => ({
  rentalsTotal: 0,
  rentalsDone: 0,
  pendingRefills: 0,
  pendingBranded: 0,
  pendingProducts: 0,
  customersCount: 0,
  gpsOn: false,
  techFilterService: 0,
  techInstallations: 0,
  techCallouts: 0,
  techDispensers: 0,
  countsAt: null,
  setTechCounts: (techFilterService, techInstallations, techCallouts = 0, techDispensers = 0) => set({ techFilterService, techInstallations, techCallouts, techDispensers }),
  setCountsAt: (countsAt) => set({ countsAt }),
  setRentals: (rentalsTotal, rentalsDone) => set({ rentalsTotal, rentalsDone }),
  setPendingRefills: (pendingRefills) => set({ pendingRefills }),
  setPendingBranded: (pendingBranded) => set({ pendingBranded }),
  setPendingProducts: (pendingProducts) => set({ pendingProducts }),
  setCustomersCount: (customersCount) => set({ customersCount }),
  setGpsOn: (gpsOn) => set({ gpsOn })
}));
