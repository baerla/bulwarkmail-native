import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadLocal, pruneAccountSelections, saveLocal } from '../local-state';

describe('pruneAccountSelections', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('removes only the signed-out account from Custom selections', async () => {
    await saveLocal(1, { calendars: { mode: 'custom', calendars: ['a|1', 'b|2', 'a|3'] }, triageId: 'x' });
    await pruneAccountSelections('a');
    expect(await loadLocal(1)).toEqual({ calendars: { mode: 'custom', calendars: ['b|2'] }, triageId: 'x' });
  });

  it('leaves Same as calendar view and widgets without a choice alone', async () => {
    await saveLocal(2, { calendars: { mode: 'view' } });
    await saveLocal(3, { triageId: 'y' });
    await pruneAccountSelections('a');
    expect(await loadLocal(2)).toEqual({ calendars: { mode: 'view' } });
    expect(await loadLocal(3)).toEqual({ triageId: 'y' });
  });

  it('keeps a Custom selection that ends up empty as Custom (the widget then asks to choose)', async () => {
    await saveLocal(4, { calendars: { mode: 'custom', calendars: ['a|1'] } });
    await pruneAccountSelections('a');
    expect(await loadLocal(4)).toEqual({ calendars: { mode: 'custom', calendars: [] } });
  });
});
