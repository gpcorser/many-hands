import { HashRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { isConfigured } from './firebase.js';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { DataProvider } from './lib/data.jsx';
import { ThemeProvider } from './lib/theme.jsx';
import { DisplayProvider } from './lib/display.jsx';
import Layout from './components/Layout.jsx';
import { StatusUndoProvider } from './components/StatusUndo.jsx';
import { Loading, Logo } from './components/ui.jsx';
import AuthPage, { FinishProfile } from './pages/Auth.jsx';
import Today from './pages/Today.jsx';
import MyTasks from './pages/MyTasks.jsx';
import Projects from './pages/Projects.jsx';
import ProjectDetail from './pages/ProjectDetail.jsx';
import TaskPanel from './pages/TaskPanel.jsx';
import { EditOrg, EditProject } from './pages/EditEntity.jsx';
import CalendarPage from './pages/Calendar.jsx';
import People from './pages/People.jsx';
import Person from './pages/Person.jsx';
import Org from './pages/Org.jsx';
import Invites from './pages/Invites.jsx';
import Messages from './pages/Messages.jsx';
import Conversation from './pages/Conversation.jsx';
import Me from './pages/Me.jsx';
import EditProfile from './pages/EditProfile.jsx';
import Admin from './pages/Admin.jsx';

function Gate() {
  const { user, member, banned, isAdmin } = useAuth();
  if (user === undefined) return <Loading />;
  if (!user) return <AuthPage />;
  if (banned === undefined) return <Loading />;
  if (banned) return <Removed />;
  if (member === undefined) return <Loading />;
  if (!member) return <FinishProfile />;
  return (
    <DataProvider>
      <DisplayProvider uid={user.uid}>
        <StatusUndoProvider>
          <HashRouter>
            <AppRoutes isAdmin={isAdmin} />
          </HashRouter>
        </StatusUndoProvider>
      </DisplayProvider>
    </DataProvider>
  );
}

// A task, and Edit project / Edit organization, open as a panel over the page they were opened from: links to a task carry that page as
// `backgroundLocation`, the main routes keep rendering it, and the panel is layered on top.
// Opened directly (a saved link), the task appears over Today.
function AppRoutes({ isAdmin }) {
  const location = useLocation();
  const background = location.state?.backgroundLocation;
  return (
    <>
      <Routes location={background || location}>
        <Route element={<Layout />}>
          <Route path="/" element={<Today />} />
          <Route path="tasks" element={<MyTasks />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:projectId" element={<ProjectDetail />} />
          <Route path="task/:taskId" element={<><Today /><TaskPanel /></>} />
          <Route path="projects/:projectId/edit" element={<><ProjectDetail /><EditProject /></>} />
          <Route path="orgs/:orgId/edit" element={<><Org /><EditOrg /></>} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="people" element={<People />} />
          <Route path="people/:memberId" element={<Person />} />
          <Route path="org" element={<Org />} />
          <Route path="invites" element={<Invites />} />
          <Route path="messages" element={<Messages />} />
          <Route path="messages/:conversationId" element={<Conversation />} />
          <Route path="me" element={<Me />}>
            <Route path="edit" element={<EditProfile />} />
          </Route>
          {isAdmin && <Route path="admin" element={<Admin />} />}
          {/* Links saved before projects replaced issues, and before People replaced Members. */}
          <Route path="issues/:issueId/*" element={<LegacyIssue />} />
          <Route path="issues" element={<Navigate to="/projects" replace />} />
          <Route path="members/:memberId" element={<LegacyMember />} />
          <Route path="members" element={<Navigate to="/people" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      {background && (
        <Routes>
          <Route path="task/:taskId" element={<TaskPanel />} />
          <Route path="projects/:projectId/edit" element={<EditProject />} />
          <Route path="orgs/:orgId/edit" element={<EditOrg />} />
        </Routes>
      )}
    </>
  );
}

function LegacyIssue() {
  const { issueId, '*': rest } = useParams();
  const task = rest?.match(/^tasks\/([^/]+)/)?.[1];
  return <Navigate to={task && task !== 'new' ? `/task/${task}` : `/projects/${issueId}`} replace />;
}
function LegacyMember() {
  const { memberId } = useParams();
  return <Navigate to={`/people/${memberId}`} replace />;
}

function Removed() {
  const { logOut } = useAuth();
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="form-head">
          <Logo size={64} />
          <h1>You've been removed.</h1>
          <p>An admin removed this account from the community. If you think this is a mistake, contact one of the organizers.</p>
        </div>
        <div className="form">
          <button type="button" className="pill pill-lg" onClick={logOut}>Log out</button>
        </div>
      </div>
    </div>
  );
}

function SetupNeeded() {
  return (
    <div className="auth-page">
      <div className="form-head">
        <Logo size={64} />
        <h1>Almost ready.</h1>
        <p>Many Hands needs its Firebase keys. Add them to src/firebase.config.js, then deploy again. The README has the exact steps.</p>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      {isConfigured ? (
        <AuthProvider>
          <Gate />
        </AuthProvider>
      ) : <SetupNeeded />}
    </ThemeProvider>
  );
}
