import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../firebase.js';
import { useAuth } from './auth.jsx';
import { watchMyOrgMemberships, watchOrg, watchOrgDirectory } from '../services/orgs.js';
import { watchMyProjectMemberships, watchOrgProjects, watchProject, watchProjectRoster } from '../services/projects.js';
import { watchProjectTasks, watchTaskActivity, watchTaskComments } from '../services/tasks.js';
import { isOrgAdminRole } from './permissions.js';

const DataContext = createContext(null);
export const useData = () => useContext(DataContext);

const createdMillis = (item) => item.createdAt?.toMillis?.() ?? Date.now();
const oldestFirst = (a, b) => createdMillis(a) - createdMillis(b);

/**
 * One live listener per key, added and removed as the key list changes. Keys the person loses access
 * to (a permission error) resolve to `fallback`, so one revoked project never breaks the rest.
 */
function useKeyed(keys, subscribe, fallback = null) {
  const [data, setData] = useState({});
  const subs = useRef(new Map());
  const keyList = keys.join('|');
  useEffect(() => {
    const wanted = new Set(keys);
    for (const [key, stop] of subs.current) {
      if (!wanted.has(key)) {
        stop();
        subs.current.delete(key);
        setData((d) => {
          const next = { ...d };
          delete next[key];
          return next;
        });
      }
    }
    for (const key of wanted) {
      if (subs.current.has(key)) continue;
      // A refused listener stops for good. Access that was granted a moment ago can still be refused
      // while it propagates, so try again a couple of times before giving up on this key.
      const start = (attempt) => subscribe(
        key,
        (value) => setData((d) => ({ ...d, [key]: value })),
        (error) => {
          if (error.code === 'permission-denied' && attempt < 3 && subs.current.has(key)) {
            const timer = setTimeout(() => {
              if (subs.current.has(key)) subs.current.set(key, start(attempt + 1));
            }, 600 * (attempt + 1));
            subs.current.set(key, () => clearTimeout(timer));
            return;
          }
          console.warn(`Stopped listening to ${key}:`, error.code || error);
          setData((d) => ({ ...d, [key]: fallback }));
        },
      );
      subs.current.set(key, start(0));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyList]);
  useEffect(() => () => {
    subs.current.forEach((stop) => stop());
    subs.current.clear();
  }, []);
  return data;
}

const CURRENT_ORG_KEY = 'mh-current-org';

/**
 * Loads exactly what the signed-in person may see: their memberships, the organizations and projects
 * those name, and the tasks in those projects. Nothing is loaded "to be filtered later".
 */
export function DataProvider({ children }) {
  const { user } = useAuth();
  const uid = user.uid;
  const [orgMemberships, setOrgMemberships] = useState(null);
  const [projectMemberships, setProjectMemberships] = useState(null);
  // Reading your own memberships is always allowed by the current rules. If it's refused, the database
  // is still on the previous rules (mid-release), so the app says so instead of looking empty.
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    const refused = (setter) => (e) => {
      console.error(e);
      if (e.code === 'permission-denied') setUpdating(true);
      setter([]);
    };
    const stopOrgs = watchMyOrgMemberships(db, uid, setOrgMemberships, refused(setOrgMemberships));
    const stopProjects = watchMyProjectMemberships(db, uid, setProjectMemberships, refused(setProjectMemberships));
    return () => {
      stopOrgs();
      stopProjects();
    };
  }, [uid]);

  const orgIds = useMemo(() => (orgMemberships || []).map((m) => m.orgId).sort(), [orgMemberships]);
  const adminOrgIds = useMemo(
    () => (orgMemberships || []).filter((m) => isOrgAdminRole(m.role)).map((m) => m.orgId).sort(),
    [orgMemberships],
  );
  // A project membership only counts while the person is still in its organization (the rules agree).
  const projectKeys = useMemo(() => {
    const inOrg = new Set(orgIds);
    return (projectMemberships || []).filter((m) => inOrg.has(m.orgId)).map((m) => `${m.orgId}/${m.projectId}`).sort();
  }, [projectMemberships, orgIds]);

  const orgDocs = useKeyed(orgIds, (id, ok, err) => watchOrg(db, id, ok, err));
  const directories = useKeyed(orgIds, (id, ok, err) => watchOrgDirectory(db, id, ok, err), []);
  const orgProjectLists = useKeyed(adminOrgIds, (id, ok, err) => watchOrgProjects(db, id, ok, err), []);
  const projectDocs = useKeyed(projectKeys, (key, ok, err) => watchProject(db, key.split('/')[1], ok, err));
  const taskLists = useKeyed(projectKeys, (key, ok, err) => {
    const [orgId, projectId] = key.split('/');
    return watchProjectTasks(db, orgId, projectId, ok, err);
  }, []);
  const rosters = useKeyed(projectKeys, (key, ok, err) => {
    const [orgId, projectId] = key.split('/');
    return watchProjectRoster(db, orgId, projectId, ok, err);
  }, []);

  // The organization the Projects and People screens show. Remembered per person on this device.
  const storeKey = `${CURRENT_ORG_KEY}:${uid}`;
  const [chosenOrgId, setChosenOrgId] = useState(() => {
    try {
      return localStorage.getItem(storeKey);
    } catch {
      return null;
    }
  });
  const setCurrentOrgId = useCallback((orgId) => {
    setChosenOrgId(orgId);
    try {
      localStorage.setItem(storeKey, orgId);
    } catch {
      // Storage can be blocked; the choice still holds for this visit.
    }
  }, [storeKey]);

  const value = useMemo(() => {
    const roleByOrg = new Map((orgMemberships || []).map((m) => [m.orgId, m.role]));
    const roleByProject = new Map((projectMemberships || []).filter((m) => roleByOrg.has(m.orgId)).map((m) => [m.projectId, m.role]));

    const orgs = orgIds
      .map((id) => (orgDocs[id] ? { ...orgDocs[id], role: roleByOrg.get(id) } : null))
      .filter(Boolean)
      // Organizations first (by name), the personal workspace last.
      .sort((a, b) => (a.kind === 'personal') - (b.kind === 'personal') || a.name.localeCompare(b.name));
    const orgById = new Map(orgs.map((o) => [o.id, o]));

    const projects = projectKeys
      .map((key) => projectDocs[key])
      .filter(Boolean)
      .map((p) => ({ ...p, role: roleByProject.get(p.id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const projectById = new Map(projects.map((p) => [p.id, p]));

    const tasks = projectKeys.flatMap((key) => taskLists[key] || []).filter((t) => projectById.has(t.projectId)).sort(oldestFirst);
    const taskById = new Map(tasks.map((t) => [t.id, t]));

    // Everyone I share an organization with. The same person in two orgs appears once.
    const personById = new Map();
    for (const orgId of orgIds) {
      for (const card of directories[orgId] || []) {
        if (!personById.has(card.uid)) personById.set(card.uid, { ...card, id: card.uid, orgIds: [] });
        personById.get(card.uid).orgIds.push(orgId);
      }
    }

    const current = orgById.get(chosenOrgId)
      || orgs.find((o) => o.kind === 'org')
      || orgs[0]
      || null;

    const projectRole = (projectId) => roleByProject.get(projectId) || null;
    const orgRole = (orgId) => roleByOrg.get(orgId) || null;

    return {
      updating,
      loading: orgMemberships === null || projectMemberships === null || orgIds.some((id) => orgDocs[id] === undefined),
      uid,
      orgs,
      orgById,
      currentOrg: current,
      setCurrentOrgId,
      orgRole,
      projectRole,
      projects,
      projectById,
      projectsIn: (orgId) => projects.filter((p) => p.orgId === orgId),
      // For org owners/admins: every project in the org, including ones they haven't joined.
      allProjectsIn: (orgId) => (orgProjectLists[orgId] || []).slice().sort((a, b) => a.name.localeCompare(b.name)),
      tasks,
      taskById,
      tasksIn: (projectId) => tasks.filter((t) => t.projectId === projectId),
      tasksLoaded: (projectId) => projectKeys.some((k) => k.endsWith(`/${projectId}`) && taskLists[k] !== undefined),
      roster: (projectId) => {
        const key = projectKeys.find((k) => k.endsWith(`/${projectId}`));
        return (rosters[key] || []).map((m) => ({ ...m, name: personById.get(m.uid)?.name || 'A former member' }))
          .sort((a, b) => a.name.localeCompare(b.name));
      },
      directory: (orgId) => (directories[orgId] || []).slice().sort((a, b) => a.name.localeCompare(b.name)),
      personById,
      nameOf: (id) => (id === uid ? 'You' : personById.get(id)?.name || 'A former member'),
      // Used by permission checks in src/lib/permissions.js.
      can: { uid, orgRole, projectRole },
    };
  }, [updating, uid, orgMemberships, projectMemberships, orgIds, projectKeys, orgDocs, directories, orgProjectLists, projectDocs, taskLists, rosters, chosenOrgId, setCurrentOrgId]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

function useWatchedList(task, watchFn) {
  const [rows, setRows] = useState(null);
  const key = task ? `${task.orgId}/${task.projectId}/${task.id}` : '';
  useEffect(() => {
    setRows(null);
    if (!task) return undefined;
    return watchFn(db, task, (r) => setRows(r.sort(oldestFirst)), (e) => {
      console.error(e);
      setRows([]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return rows;
}

// Comments and activity load per task, only while that task is open.
export const useComments = (task) => useWatchedList(task, watchTaskComments);
export const useActivity = (task) => useWatchedList(task, watchTaskActivity);

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}
