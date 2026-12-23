import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateEmail,
  verifyBeforeUpdateEmail,
} from 'firebase/auth';
import { clearIndexedDbPersistence, doc, onSnapshot, terminate } from 'firebase/firestore';
import { forgetPhotos } from '../services/photos.js';
import { auth, db } from '../firebase.js';
import { saveNewMember, syncLoginEmail } from '../services/profile.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

// ---- Shared-device safety ----------------------------------------------------------------------
// Firestore keeps an offline copy of what each person has seen in this browser's IndexedDB.
// We record whose copy it is. If a different account signs in (or the last sign-out couldn't clear
// it because another tab held it open), the copy is wiped before the new account reads anything.
const CACHE_OWNER = 'mh-cache-owner';
const readOwner = () => {
  try {
    return localStorage.getItem(CACHE_OWNER);
  } catch {
    return null;
  }
};
const writeOwner = (value) => {
  try {
    if (value) localStorage.setItem(CACHE_OWNER, value);
    else localStorage.removeItem(CACHE_OWNER);
  } catch {
    // Without storage we can't remember the owner; the sign-out wipe still runs.
  }
};
// Per-person conveniences stored on the device: the assistant chat and "current organization".
function forgetPersonalStorage() {
  try {
    sessionStorage.clear();
    // Keeps the cache-owner marker: it's what protects the next person if the cache can't be cleared now.
    Object.keys(localStorage).filter((k) => k.startsWith('mh-') && k !== CACHE_OWNER).forEach((k) => localStorage.removeItem(k));
  } catch {
    // Nothing to clear.
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still loading, null = signed out
  const [verified, setVerified] = useState(false);
  const [member, setMember] = useState(undefined); // undefined = still loading, null = no doc
  const [banned, setBanned] = useState(undefined); // undefined = still loading
  const [isAdmin, setIsAdmin] = useState(false);
  const signingUp = useRef(false);
  const lastUid = useRef(undefined);

  useEffect(() => onAuthStateChanged(auth, async (next) => {
    // Signed out in another tab: let go of this tab's Firestore so the sign-out can clear the cache.
    if (lastUid.current && !next) {
      await terminate(db).catch(() => {});
      window.location.reload();
      return;
    }
    if (next) {
      const owner = readOwner();
      if (owner && owner !== next.uid) {
        // Someone else's offline copy is on this device. Clear it before reading anything.
        await clearIndexedDbPersistence(db).catch(async () => {
          await terminate(db).catch(() => {});
          await clearIndexedDbPersistence(db).catch(() => {});
          writeOwner(next.uid);
          window.location.reload();
        });
      }
      writeOwner(next.uid);
    }
    lastUid.current = next ? next.uid : null;
    setVerified(Boolean(next?.emailVerified));
    setUser(next);
  }), []);

  // Wait until we know the user isn't removed: the rules refuse a removed person's reads,
  // and a refused listener stops for good, so it has to start again after a ban is lifted.
  useEffect(() => {
    if (!user || banned !== false) {
      setMember(undefined);
      return undefined;
    }
    return onSnapshot(
      doc(db, 'members', user.uid),
      (snap) => {
        // A missing doc in the cache proves nothing, so wait for the server's answer.
        if (!snap.exists() && (snap.metadata.fromCache || signingUp.current)) return;
        const data = snap.exists() ? { id: snap.id, ...snap.data() } : null;
        setMember(data);
        // After a verified email change, the Auth email is newer than the profile. Catch up here.
        if (data && user.email && data.email !== user.email) {
          syncLoginEmail(db, user.uid, user.email).catch(() => {});
        }
      },
      (error) => console.error(error),
    );
  }, [user, banned]);

  // App-level admins live in admins/{uid}, set up in the Firebase console. Bans live in bans/{uid}.
  useEffect(() => {
    if (!user) {
      setBanned(undefined);
      setIsAdmin(false);
      return undefined;
    }
    const stopBan = onSnapshot(
      doc(db, 'bans', user.uid),
      (snap) => setBanned(snap.exists()),
      (error) => {
        console.error(error);
        setBanned(false);
      },
    );
    const stopAdmin = onSnapshot(
      doc(db, 'admins', user.uid),
      (snap) => setIsAdmin(snap.exists()),
      () => setIsAdmin(false),
    );
    return () => {
      stopBan();
      stopAdmin();
    };
  }, [user]);

  const value = useMemo(
    () => ({
      user,
      member,
      banned,
      isAdmin,
      emailVerified: verified,
      // The directory card other members see. Taken from the private profile.
      card: member ? { name: member.name, email: member.email, phone: member.phone || '' } : null,
      async logIn(email, password) {
        await signInWithEmailAndPassword(auth, email, password);
      },
      async signUp({ name, phone, email, password }) {
        signingUp.current = true;
        try {
          const cred = await createUserWithEmailAndPassword(auth, email, password);
          await saveNewMember(db, cred.user.uid, { name, phone, email: cred.user.email });
          // Needed before accepting invitations. Firebase sends this email; Many Hands sends none itself.
          await sendEmailVerification(cred.user).catch(() => {});
        } finally {
          signingUp.current = false;
        }
      },
      async sendVerification() {
        await sendEmailVerification(auth.currentUser);
      },
      // After clicking the link in the email: reload the account and get a token that says "verified".
      async refreshVerification() {
        await auth.currentUser.reload();
        await auth.currentUser.getIdToken(true);
        setVerified(Boolean(auth.currentUser.emailVerified));
        return auth.currentUser.emailVerified;
      },
      async resetPassword(email) {
        await sendPasswordResetEmail(auth, email);
      },
      // Returns 'updated', or 'verification-sent' when the project requires the new address to be confirmed first.
      async changeEmail(email, password) {
        const current = auth.currentUser;
        if (password) {
          await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, password));
        }
        try {
          await updateEmail(current, email);
          await current.getIdToken(true);
          return 'updated';
        } catch (e) {
          if (e.code !== 'auth/operation-not-allowed') throw e;
          await verifyBeforeUpdateEmail(current, email);
          return 'verification-sent';
        }
      },
      async logOut() {
        // Nothing personal should stay on a shared device after logging out.
        lastUid.current = null; // this tab reloads itself below
        forgetPersonalStorage();
        forgetPhotos();
        await signOut(auth);
        await terminate(db);
        try {
          await clearIndexedDbPersistence(db);
          writeOwner(null);
        } catch {
          // Another tab still holds the cache. It reloads on sign-out; the next sign-in on this device
          // sees the leftover owner and clears the cache before reading anything.
        }
        window.location.reload();
      },
    }),
    [user, member, banned, isAdmin, verified],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
