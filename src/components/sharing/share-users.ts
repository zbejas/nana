import { getUserAvatarUrl } from '../../lib/users';

/**
 * Share payloads carry the users avatar filename, not a URL. The rest of the
 * app renders avatars through the `/api/v1` file facade, so sharing uses the
 * same canonical avatar URL helper.
 */
export function shareUserAvatarUrl(
  user: { id?: string | null; avatar?: string | null } | null | undefined,
  thumb = '100x100'
): string | null {
  return getUserAvatarUrl(user, thumb);
}

export function displayShareUserName(
  user: { name?: string; email?: string } | null | undefined
): string {
  return user?.name?.trim() || user?.email?.trim() || 'Unnamed user';
}
