import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router';
import { ErrorMessage } from './components/ErrorMessage';
import { LoginPage } from './features/auth/LoginPage';
import { SetPasswordPage } from './features/auth/SetPasswordPage';
import { SignupPage } from './features/signup/SignupPages';
import { useMe } from './features/auth/session';
import { AttendancePage } from './features/attendance/AttendancePage';
import { RosterPage } from './features/attendance/RosterPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { PortalPage } from './features/portal/PortalPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { CheckinDisplayPage, CheckinPage } from './features/checkin/CheckinPages';
import { SchedulePage } from './features/schedule/SchedulePage';
import { InboxPage } from './features/feedback/FeedbackPages';
import { FinancePage } from './features/finance/FinancePage';
import { HomePage } from './features/home/HomePage';
import { Layout, useAccess } from './features/home/Layout';
import { ImportPage } from './features/members/ImportPage';
import { MemberPage } from './features/members/MemberPage';
import { MembersPage } from './features/members/MembersPage';
import { PaymentsPage } from './features/payments/PaymentsPage';
import { PlatformPage } from './features/platform/PlatformPage';
import { StaffPage } from './features/staff/StaffPage';

/**
 * Gate for everything behind login. Reads the session from the query cache, so logging in or out
 * re-renders this one element instead of rebuilding the router (an earlier version rebuilt the
 * router per session, which needed a memo keyed on identity and reset navigation on refetch).
 */
function RequireSession() {
  const me = useMe();
  if (me.isPending) return null;
  if (me.isError) {
    return (
      <main className="p-6">
        <ErrorMessage error={me.error} />
      </main>
    );
  }
  return me.data ? <Outlet /> : <LoginPage />;
}

/**
 * Staff land on today's classes, the screen used most at the gym; members and guardians on their
 * portal. Anyone else (a platform admin with no gym role) gets the home page with the gym switcher.
 */
function Start() {
  const access = useAccess();
  if (access.staff) return <AttendancePage />;
  return access.member ? <PortalPage /> : <HomePage />;
}

const router = createBrowserRouter([
  // Reachable with or without a session: a staff member opens their setup link while logged out.
  { path: '/set-password', element: <SetPasswordPage /> },
  // Public sign-up page: no session needed.
  { path: '/registro/:slug', element: <SignupPage /> },
  {
    element: <RequireSession />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <Start /> },
          { path: 'attendance/:scheduleId', element: <RosterPage /> },
          { path: 'members', element: <MembersPage /> },
          { path: 'members/new', element: <MembersPage creating /> },
          { path: 'members/import', element: <ImportPage /> },
          { path: 'members/:id', element: <MemberPage /> },
          { path: 'payments', element: <PaymentsPage /> },
          { path: 'summary', element: <DashboardPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'schedule', element: <SchedulePage /> },
          { path: 'inbox', element: <InboxPage /> },
          { path: 'finance', element: <FinancePage /> },
          { path: 'checkin', element: <CheckinPage /> },
          { path: 'checkin/display', element: <CheckinDisplayPage /> },
          { path: 'staff', element: <StaffPage /> },
          { path: 'platform', element: <PlatformPage /> },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
