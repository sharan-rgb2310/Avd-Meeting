import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from '../components/layout/AppLayout'
import ProtectedRoute, { ModuleRoute, PublicOnlyRoute, RoleRoute } from './ProtectedRoute'
import { useAuth } from '../context/AuthContext'

const Login = lazy(() => import('../pages/Login'))
const SignUp = lazy(() => import('../pages/SignUp'))
const ResetPassword = lazy(() => import('../pages/ResetPassword'))
const Dashboard = lazy(() => import('../pages/Dashboard'))
const Companies = lazy(() => import('../pages/Companies'))
const CompanyDetails = lazy(() => import('../pages/CompanyDetails'))
const Meetings = lazy(() => import('../pages/Meetings'))
const CreateMeeting = lazy(() => import('../pages/CreateMeeting'))
const MeetingDetails = lazy(() => import('../pages/MeetingDetails'))
const EditMeeting = lazy(() => import('../pages/EditMeeting'))
const ActionItems = lazy(() => import('../pages/ActionItems'))
const Documents = lazy(() => import('../pages/Documents'))
const Teams = lazy(() => import('../pages/Teams'))
const TeamDetails = lazy(() => import('../pages/TeamDetails'))
const UsersPage = lazy(() => import('../pages/Users'))
const Notifications = lazy(() => import('../pages/Notifications'))
const Authentication = lazy(() => import('../pages/Authentication'))
const Profile = lazy(() => import('../pages/Profile'))
const NotFound = lazy(() => import('../pages/NotFound'))

const routePreloaders = [
  () => import('../pages/Companies'),
  () => import('../pages/Meetings'),
  () => import('../pages/ActionItems'),
  () => import('../pages/Documents'),
  () => import('../pages/Teams'),
  () => import('../pages/Users'),
  () => import('../pages/Notifications'),
  () => import('../pages/Profile'),
  () => import('../pages/CompanyDetails'),
  () => import('../pages/CreateMeeting'),
  () => import('../pages/MeetingDetails'),
  () => import('../pages/EditMeeting'),
  () => import('../pages/TeamDetails'),
  () => import('../pages/Dashboard'),
]

const publicRoutePreloaders = [
  () => import('../pages/SignUp'),
  () => import('../pages/ResetPassword'),
]

const AppRoutes = () => {
  const { isAuthenticated, ready } = useAuth()

  useEffect(() => {
    if (!ready || navigator.connection?.saveData) return undefined
    let cancelled = false
    let index = 0
    let idleCallbackId
    let timeoutId
    const preloaders = isAuthenticated ? routePreloaders : publicRoutePreloaders

    const preloadNext = () => {
      if (cancelled || index >= preloaders.length) return
      preloaders[index]().then(() => {
        index += 1
        if (!cancelled) scheduleNext()
      }).catch((error) => {
        console.warn('Page preload failed:', error.message)
        index += 1
        if (!cancelled) scheduleNext()
      })
    }
    const scheduleNext = () => {
      if ('requestIdleCallback' in window) {
        idleCallbackId = window.requestIdleCallback(preloadNext, { timeout: 1500 })
      } else {
        timeoutId = window.setTimeout(preloadNext, 500)
      }
    }

    scheduleNext()
    return () => {
      cancelled = true
      if (idleCallbackId !== undefined && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleCallbackId)
      }
      window.clearTimeout(timeoutId)
    }
  }, [isAuthenticated, ready])

  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" aria-busy="true" />}>
      <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <Login />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/signup"
        element={
          <PublicOnlyRoute>
            <SignUp />
          </PublicOnlyRoute>
        }
      />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<ModuleRoute module="dashboard"><Dashboard /></ModuleRoute>} />
          <Route path="/companies" element={<ModuleRoute module="companies"><Companies /></ModuleRoute>} />
          <Route path="/companies/:id" element={<ModuleRoute module="companies"><CompanyDetails /></ModuleRoute>} />
          <Route path="/meetings" element={<ModuleRoute module="meetings"><Meetings /></ModuleRoute>} />
          <Route path="/meetings/create" element={<RoleRoute allowedRoles={['Admin', 'Editor', 'User', 'Guest']}><CreateMeeting /></RoleRoute>} />
          <Route path="/meetings/:id" element={<ModuleRoute module="meetings"><MeetingDetails /></ModuleRoute>} />
          <Route path="/meetings/:id/edit" element={<RoleRoute allowedRoles={['Admin', 'Editor', 'User']}><EditMeeting /></RoleRoute>} />
          <Route path="/action-items" element={<ModuleRoute module="actionItems"><ActionItems /></ModuleRoute>} />
          <Route path="/documents" element={<ModuleRoute module="documents"><Documents /></ModuleRoute>} />
          <Route path="/teams" element={<ModuleRoute module="teams"><Teams /></ModuleRoute>} />
          <Route path="/teams/:id" element={<ModuleRoute module="teams"><TeamDetails /></ModuleRoute>} />
          <Route path="/users" element={<RoleRoute allowedRoles={['Admin', 'Manager', 'Editor', 'User']}><UsersPage /></RoleRoute>} />
          <Route path="/notifications" element={<ModuleRoute module="notifications"><Notifications /></ModuleRoute>} />
          <Route
            path="/authentication"
            element={
              <RoleRoute allowedRoles={['Admin']}>
                <Authentication />
              </RoleRoute>
            }
          />
          <Route path="/profile" element={<RoleRoute allowedRoles={['Admin', 'Manager', 'Editor', 'User']}><Profile /></RoleRoute>} />
        </Route>
      </Route>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  )
}

export default AppRoutes
