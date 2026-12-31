import { describe, expect, test } from 'bun:test';
import { getUserAvatarUrl } from '../../src/lib/users';
import { shareUserAvatarUrl } from '../../src/components/sharing/share-users';

describe('user avatar URLs', () => {
  test('builds a users collection file URL with the configured thumbnail', () => {
    expect(getUserAvatarUrl({ id: 'user-1', avatar: 'avatar_abc.png' })).toBe(
      '/api/v1/files/users/user-1/avatar_abc.png?thumb=100x100'
    );
    expect(
      getUserAvatarUrl({ id: 'user-1', avatar: 'avatar_abc.png' }, '300x0')
    ).toBe('/api/v1/files/users/user-1/avatar_abc.png?thumb=300x0');
  });

  test('returns null when the user or stored filename is missing', () => {
    expect(getUserAvatarUrl(null)).toBeNull();
    expect(getUserAvatarUrl({ id: 'user-1' })).toBeNull();
    expect(getUserAvatarUrl({ id: 'user-1', avatar: '' })).toBeNull();
    expect(getUserAvatarUrl({ avatar: 'avatar_abc.png' })).toBeNull();
  });

  test('encodes the id and filename through the file facade', () => {
    expect(
      getUserAvatarUrl({ id: 'user/1', avatar: 'my avatar.png' })
    ).toBe('/api/v1/files/users/user%2F1/my%20avatar.png?thumb=100x100');
  });

  test('sharing delegates to the canonical avatar helper', () => {
    const user = { id: 'user-2', avatar: 'portrait.png' };
    expect(shareUserAvatarUrl(user)).toBe(getUserAvatarUrl(user));
    expect(shareUserAvatarUrl(user)).toContain('thumb=100x100');
    expect(shareUserAvatarUrl(null)).toBeNull();
  });
});
