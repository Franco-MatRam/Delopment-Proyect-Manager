import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Navigate, RouterProvider, createBrowserRouter } from 'react-router-dom'
import { RuntimeGate } from './app/RuntimeGate'
import { SettingsPage } from './features/settings/SettingsPage'
import { WbsPage } from './features/wbs/WbsPage'
import './styles/index.css'

const router = createBrowserRouter([
  {
    path: '/',
    element: <RuntimeGate />,
    children: [
      { index: true, element: <Navigate to="/wbs" replace /> },
      { path: 'wbs', element: <WbsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/wbs" replace /> },
    ],
  },
])

const element = document.getElementById('root')
if (!element) throw new Error('Application root is missing')

createRoot(element).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
