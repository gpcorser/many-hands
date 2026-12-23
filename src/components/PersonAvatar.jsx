// A person's avatar: their photo when this account may see it (the same organizations that show their
// directory card), otherwise their initials. orgId says which organization's copy to use; without it, any
// organization both people share.
import { useEffect, useState } from 'react';
import { storage } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { photoUrl } from '../services/photos.js';
import { Avatar } from './ui.jsx';

export function usePhotoSrc(photo) {
  const [src, setSrc] = useState(null);
  const key = photo ? `${photo.path}@${photo.v}` : '';
  useEffect(() => {
    let live = true;
    setSrc(null);
    if (!photo || !storage) return undefined;
    photoUrl(storage, photo.path, photo.v).then((url) => { if (live) setSrc(url); });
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
