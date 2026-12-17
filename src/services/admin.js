// App-level moderation by console-appointed admins (admins/{uid}). Admins can lift a ban; they have
// no access to any organization's data unless they are a member like anyone else.
import { doc, writeBatch } from 'firebase/firestore';
import { requireOnline } from './common.js';

// Lets a removed person back in and puts their profile back exactly as it was.
export async function unbanMember(db, ban) {
  requireOnline();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'bans', ban.id));
  // Bans made before profiles were saved have no phone. Those people fill in their profile on next login.
  if (ban.phone) {
    batch.set(doc(db, 'members', ban.id), {
      name: ban.name,
      email: ban.email,
      phone: ban.phone,
      createdAt: ban.memberCreatedAt,
    });
  }
  await batch.commit();
}
