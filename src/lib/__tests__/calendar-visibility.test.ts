import { beforeEach, describe, expect, it } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LEGACY_HIDDEN_KEY,
  forgetHidden,
  hiddenKey,
  migrateLegacyHidden,
  readHidden,
  writeHidden,
} from '../calendar-visibility';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('calendar view selection per account', () => {
  it('keeps each account to its own list', async () => {
    await writeHidden('a', ['work']);
    await writeHidden('b', ['family']);
    expect(await readHidden('a')).toEqual(['work']);
    expect(await readHidden('b')).toEqual(['family']);
    await forgetHidden('a');
    expect(await readHidden('a')).toEqual([]);
    expect(await readHidden('b')).toEqual(['family']);
  });

  it('reads the old shared list for an account not yet migrated', async () => {
    await AsyncStorage.setItem(LEGACY_HIDDEN_KEY, JSON.stringify(['old']));
    expect(await readHidden('a')).toEqual(['old']);
    await writeHidden('a', []);
    expect(await readHidden('a')).toEqual([]);
  });

  it('ignores stored values that are not a list of ids', async () => {
    await AsyncStorage.setItem(hiddenKey('a'), JSON.stringify({ nope: true }));
    await AsyncStorage.setItem(LEGACY_HIDDEN_KEY, 'not json');
    expect(await readHidden('a')).toEqual([]);
    await AsyncStorage.setItem(hiddenKey('b'), JSON.stringify(['x', 3, 'y']));
    expect(await readHidden('b')).toEqual(['x', 'y']);
  });
});

describe('migrateLegacyHidden', () => {
  it('copies the shared list to every account without its own, then drops it', async () => {
    await AsyncStorage.setItem(LEGACY_HIDDEN_KEY, JSON.stringify(['c1']));
    await writeHidden('b', ['mine']);

    await migrateLegacyHidden(['a', 'b']);

    expect(await readHidden('a')).toEqual(['c1']);
    expect(await readHidden('b')).toEqual(['mine']);
    expect(await AsyncStorage.getItem(LEGACY_HIDDEN_KEY)).toBeNull();
  });

  it('runs once: an account signed in later starts with nothing hidden', async () => {
    await AsyncStorage.setItem(LEGACY_HIDDEN_KEY, JSON.stringify(['c1']));
    await migrateLegacyHidden(['a']);
    await migrateLegacyHidden(['a', 'c']);
    expect(await readHidden('a')).toEqual(['c1']);
    expect(await readHidden('c')).toEqual([]);
  });

  it('keeps the shared list while there is no account to give it to', async () => {
    await AsyncStorage.setItem(LEGACY_HIDDEN_KEY, JSON.stringify(['c1']));
    await migrateLegacyHidden([]);
    expect(await AsyncStorage.getItem(LEGACY_HIDDEN_KEY)).toBe(JSON.stringify(['c1']));
  });

  it('drops an unreadable shared list', async () => {
    await AsyncStorage.setItem(LEGACY_HIDDEN_KEY, 'garbage');
    await migrateLegacyHidden(['a']);
    expect(await AsyncStorage.getItem(LEGACY_HIDDEN_KEY)).toBeNull();
    expect(await readHidden('a')).toEqual([]);
  });
});
