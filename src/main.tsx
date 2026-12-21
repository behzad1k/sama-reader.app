import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import AdminApp from '@/pages/admin/AdminApp'
import ManagerApp from '@/pages/manager/ManagerApp'
import { NoLinkPage } from '@/pages/reading/LinkStatusPage'
import ReadingApp from '@/pages/reading/ReadingApp'
import { installGlobalErrorReporting } from '@/lib/errorReport'
import './index.css'

installGlobalErrorReporting()

const router = createBrowserRouter([
  // Subscribers: the personal link from the SMS, /r/{token}. The token is
  // random, so no other subscription can be reached by editing the link.
  { path: '/r/:token', element: <ReadingApp /> },
  // Water company staff (by role): dashboard, readings, subscribers, links, users, rules.
  { path: '/admin', element: <AdminApp view="dashboard" /> },
  { path: '/admin/readings', element: <AdminApp view="readings" /> },
  { path: '/admin/subscribers', element: <AdminApp view="subscribers" /> },
  { path: '/admin/links', element: <AdminApp view="links" /> },
  { path: '/admin/orgs', element: <AdminApp view="orgs" /> },
  { path: '/admin/users', element: <AdminApp view="users" /> },
  { path: '/admin/settings', element: <AdminApp view="settings" /> },
  // The manager dashboard (role manager, and admins): verified readings only.
  { path: '/manager', element: <ManagerApp view="overview" /> },
  { path: '/manager/consumption', element: <ManagerApp view="consumption" /> },
  { path: '/manager/photos', element: <ManagerApp view="photos" /> },
  { path: '/manager/rule', element: <ManagerApp view="rule" /> },
  { path: '/manager/final', element: <ManagerApp view="final" /> },
  { path: '/manager/cycles', element: <ManagerApp view="cycles" /> },
  // Anything else (/, /request, old links): ask for the SMS link.
  { path: '*', element: <NoLinkPage /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
