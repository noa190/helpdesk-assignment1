import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import './index.css'
import Layout from './components/Layout.tsx'
import HomePage from './pages/HomePage.tsx'
import DbCheckPage from './pages/DbCheckPage.tsx'
import NotFoundPage from './pages/NotFoundPage.tsx'
import LoginPage from './pages/LoginPage.tsx'
import UsersPage from './pages/UsersPage.tsx'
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
          { index: true, element: <HomePage /> },
          { path: 'db-check', element: <DbCheckPage /> },
          {
            // Admin-only pages.
            element: <RequireAdmin />,
            children: [{ path: 'users', element: <UsersPage /> }],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
