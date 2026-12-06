import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Navigate, RouterProvider, createBrowserRouter, createHashRouter } from 'react-router-dom'
import { RuntimeGate } from './app/RuntimeGate'
import { SettingsPage } from './features/settings/SettingsPage'
import { WbsPage } from './features/wbs/WbsPage'
import './styles/index.css'

const createRouter =
  import.meta.env.MODE === 'github-pages' ? createHashRouter : createBrowserRouter
const router = createRouter([
  {
    path: '/',
    element: <RuntimeGate />,
    children: [
      { index: true, element: <Navigate to="/wbs" replace /> },
      { path: 'wbs', element: <WbsPage /> },
      {
        path: 'roadmap',
        lazy: async () => {
          const { RoadmapPage } = await import('./features/roadmap/RoadmapPage')
          return { Component: RoadmapPage }
        },
      },
      {
        path: 'backlog',
        lazy: async () => {
          const { BacklogPage } = await import('./features/backlog/BacklogPage')
          return { Component: BacklogPage }
        },
      },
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
