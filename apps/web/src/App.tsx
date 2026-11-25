import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './layout/AppShell';
import { ProtectedRoute, roleHomePath } from './components/ProtectedRoute';
import { useAppStore, resolveThemeAttr } from './state/appStore';
import { useAuthStore } from './state/authStore';
import { useContentLabelsStore } from './state/contentLabelsStore';
import { startOfflineSyncListener } from './state/offlineQueue';
import { startJobCardOfflineSyncListener } from './state/jobCardOfflineQueue';
import { startSurveySyncListener } from './state/surveyStore';
import { startSessionGuard } from './state/sessionGuard';
import { UpdateBanner } from './components/UpdateBanner';

import { LoginScreen } from './screens/LoginScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { RunSheetScreen } from './screens/RunSheetScreen';
import { OrderListScreen } from './screens/OrderListScreen';
import { TechnicianOrdersScreen } from './screens/TechnicianOrdersScreen';
import { TechnicianHomeScreen } from './screens/TechnicianHomeScreen';
import { JobCardScreen } from './screens/JobCardScreen';
import { JobCardSummaryScreen } from './screens/JobCardSummaryScreen';
import { JobCardNoteScreen } from './screens/JobCardNoteScreen';
import { CustomerScreen } from './screens/CustomerScreen';
import { FulfilScreen } from './screens/FulfilScreen';
import { SignScreen } from './screens/SignScreen';
import { SummaryScreen } from './screens/SummaryScreen';
import { NoteScreen } from './screens/NoteScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { HowItWorksScreen } from './screens/HowItWorksScreen';
import { TrainingScreen } from './screens/TrainingScreen';
import { AccountScreen } from './screens/AccountScreen';
import { InstallScreen } from './screens/InstallScreen';
import { MgmtOverviewScreen } from './screens/mgmt/OverviewScreen';
import { MgmtCustomersScreen } from './screens/mgmt/CustomersScreen';
import { MgmtCustomerRecordScreen } from './screens/mgmt/CustomerRecordScreen';
import { MgmtTrackingScreen } from './screens/mgmt/TrackingScreen';
import { MgmtContentScreen } from './screens/mgmt/ContentEditorScreen';
import { MgmtHistoryScreen } from './screens/mgmt/HistoryScreen';
import { TeamChatScreen } from './screens/TeamChatScreen';
import { PasswordsScreen } from './screens/mgmt/PasswordsScreen';
import { DevicesScreen } from './screens/mgmt/DevicesScreen';
import { NoAccessScreen } from './screens/NoAccessScreen';
import { useDeviceLock } from './state/deviceLock';
import { apiFetch } from './api/client';
import { WarehouseCountScreen } from './screens/WarehouseCountScreen';
import { SupplyCollectionsScreen } from './screens/SupplyCollectionsScreen';
import { WorkshopScreen } from './screens/WorkshopScreen';
import { FuelScreen } from './screens/FuelScreen';
import { SopsScreen } from './screens/SopsScreen';
import { SurveysScreen } from './screens/SurveysScreen';
import { SurveyScreen } from './screens/SurveyScreen';
import { DesignBoardScreen } from './screens/mgmt/DesignBoardScreen';


export default function App() {
  const theme = useAppStore((s) => s.theme);
  const driver = useAuthStore((s) => s.driver);
  /* Ops v192.11: a worker's view on a manager's device sends nothing kept on this device as the worker. */
  const viewing = useAuthStore((s) => !!s.viewing);
  /* G1: a driver's kept deliveries go once the van is verified — the send starts again at that moment. */
  const vanReady = useAuthStore((s) => s.vehicleVerified);
  const fetchLabels = useContentLabelsStore((s) => s.fetch);

  useEffect(() => {
    const attr = resolveThemeAttr(theme);
    if (attr) document.documentElement.setAttribute('data-theme', attr);
    else document.documentElement.removeAttribute('data-theme');
  }, [theme]);

  // Announce this tab once on boot: any other tab already signed in on this device stands down.
  useEffect(() => startSessionGuard(), []);

  /* Only registered devices (the owner, 14 November 2026). Not signed in: asked once on opening, and nothing shows until
     the server answers (three seconds at most), so a device the lock keeps out never sees the sign-in; it sees only
     "Sorry, you don't have access.". Signed in: the server decides at the next call (a session from before the lock is
     let in there), and any refused call shows the same page. */
  const refused = useDeviceLock((s) => s.refused);
  const [asked, setAsked] = useState(() => !!useAuthStore.getState().refreshToken);
  useEffect(() => {
    if (asked) return;
    const wait = window.setTimeout(() => setAsked(true), 3000);
    apiFetch<{ lock: boolean; registered: boolean }>('/device/status')
      .then((s) => { if (s.lock && !s.registered) useDeviceLock.getState().refuse(); })
      .catch(() => undefined)
      .finally(() => { window.clearTimeout(wait); setAsked(true); });
    return () => window.clearTimeout(wait);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!driver) return;
    fetchLabels().catch(() => undefined);
  }, [driver, fetchLabels]);

  useEffect(() => {
    // Both drivers and technicians complete orders in the field and benefit from an offline
    // queue; management never completes an order, so it never needs either listener. Each
    // queue only ever holds entries for its own role's screens, so running both is harmless.
    if (!driver || driver.role === 'management' || viewing) return;
    const stopDelivery = startOfflineSyncListener();
    const stopJobCard = startJobCardOfflineSyncListener();
    /* CO-7b: a technician's notebooks send their waiting photos and saves from anywhere in the app. */
    const stopSurveys = driver.role === 'technician' ? startSurveySyncListener() : () => undefined;
    return () => {
      stopDelivery();
      stopJobCard();
      stopSurveys();
    };
  }, [driver, viewing, vanReady]);

  if (refused) return <NoAccessScreen />;
  if (!asked) return null;

  return (
    <>
    <UpdateBanner />
    <Routes>
      <Route path="/login" element={<LoginScreen />} />
      {/* Anyone, signed in or not: how to install the app, and the link to
          send to a driver's phone (v88). */}
      <Route path="/install" element={<InstallScreen />} />

      <Route element={<ProtectedRoute role="driver" />}>
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<DashboardScreen />} />
          <Route path="/run-sheet" element={<RunSheetScreen />} />
          <Route path="/refill" element={<OrderListScreen kind="refill" />} />
          {/* Two sections, not two headings inside one list: branded water
              supply and product orders are different work, and a branded
              run the customer is collecting is not a delivery at all. */}
          <Route path="/branded" element={<OrderListScreen kind="other" category="branded_water" />} />
          <Route path="/products" element={<OrderListScreen kind="other" category="product" />} />
          {/* Kept so a bookmarked link still lands somewhere sensible. */}
          <Route path="/other" element={<Navigate to="/products" replace />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute role="technician" />}>
        <Route element={<AppShell />}>
          <Route path="/technician" element={<TechnicianHomeScreen />} />
          <Route path="/technician/filter-service" element={<TechnicianOrdersScreen category="filter_service" />} />
          <Route path="/technician/installations" element={<TechnicianOrdersScreen category="installation" />} />
          <Route path="/technician/callouts" element={<TechnicianOrdersScreen category="callout" />} />
          <Route path="/technician/dispensers" element={<TechnicianOrdersScreen category="dispenser" />} />
          <Route path="/jobcard/:orderId" element={<JobCardScreen />} />
          <Route path="/jobcard-summary/:orderId" element={<JobCardSummaryScreen />} />
          {/* Ops release 12: site evaluations — the technician's notebook on site. */}
          <Route path="/technician/surveys" element={<SurveysScreen />} />
          <Route path="/technician/surveys/:id" element={<SurveyScreen />} />
        </Route>
        {/* Printable sheet: same bare-chrome treatment as the driver's delivery note. */}
        <Route path="/jobcard-note/:orderId" element={<AppShell />}>
          <Route index element={<JobCardNoteScreen />} />
        </Route>
      </Route>

      {/* Shared by driver and technician: the fulfilment flow itself doesn't care which
          narrow role is walking through it, only which orders that role was allowed to open. */}
      <Route element={<ProtectedRoute role={['driver', 'technician']} />}>
        <Route element={<AppShell />}>
          <Route path="/customer/:orderId" element={<CustomerScreen />} />
          <Route path="/fulfil/:orderId" element={<FulfilScreen />} />
          <Route path="/sign/:orderId" element={<SignScreen />} />
          <Route path="/summary/:orderId" element={<SummaryScreen />} />
          <Route path="/history/:customerId" element={<HistoryScreen />} />
          <Route path="/how-it-works" element={<HowItWorksScreen />} />
        </Route>
        <Route path="/note/:orderId" element={<AppShell />}>
          <Route index element={<NoteScreen />} />
        </Route>
      </Route>

      {/* Every role: who is signed in, change my password, log out. */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/account" element={<AccountScreen />} />
          {/* v97: tutorials & training, for every role. */}
          <Route path="/training" element={<TrainingScreen />} />
          {/* Ops v99 (§17): the team chat with the office, for every role. */}
          <Route path="/chat" element={<TeamChatScreen />} />
          {/* Ops v192.12: the SOPs for this login's work, from the office. */}
          <Route path="/sops" element={<SopsScreen />} />
          <Route path="/sops/:slug" element={<SopsScreen />} />
        </Route>
      </Route>

      {/* v114: fuel consumption — drivers, and technicians who drive. */}
      <Route element={<ProtectedRoute role={['driver', 'technician', 'management']} />}>
        <Route element={<AppShell />}>
          <Route path="/fuel" element={<FuelScreen />} />
        </Route>
      </Route>

      {/* Ops v195: Supply Collections — a purchase order fetched from the supplier. */}
      <Route element={<ProtectedRoute role={['driver', 'management']} />}>
        <Route element={<AppShell />}>
          <Route path="/collections" element={<SupplyCollectionsScreen />} />
        </Route>
      </Route>

      {/* v105: the Warehouse Coordinator's count (management may open it too). */}
      <Route element={<ProtectedRoute role={['coordinator', 'management']} />}>
        <Route element={<AppShell />}>
          <Route path="/warehouse" element={<WarehouseCountScreen />} />
        </Route>
      </Route>

      {/* Ops v148: the Workshop's repairs (management may open it too). */}
      <Route element={<ProtectedRoute role={['workshop', 'management']} />}>
        <Route element={<AppShell />}>
          <Route path="/workshop" element={<WorkshopScreen />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute role="management" />}>
        <Route element={<AppShell />}>
          <Route path="/mgmt" element={<MgmtOverviewScreen />} />
          <Route path="/mgmt/customers" element={<MgmtCustomersScreen />} />
          <Route path="/mgmt/customers/:id" element={<MgmtCustomerRecordScreen />} />
          <Route path="/mgmt/tracking" element={<MgmtTrackingScreen />} />
          <Route path="/mgmt/content" element={<MgmtContentScreen />} />
          <Route path="/mgmt/passwords" element={<PasswordsScreen />} />
          <Route path="/mgmt/devices" element={<DevicesScreen />} />
          <Route path="/mgmt/history" element={<MgmtHistoryScreen />} />
          {/* L1: the shared components, for the design review (not in the menu). */}
          <Route path="/mgmt/design" element={<DesignBoardScreen />} />
        </Route>
      </Route>

      <Route path="/" element={<Navigate to={driver ? roleHomePath(driver.role) : '/login'} replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
