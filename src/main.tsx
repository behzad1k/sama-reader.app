import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import AdminApp from '@/pages/admin/AdminApp'
import { NoLinkPage } from '@/pages/reading/LinkStatusPage'
import ReadingApp from '@/pages/reading/ReadingApp'
import { installGlobalErrorReporting } from '@/lib/errorReport'
import './index.css'

installGlobalErrorReporting()

const router = createBrowserRouter([
  // Subscribers: the personal link from the SMS, /r/{token}. The token is
  // random, so no other subscription can be reached by editing the link.
  { path: '/r/:token', element: <ReadingApp /> },
  // Water company staff: review readings, and the reading links / SMS texts.
  { path: '/admin', element: <AdminApp /> },
  { path: '/admin/links', element: <AdminApp view="links" /> },
  // Anything else (/, /request, old links): ask for the SMS link.
  { path: '*', element: <NoLinkPage /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
