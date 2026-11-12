import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router';
import { ErrorMessage } from './components/ErrorMessage';
import { LoginPage } from './features/auth/LoginPage';
import { SetPasswordPage } from './features/auth/SetPasswordPage';
import { useMe } from './features/auth/session';
import { HomePage } from './features/home/HomePage';
import { Layout } from './features/home/Layout';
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

const router = createBrowserRouter([
  // Reachable with or without a session: a staff member opens their setup link while logged out.
  { path: '/set-password', element: <SetPasswordPage /> },
  {
    element: <RequireSession />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <HomePage /> },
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
