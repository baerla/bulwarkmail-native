import { describe, expect, it } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { refreshSnapshot } from '../build';
import { loadRefreshRecord } from '../refresh-record';

// No account is signed in, so a refresh builds an empty snapshot without any network.
describe('refresh trigger in the refresh record', () => {
  it('names the caller that joined a run in flight', async () => {
    await AsyncStorage.clear();
    // The app's own refresh starts first; the periodic job joins it.
    const app = refreshSnapshot({ trigger: 'foreground' });
    const job = refreshSnapshot({ trigger: 'worker' });
    await Promise.all([app, job]);
    expect((await loadRefreshRecord())?.trigger).toBe('worker');
  });

  it('writes each run under its own trigger when they do not overlap', async () => {
    await AsyncStorage.clear();
    await refreshSnapshot({ trigger: 'push' });
    expect((await loadRefreshRecord())?.trigger).toBe('push');
    await refreshSnapshot({ trigger: 'background' });
    expect(await loadRefreshRecord()).toMatchObject({ trigger: 'background', ok: true });
  });
});
