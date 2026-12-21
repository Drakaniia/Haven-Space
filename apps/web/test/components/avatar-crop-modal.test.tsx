import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@haven-space/contracts/auth';
import {
  clampCropOffset,
  computeCropRect,
  AvatarCropModal,
} from '../../src/features/settings/components/AvatarCropModal';
import { syncAuthUserAvatar } from '../../src/features/settings/account.api';
import { AUTH_CHANGED_EVENT, getStoredAuth, setStoredAuth } from '../../src/features/auth/auth-store';

describe('avatar crop geometry', () => {
  it('clamps pan offset so a landscape image always covers the frame', () => {
    // 1000x500 in a 200px frame -> baseScale=0.4 -> rendered 400x200 -> maxX=100, maxY=0
    expect(clampCropOffset({ x: 250, y: 40 }, { width: 1000, height: 500 }, 200, 1)).toEqual({
      x: 100,
      y: 0,
    });
    expect(clampCropOffset({ x: -250, y: -40 }, { width: 1000, height: 500 }, 200, 1)).toEqual({
      x: -100,
      y: 0,
    });
  });

  it('computes the centered square crop rect for a landscape image', () => {
    expect(computeCropRect({ width: 1000, height: 500 }, 200, 1, { x: 0, y: 0 })).toEqual({
      sx: 250,
      sy: 0,
      sWidth: 500,
      sHeight: 500,
    });
  });

  it('shifts the crop rect opposite to drag offset when zoomed in', () => {
    // 1000x1000 in 200px frame at zoom 2 -> scale=0.4 -> sWidth=sHeight=500, maxOffset=100
    expect(computeCropRect({ width: 1000, height: 1000 }, 200, 2, { x: 100, y: 0 })).toEqual({
      sx: 0,
      sy: 250,
      sWidth: 500,
      sHeight: 500,
    });
  });
});

describe('syncAuthUserAvatar', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('preserves existing user_id and dispatches auth change event', () => {
    const existing: AuthUser = {
      user_id: 42,
      first_name: 'Ada',
      last_name: 'Lovelace',
      email: 'ada@example.com',
      role: 'boarder',
      is_verified: true,
      account_status: 'active',
      avatar_url: 'https://example.com/old.jpg',
    };
    setStoredAuth('tok-1', undefined, existing);

    const listener = vi.fn();
    window.addEventListener(AUTH_CHANGED_EVENT, listener);

    const updated = syncAuthUserAvatar('tok-1', {
      avatar_url: 'https://example.com/new.jpg',
      // API profilePayload returns `id` instead of `user_id`
      user: { first_name: 'Ada', avatar_url: 'https://example.com/new.jpg' },
    });

    window.removeEventListener(AUTH_CHANGED_EVENT, listener);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(updated?.user_id).toBe(42);
    expect(updated?.avatar_url).toBe('https://example.com/new.jpg');
    expect(getStoredAuth().user?.avatar_url).toBe('https://example.com/new.jpg');
  });

  it('updates avatar_url when API omits user payload', () => {
    const existing: AuthUser = {
      user_id: 7,
      first_name: 'Grace',
      last_name: 'Hopper',
      email: 'grace@example.com',
      role: 'landlord',
      is_verified: true,
      account_status: 'active',
      avatar_url: null,
    };
    setStoredAuth('tok-2', undefined, existing);

    const updated = syncAuthUserAvatar('tok-2', {
      avatar_url: 'https://example.com/grace.jpg',
    });

    expect(updated?.user_id).toBe(7);
    expect(updated?.avatar_url).toBe('https://example.com/grace.jpg');
  });
});

describe('AvatarCropModal', () => {
  it('renders preview controls when a file is selected and cancels cleanly', () => {
    const createObjectURL = vi.fn(() => 'blob:avatar-preview');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const file = new File(['abc'], 'photo.png', { type: 'image/png' });

    const { unmount } = render(
      <AvatarCropModal file={file} onCancel={onCancel} onConfirm={onConfirm} />
    );

    expect(screen.getByRole('dialog', { name: 'Adjust profile photo' })).toBeTruthy();
    expect(screen.getByLabelText('Zoom')).toBeTruthy();
    expect(screen.getByTestId('avatar-crop-frame')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:avatar-preview');
    vi.unstubAllGlobals();
  });
});
