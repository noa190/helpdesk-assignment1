import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { Direction } from 'radix-ui'
import './index.css'
import Layout from './components/Layout.tsx'
import DashboardPage from './pages/DashboardPage.tsx'
import TicketsPage from './pages/TicketsPage.tsx'
import TicketDetailPage from './pages/TicketDetailPage.tsx'
import DbCheckPage from './pages/DbCheckPage.tsx'
import NotFoundPage from './pages/NotFoundPage.tsx'
import LoginPage from './pages/LoginPage.tsx'
import UsersPage from './pages/UsersPage.tsx'
import OutboxPage from './pages/OutboxPage.tsx'
import RequireAuth from './components/RequireAuth.tsx'
import RequireAdmin from './components/RequireAdmin.tsx'

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    // Every page below requires a signed-in user.
    element: <RequireAuth />,
    children: [
      {
        path: '/',
        element: <Layout />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'tickets', element: <TicketsPage /> },
          { path: 'tickets/:id', element: <TicketDetailPage /> },
          { path: 'db-check', element: <DbCheckPage /> },
          {
            // Admin-only pages. The server checks the role on their API endpoints too.
            element: <RequireAdmin />,
            children: [
              { path: 'users', element: <UsersPage /> },
              { path: 'outbox', element: <OutboxPage /> },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Hebrew UI: right-to-left for the page and for Radix components (Select, Dialog). */}
    <Direction.Provider dir="rtl">
      <RouterProvider router={router} />
    </Direction.Provider>
  </StrictMode>,
)
