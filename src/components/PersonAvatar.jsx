// A person's avatar: their photo when this account may see it (the same organizations that show their
// directory card), otherwise their initials. orgId says which organization's copy to use; without it, any
// organization both people share. Every photo is read through the rules (no links), once per version.
import { useEffect, useState } from 'react';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { photoSrc } from '../lib/photo.js';
import { loadPhoto } from '../services/photos.js';
import { Avatar } from './ui.jsx';

export function usePhotoSrc(photo) {
  const [src, setSrc] = useState(null);
  const key = photo ? `${photo.orgId || ''}/${photo.uid}@${photo.v}` : '';
  useEffect(() => {
    let live = true;
    setSrc(null);
    if (!photo) return undefined;
    loadPhoto(db, photo).then((jpeg) => { if (live) setSrc(photoSrc(jpeg)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return src;
}

export default function PersonAvatar({ uid, name, orgId = null, size = 36 }) {
  const { photoOf } = useData();
  const src = usePhotoSrc(photoOf(uid, orgId));
  return <Avatar id={uid} name={name} size={size} src={src} />;
}
