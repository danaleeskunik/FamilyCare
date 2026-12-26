import { photoUrl } from '../lib/portal'

/** The companion's photo, or their first letter when there is none. */
export default function StaffAvatar({ name, photo, size = 40 }: { name: string; photo: string | null; size?: number }) {
  const src = photoUrl(photo)
  return src
    ? <img src={src} alt={name} width={size} height={size} style={{ borderRadius: '50%', objectFit: 'cover', flex: 'none' }} />
    : <span className="avatar" aria-hidden="true" style={{ width: size, height: size, flex: 'none', background: '#E3EAF2', fontSize: size * 0.4 }}>{name[0]}</span>
}
