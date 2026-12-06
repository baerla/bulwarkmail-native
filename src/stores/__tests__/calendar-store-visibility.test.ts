import { describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';

vi.mock('../../device-sync/app/request', () => ({ requestDeviceSync: vi.fn() }));

import { useAccountStore } from '../account-store';
import { useCalendarStore } from '../calendar-store';
import { LEGACY_HIDDEN_KEY, readHidden } from '../../lib/calendar-visibility';

const account = (id: string) => ({
  id, serverUrl: 'https://mail.example', username: id, displayName: id, email: `${id}@example.com`,
  avatarColor: '#000', lastLoginAt: 0, isConnected: true, hasError: false, isDefault: false,
}) as never;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// One flow: hydration and the account subscription are set up once per module.
describe('calendar view selection in the calendar store', () => {
  it('migrates, follows the active account and forgets per account', async () => {
    await AsyncStorage.setItem(LEGACY_HIDDEN_KEY, JSON.stringify(['shared-cal']));
    useAccountStore.setState({ accounts: [account('a'), account('b')], activeAccountId: 'a' });

    await useCalendarStore.getState().hydrate();
    // Both accounts start with the view they had.
    expect(useCalendarStore.getState().hiddenCalendarIds).toEqual(['shared-cal']);
    expect(await readHidden('b')).toEqual(['shared-cal']);

    // Hiding in account a leaves account b alone.
    useCalendarStore.getState().toggleCalendarVisibility('work');
    await settle();
    expect(await readHidden('a')).toEqual(['shared-cal', 'work']);
    expect(await readHidden('b')).toEqual(['shared-cal']);

    // Switching brings back b's own list, and changes go to b.
    useAccountStore.setState({ activeAccountId: 'b' });
    await settle();
    expect(useCalendarStore.getState().hiddenCalendarIds).toEqual(['shared-cal']);
    useCalendarStore.getState().setCalendarHidden('shared-cal', false);
    await settle();
    expect(await readHidden('b')).toEqual([]);
    expect(await readHidden('a')).toEqual(['shared-cal', 'work']);

    // A server change of a (not on screen) leaves b's list on screen.
    useCalendarStore.getState().setCalendarHidden('family', true);
    await useCalendarStore.getState().forgetHiddenCalendars('a');
    expect(await readHidden('a')).toEqual([]);
    expect(useCalendarStore.getState().hiddenCalendarIds).toEqual(['family']);

    // Removing an account drops its list.
    useAccountStore.getState().removeAccount('b');
    await settle();
    expect(await AsyncStorage.getItem('webmail:calendar:hidden:v2:b')).toBeNull();
  });
});
