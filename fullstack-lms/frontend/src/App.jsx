import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import AppShell from './components/AppShell.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { PageLoader } from './components/ui.jsx';

const Login = lazy(() => import('./pages/Login.jsx'));
const Register = lazy(() => import('./pages/Register.jsx'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Books = lazy(() => import('./pages/Books.jsx'));
const Members = lazy(() => import('./pages/Members.jsx'));
const Loans = lazy(() => import('./pages/Loans.jsx'));
const Reservations = lazy(() => import('./pages/Reservations.jsx'));
const Fines = lazy(() => import('./pages/Fines.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const Users = lazy(() => import('./pages/Users.jsx'));

// Differentiators
const Locator = lazy(() => import('./pages/Locator.jsx'));
const Discover = lazy(() => import('./pages/Discover.jsx'));
const Passport = lazy(() => import('./pages/Passport.jsx'));
const Trust = lazy(() => import('./pages/Trust.jsx'));
const Card = lazy(() => import('./pages/Card.jsx'));
const Groups = lazy(() => import('./pages/Groups.jsx'));
const LostReports = lazy(() => import('./pages/LostReports.jsx'));
const Dropbox = lazy(() => import('./pages/Dropbox.jsx'));
const Notifications = lazy(() => import('./pages/Notifications.jsx'));
const Requests = lazy(() => import('./pages/Requests.jsx'));
const Challenges = lazy(() => import('./pages/Challenges.jsx'));
const Notices = lazy(() => import('./pages/Notices.jsx'));
const Audit = lazy(() => import('./pages/Audit.jsx'));
const Offline = lazy(() => import('./pages/Offline.jsx'));

// Smart library features
const Streaks = lazy(() => import('./pages/Streaks.jsx'));
const Wishlist = lazy(() => import('./pages/Wishlist.jsx'));
const QRScan = lazy(() => import('./pages/QRScan.jsx'));
const Conditions = lazy(() => import('./pages/Conditions.jsx'));
const Waivers = lazy(() => import('./pages/Waivers.jsx'));
const Reviews = lazy(() => import('./pages/Reviews.jsx'));
const Community = lazy(() => import('./pages/Community.jsx'));
const ReadingLists = lazy(() => import('./pages/ReadingLists.jsx'));
const Reminders = lazy(() => import('./pages/Reminders.jsx'));
const ReadingDashboard = lazy(() => import('./pages/ReadingDashboard.jsx'));
const Study = lazy(() => import('./pages/Study.jsx'));
const Heatmap = lazy(() => import('./pages/Heatmap.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));

// Advanced expansion
const Advanced = lazy(() => import('./pages/Advanced.jsx'));
const Courses = lazy(() => import('./pages/Courses.jsx'));
const Research = lazy(() => import('./pages/Research.jsx'));
const Interlibrary = lazy(() => import('./pages/Interlibrary.jsx'));
const Kiosk = lazy(() => import('./pages/Kiosk.jsx'));
const InventoryAudit = lazy(() => import('./pages/InventoryAudit.jsx'));
const DigitalLibrary = lazy(() => import('./pages/DigitalLibrary.jsx'));
const Acquisitions = lazy(() => import('./pages/Acquisitions.jsx'));
const Equipment = lazy(() => import('./pages/Equipment.jsx'));
const Events = lazy(() => import('./pages/Events.jsx'));
const Helpdesk = lazy(() => import('./pages/Helpdesk.jsx'));
const Appeals = lazy(() => import('./pages/Appeals.jsx'));
const Accessibility = lazy(() => import('./pages/Accessibility.jsx'));
const Occupancy = lazy(() => import('./pages/Occupancy.jsx'));
const Donations = lazy(() => import('./pages/Donations.jsx'));
const Privacy = lazy(() => import('./pages/Privacy.jsx'));

const NotFound = lazy(() => import('./pages/NotFound.jsx'));

function GuestRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader label="Checking your session" />;
  if (user) return <Navigate to="/dashboard" replace />;
  return children;
}

function StaffRoute({ children }) {
  return (
    <ProtectedRoute roles={['admin', 'librarian']}>
      {children}
    </ProtectedRoute>
  );
}

function AdminRoute({ children }) {
  return (
    <ProtectedRoute roles={['admin']}>
      {children}
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
        <Route path="/register" element={<GuestRoute><Register /></GuestRoute>} />
        {/* Reset links must also work when an old session is still present. */}
        <Route path="/forgot-password" element={<ForgotPassword />} />

        <Route
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="books" element={<Books />} />
          <Route path="members" element={<StaffRoute><Members /></StaffRoute>} />
          <Route path="loans" element={<StaffRoute><Loans /></StaffRoute>} />
          <Route
            path="my-loans"
            element={
              <ProtectedRoute roles={['member']}>
                <Loans mine />
              </ProtectedRoute>
            }
          />
          <Route path="reservations" element={<Reservations />} />
          <Route path="fines" element={<Fines />} />
          <Route path="reports" element={<StaffRoute><Reports /></StaffRoute>} />
          <Route path="users" element={<AdminRoute><Users /></AdminRoute>} />

          {/* Discovery and reader services */}
          <Route path="locator" element={<Locator />} />
          <Route path="discover" element={<Discover />} />
          <Route path="passport" element={<Passport />} />
          <Route path="trust" element={<Trust />} />
          <Route path="card" element={<Card />} />

          {/* Circulation and community */}
          <Route path="groups" element={<Groups />} />
          <Route path="lost-reports" element={<LostReports />} />
          <Route path="dropbox" element={<Dropbox />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="requests" element={<Requests />} />
          <Route path="challenges" element={<Challenges />} />
          <Route path="notices" element={<Notices />} />

          {/* Operations */}
          <Route path="audit" element={<StaffRoute><Audit /></StaffRoute>} />
          <Route path="offline" element={<Offline />} />

          {/* Smart reading and community */}
          <Route path="streaks" element={<Streaks />} />
          <Route path="wishlist" element={<Wishlist />} />
          <Route path="reviews" element={<Reviews />} />
          <Route path="reading-dashboard" element={<ReadingDashboard />} />
          <Route path="reading-lists" element={<ReadingLists />} />
          <Route path="reminders" element={<Reminders />} />
          <Route path="community" element={<Community />} />
          <Route path="waivers" element={<Waivers />} />
          <Route path="study" element={<Study />} />

          {/* Librarian tools */}
          <Route path="qr-scan" element={<StaffRoute><QRScan /></StaffRoute>} />
          <Route path="conditions" element={<StaffRoute><Conditions /></StaffRoute>} />
          <Route path="heatmap" element={<StaffRoute><Heatmap /></StaffRoute>} />
          <Route path="settings" element={<Settings />} />

          {/* Advanced academic & operations modules */}
          <Route path="advanced" element={<Advanced />} />
          <Route path="courses" element={<Courses />} />
          <Route path="research" element={<Research />} />
          <Route path="interlibrary" element={<Interlibrary />} />
          <Route path="kiosk" element={<StaffRoute><Kiosk /></StaffRoute>} />
          <Route path="inventory-audit" element={<StaffRoute><InventoryAudit /></StaffRoute>} />
          <Route path="digital-resources" element={<DigitalLibrary />} />
          <Route path="acquisitions" element={<Acquisitions />} />
          <Route path="equipment" element={<Equipment />} />
          <Route path="events" element={<Events />} />
          <Route path="helpdesk" element={<Helpdesk />} />
          <Route path="appeals" element={<Appeals />} />
          <Route path="accessibility" element={<Accessibility />} />
          <Route path="occupancy" element={<Occupancy />} />
          <Route path="donations" element={<Donations />} />
          <Route path="privacy" element={<Privacy />} />

          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
