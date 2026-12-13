import { useAuth } from '../auth/AuthContext';
import { ROLE_META } from '../../utils/permissions';

export type AccountIdentity = {
  name: string;
  roleLabel: string;
  initials: string;
  avatarUrl: string | undefined;
};

function metaString(meta: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = meta?.[key];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/** Signed-in user's name, role label and initials for the account menu (B-08). */
export function useAccountIdentity(): AccountIdentity {
  const { user, resolvedRole } = useAuth();
  const meta = user?.user_metadata as Record<string, unknown> | undefined;
  const name =
    metaString(meta, 'full_name') ||
    metaString(meta, 'name') ||
    user?.email ||
    'Signed in';
  const roleLabel = resolvedRole ? ROLE_META[resolvedRole]?.label ?? '' : '';
  const parts = name.split(/[\s@._-]+/).filter(Boolean);
  const initials =
    (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase();
  const avatarUrl = metaString(meta, 'avatar_url') || metaString(meta, 'picture');
  return { name, roleLabel, initials, avatarUrl };
}
