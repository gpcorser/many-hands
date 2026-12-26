import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../firebase.js';
import { prunePhotos, syncPhoto } from '../services/photos.js';
import { personalOrgId } from './model.js';
import { useAuth } from './auth.jsx';
import { watchMyOrgMemberships, watchOrg, watchOrgDirectory } from '../services/orgs.js';
import { watchOrgProjectMembers, watchOrgProjects } from '../services/projects.js';
import { watchOrgTasks, watchTaskActivity, watchTaskComments } from '../services/tasks.js';
import { subscribeToConversations } from './chat.js';
import { unreadConversations } from './chat-contract.js';
import { watchReadStates } from '../services/chatReads.js';
import { watchMyInvites } from '../services/invites.js';
import { actionableInvites } from './invitations.js';

const DataContext = createContext(null);
export const useData = () => useContext(DataContext);

const createdMillis = (item) => item.createdAt?.toMillis?.() ?? Date.now();
const oldestFirst = (a, b) => createdMillis(a) - createdMillis(b);

/**
 * One live listener per key, added and removed as the key list changes. Keys the person loses access
 * to (a permission error) resolve to `fallback`, so one refused organization never breaks the rest.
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
 * Loads exactly what the signed-in person may read: their organization memberships, and for each of
 * those organizations its details, member directory, projects, project rosters and tasks. Reading
 * follows organization membership (see firestore.rules), so every query here is scoped to one org.
 *
 * Per-organization lists are `undefined` while loading and `null` if the database refused them, so
 * screens can show a clear error instead of loading forever.
 */
export function DataProvider({ children }) {
  const { user, member, emailVerified } = useAuth();
  const uid = user.uid;
  const myPhoto = member?.photo || null;
  const [orgMemberships, setOrgMemberships] = useState(null);
  // Reading your own memberships is always allowed by the current rules. If it's refused, the database
  // is still on the previous rules (mid-release), so the app says so instead of looking empty.
  const [updating, setUpdating] = useState(false);
  const [conversations, setConversations] = useState(null);
  const [conversationsError, setConversationsError] = useState(null);
  // My private read state per conversation (Map). Empty if it can't be read: then everything whose
  // latest message is incoming counts as unread, which is the safe direction.
  const [readStates, setReadStates] = useState(() => new Map());

  useEffect(() => {
    setOrgMemberships(null);
    return watchMyOrgMemberships(db, uid, setOrgMemberships, (e) => {
      console.error(e);
      if (e.code === 'permission-denied') setUpdating(true);
      setOrgMemberships([]);
    });
  }, [uid]);

  // One listener on conversation summaries, shared by the Messages screen and the navigation badge.
  // Only summaries: message histories load only when a conversation is opened.
  useEffect(() => {
    setConversations(null);
    setConversationsError(null);
    return subscribeToConversations(uid, setConversations, (e) => {
      console.error(e);
      setConversationsError(e);
      setConversations([]);
    });
  }, [uid]);

  useEffect(() => {
    setReadStates(new Map());
    return watchReadStates(db, uid, setReadStates, (e) => {
      console.error(e);
      setReadStates(new Map());
    });
  }, [uid]);

  // Invitations made out to my VERIFIED email: the only ones the rules let me read. They show in Messages.
  // null while loading, [] when unverified (nothing can be read yet) or refused.
  const [myInvites, setMyInvites] = useState(null);
  // Expiry is checked against the clock, so re-check once a minute while any are open.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    setMyInvites(null);
    if (!emailVerified || !user.email) { setMyInvites([]); return undefined; }
    return watchMyInvites(db, user.email, setMyInvites, (e) => {
      console.error(e);
      setMyInvites([]);
    });
  }, [emailVerified, user.email]);
  useEffect(() => {
    if (!myInvites?.length) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [myInvites]);

  const orgIds = useMemo(() => (orgMemberships || []).map((m) => m.orgId).sort(), [orgMemberships]);

  // Organizations other people can be in (photos are never copied into a Personal workspace).
  const sharedCards = useMemo(() => (orgMemberships || []).filter((m) => m.orgId !== personalOrgId(uid)), [orgMemberships, uid]);

  // A photo saved before joining an organization is copied there once, so its members see it too.
  // Failures (offline) just leave initials there; the next visit tries again.
  const syncKey = myPhoto && orgMemberships ? `${myPhoto}:${sharedCards.filter((m) => m.photo !== myPhoto).map((m) => m.orgId).sort().join(',')}` : '';
  useEffect(() => {
    if (!syncKey || syncKey.endsWith(':') || !navigator.onLine) return;
    syncPhoto(db, uid, myPhoto, sharedCards).catch((e) => console.warn('Photo not copied to new organizations:', e?.code || e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  // Leaving (or being removed from) an organization forgets its members' photos at once.
  useEffect(() => { if (orgMemberships) prunePhotos(orgIds); }, [orgMemberships, orgIds]);

  const orgDocs = useKeyed(orgIds, (id, ok, err) => watchOrg(db, id, ok, err));
  const directories = useKeyed(orgIds, (id, ok, err) => watchOrgDirectory(db, id, ok, err), []);
  const orgProjectLists = useKeyed(orgIds, (id, ok, err) => watchOrgProjects(db, id, ok, err), null);
  const orgTaskLists = useKeyed(orgIds, (id, ok, err) => watchOrgTasks(db, id, ok, err), null);
  const orgRosters = useKeyed(orgIds, (id, ok, err) => watchOrgProjectMembers(db, id, ok, err), null);

  // The organization the People and Org screens show. Remembered per person on this device.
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

    const orgs = orgIds
      .map((id) => (orgDocs[id] ? { ...orgDocs[id], role: roleByOrg.get(id) } : null))
      .filter(Boolean)
      // Organizations first (by name), the personal workspace last.
      .sort((a, b) => (a.kind === 'personal') - (b.kind === 'personal') || a.name.localeCompare(b.name));
    const orgById = new Map(orgs.map((o) => [o.id, o]));

    // Who works on which project, from the org-wide rosters. Only orgs I'm still in count.
    const rosterRows = orgIds.flatMap((id) => orgRosters[id] || []);
    const roleByProject = new Map(rosterRows.filter((m) => m.uid === uid).map((m) => [m.projectId, m.role]));

    const projects = orgIds
      .flatMap((id) => orgProjectLists[id] || [])
      .filter((p) => roleByOrg.has(p.orgId))
      .map((p) => ({ ...p, role: roleByProject.get(p.id) || null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const projectById = new Map(projects.map((p) => [p.id, p]));

    const tasks = orgIds.flatMap((id) => orgTaskLists[id] || []).filter((t) => projectById.has(t.projectId)).sort(oldestFirst);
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
    // 'loading' | 'ready' | 'failed' for one organization's projects and tasks.
    const orgLoadState = (orgId) => {
      const lists = [orgProjectLists[orgId], orgTaskLists[orgId], orgRosters[orgId]];
      if (lists.some((l) => l === null)) return 'failed';
      if (lists.some((l) => l === undefined)) return 'loading';
      return 'ready';
    };
    const projectsIn = (orgId) => projects.filter((p) => p.orgId === orgId);

    // Which photo to show for a person, from what this account may already read: my own profile, or the
    // directory card in the given organization (else any shared one). null = initials.
    const photoOf = (personId, orgId = null) => {
      if (personId === uid) return myPhoto ? { uid, orgId: null, v: myPhoto } : null;
      for (const id of orgId ? [orgId] : orgIds) {
        const c = (directories[id] || []).find((m) => m.uid === personId);
        if (c?.photo) return { uid: personId, orgId: id, v: c.photo };
      }
      return null;
    };

    // A conversation can take a reply while we still share an organization (the rules check the same).
    // Read/unread doesn't depend on this: old conversations can still be read and marked.
    const canReplyTo = (otherId) => otherId !== uid && personById.has(otherId);
    const unread = conversations ? unreadConversations(conversations, uid, readStates) : [];
    // Wait for my memberships, so an invitation I've already used never flashes up as new.
    const invitations = orgMemberships === null ? [] : actionableInvites(myInvites || [], { inOrg: (id) => roleByOrg.has(id), inProject: (id) => roleByProject.has(id), now: clock });

    // This version reads tasks per organization. If every organization's task query is refused, the
    // database is still on the previous rules (the app was published before the rules): say so.
    const rulesBehind = orgIds.length > 0 && orgIds.every((id) => orgTaskLists[id] === null);

    return {
      updating: updating || rulesBehind,
      loading: orgMemberships === null || orgIds.some((id) => orgDocs[id] === undefined),
      uid,
      orgs,
      orgById,
      currentOrg: current,
      setCurrentOrgId,
      orgRole,
      projectRole,
      orgLoadState,
      projects,
      // Projects where I can add tasks: those in organizations where I'm an owner or administrator (ADR-018).
      // Legacy project roles grant nothing.
      myProjects: projects.filter((p) => ['owner', 'admin'].includes(roleByOrg.get(p.orgId))),
      projectById,
      projectsIn,
      // Kept for older callers: every member now sees every project in the org.
      allProjectsIn: projectsIn,
      tasks,
      taskById,
      tasksIn: (projectId) => tasks.filter((t) => t.projectId === projectId),
      tasksLoaded: (projectId) => {
        const orgId = projectById.get(projectId)?.orgId;
        return Boolean(orgId) && orgTaskLists[orgId] !== undefined;
      },
      roster: (projectId) => rosterRows
        .filter((m) => m.projectId === projectId && roleByOrg.has(m.orgId))
        .map((m) => ({ ...m, name: personById.get(m.uid)?.name || 'A former member' }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      directory: (orgId) => (directories[orgId] || []).slice().sort((a, b) => a.name.localeCompare(b.name)),
      personById,
      // True until every organization's member directory has answered once (the message composer waits for it).
      directoriesLoading: orgIds.some((id) => directories[id] === undefined),
      nameOf: (id) => (id === uid ? 'You' : personById.get(id)?.name || 'A former member'),
      conversations,
      conversationsError,
      canReplyTo,
      readStates,
      // Conversations with something unread; open invitations count separately (both feed the badge).
      unreadCount: unread.length,
      unreadConversationCount: unread.length,
      invitations,
      inviteRows: myInvites || [],
      invitationsLoaded: myInvites !== null,
      emailVerified,
      unreadIds: new Set(unread.map((c) => c.id)),
      photoOf,
      // Used by permission checks in src/lib/permissions.js.
      can: { uid, orgRole, projectRole },
    };
  }, [myPhoto, updating, uid, emailVerified, myInvites, clock, orgMemberships, orgIds, orgDocs, directories, orgProjectLists, orgTaskLists, orgRosters, chosenOrgId, setCurrentOrgId, conversations, conversationsError, readStates]);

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
