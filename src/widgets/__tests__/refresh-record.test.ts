import { describe, expect, it } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadRefreshRecord, saveRefreshRecord, triggerFrom } from '../refresh-record';

describe('refresh record', () => {
  it('keeps the latest refresh with its trigger and outcome', async () => {
    await saveRefreshRecord({ at: 1000, trigger: 'worker', ok: true });
    await saveRefreshRecord({ at: 2000, trigger: 'background', ok: false, error: 'offline' });
    expect(await loadRefreshRecord()).toEqual({ at: 2000, trigger: 'background', ok: false, error: 'offline' });
  });

  it('reads nothing when no refresh has run or the stored value is not a record', async () => {
    await AsyncStorage.clear();
    expect(await loadRefreshRecord()).toBeNull();
    await AsyncStorage.setItem('widgets:refresh-record', JSON.stringify({ at: 1, trigger: 'elsewhere', ok: true }));
    expect(await loadRefreshRecord()).toBeNull();
  });

  it('maps an unknown trigger from a headless task to the periodic job', () => {
    expect(triggerFrom('push')).toBe('push');
    expect(triggerFrom('widget-added')).toBe('widget-added');
    expect(triggerFrom(undefined)).toBe('worker');
    expect(triggerFrom('nonsense')).toBe('worker');
  });
});
