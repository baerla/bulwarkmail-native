// Configure screen of the event widgets (Android): which calendars this one
// widget shows (docs/adr/0001). It runs in WidgetConfigurationActivity's own
// React root, not inside the app, so it reads the widget snapshot and the
// account registry directly instead of hydrating the app's stores. Nothing
// here may import a store or App wiring.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';
import type { WidgetConfigurationScreenProps } from 'react-native-android-widget';

import { authenticateDevice, readAppLockEnabled } from '../../lib/app-lock';
import { refreshSnapshot, readRegistry } from '../build';
import { openClient } from '../jmap';
import { loadCalendars, supportsCalendars } from '../calendar-jmap';
import { calendarKey, selectionOf, type WidgetCalendarSelection } from '../calendar-selection';
import { loadLocal, saveLocal } from '../local-state';
import { renderFor } from '../render';
import { loadSnapshot, type CalendarDirectoryAccount, type WidgetSnapshot } from '../snapshot';
import { makeFmt } from '../format';
import { DARK, LIGHT, normalizeHex } from '../theme';

type Dir = CalendarDirectoryAccount[];

/** Accounts whose live calendar list could not be read (shown from the snapshot with a note). */
async function refreshDirectory(known: Dir): Promise<{ directory: Dir; stale: string[] }> {
  const { accounts } = await readRegistry();
  const stale: string[] = [];
  const directory = await Promise.all(accounts.map(async (account): Promise<CalendarDirectoryAccount> => {
    const cached = known.find((d) => d.accountId === account.id);
    const label = account.displayName || account.email || account.username || account.id;
    try {
      const client = await openClient(account.id);
      if (!client) throw new Error('offline');
      if (!supportsCalendars(client)) return { accountId: account.id, label, calendars: [] };
      const live = await loadCalendars(client);
      // Task-only calendars of other accounts can't be told apart without an
      // object scan, so a calendar the last snapshot left out stays out.
      const allowed = cached ? new Set(cached.calendars.map((c) => c.key)) : null;
      const calendars = live
        .map((c) => ({ key: calendarKey(account.id, c.id), name: c.name, color: normalizeHex(c.color), shared: !!c.isShared }))
        .filter((c) => !allowed || allowed.has(c.key));
      return { accountId: account.id, label, calendars };
    } catch {
      stale.push(account.id);
      return cached ? { ...cached, label } : { accountId: account.id, label, calendars: [] };
    }
  }));
  return { directory, stale };
}

function CalendarChoice({ widgetInfo, renderWidget, setResult }: WidgetConfigurationScreenProps) {
  const [snapshot, setSnapshot] = useState<WidgetSnapshot | null>(null);
  const [directory, setDirectory] = useState<Dir>([]);
  const [stale, setStale] = useState<string[]>([]);
  const [selection, setSelection] = useState<WidgetCalendarSelection>({ mode: 'view' });
  const [local, setLocal] = useState<Record<string, unknown>>({});
  const system = useColorScheme();

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [snap, stored] = await Promise.all([loadSnapshot(), loadLocal(widgetInfo.widgetId)]);
      if (!alive) return;
      setSnapshot(snap);
      setLocal(stored);
      setSelection(selectionOf(stored));
      const cached = snap?.calendar.directory ?? [];
      setDirectory(cached);
      const fresh = await refreshDirectory(cached);
      if (!alive) return;
      setDirectory(fresh.directory);
      setStale(fresh.stale);
    })();
    return () => { alive = false; };
  }, [widgetInfo.widgetId]);

  const f = useMemo(() => makeFmt(snapshot?.locale ?? 'en', snapshot?.hour12 ?? false), [snapshot]);
  const dark = snapshot?.theme === 'dark' || (snapshot?.theme !== 'light' && system === 'dark');
  const p = dark ? DARK : LIGHT;
  const c = {
    bg: String(p.bg), fg: String(p.fg), muted: String(p.muted), border: String(p.border),
    primary: String(p.primary), primaryFg: String(p.primaryFg), track: String(p.mutedBg),
  };

  const chosen = selection.mode === 'custom' ? new Set(selection.calendars) : new Set<string>();
  const toggle = (key: string) => {
    const next = new Set(chosen);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelection({ mode: 'custom', calendars: [...next] });
  };

  const save = async () => {
    // Keys of calendars that no longer exist are dropped, as the build does.
    const known = new Set(directory.flatMap((d) => d.calendars.map((cal) => cal.key)));
    const calendars = selection.mode === 'custom'
      ? { mode: 'custom' as const, calendars: selection.calendars.filter((k) => known.has(k) || stale.some((id) => k.startsWith(`${id}|`))) }
      : { mode: 'view' as const };
    const next = { ...local, calendars };
    await saveLocal(widgetInfo.widgetId, next);
    // Calendars no widget needed before aren't in the snapshot's events yet.
    const have = new Set(snapshot?.calendar.viewSelection ?? []);
    const needsLoad = calendars.mode === 'custom' && calendars.calendars.some((k) => !have.has(k));
    const latest = needsLoad ? await refreshSnapshot() : (await loadSnapshot()) ?? snapshot;
    if (latest) renderWidget(renderFor(widgetInfo.widgetName, latest, widgetInfo, next));
    setResult('ok');
  };

  const t = f.t;
  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <Text style={[styles.title, { color: c.fg }]}>{t('widgets.config.title', 'Calendars for this widget')}</Text>
      <View style={[styles.segment, { backgroundColor: c.track }]}>
        {(['view', 'custom'] as const).map((mode) => {
          const on = selection.mode === mode;
          return (
            <Pressable
              key={mode}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setSelection(mode === 'view' ? { mode } : { mode, calendars: [...chosen] })}
              style={[styles.segmentItem, on && { backgroundColor: c.primary }]}
            >
              <Text style={{ color: on ? c.primaryFg : c.fg, fontWeight: '600' }}>
                {mode === 'view' ? t('widgets.config.same_as_view', 'Same as calendar view') : t('widgets.config.custom', 'Custom')}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <ScrollView style={styles.list}>
        {selection.mode === 'view' ? (
          <Text style={{ color: c.muted }}>
            {t('widgets.config.view_hint', 'Shows the calendars switched on in the calendar view of each account.')}
          </Text>
        ) : directory.map((account) => (
          <View key={account.accountId} style={styles.section}>
            <Text style={[styles.header, { color: c.muted }]}>{account.label}</Text>
            {stale.includes(account.accountId) && (
              <Text style={{ color: c.muted, fontSize: 12 }}>
                {t('widgets.config.offline', 'Couldn’t reach this account. Showing the calendars last seen.')}
              </Text>
            )}
            {account.calendars.length === 0 && (
              <Text style={{ color: c.muted }}>{t('widgets.config.no_calendars', 'No calendars')}</Text>
            )}
            {account.calendars.map((cal) => {
              const on = chosen.has(cal.key);
              return (
                <Pressable
                  key={cal.key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() => toggle(cal.key)}
                  style={styles.row}
                >
                  <View style={[styles.box, { borderColor: c.border }, on && { backgroundColor: c.primary, borderColor: c.primary }]}>
                    {on && <Text style={{ color: c.primaryFg, fontSize: 12 }}>✓</Text>}
                  </View>
                  <View style={[styles.dot, { backgroundColor: cal.color }]} />
                  <Text style={{ color: c.fg, flex: 1 }} numberOfLines={1}>{cal.name}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={() => setResult('cancel')} style={styles.button}>
          <Text style={{ color: c.fg }}>{t('common.cancel', 'Cancel')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => void save()} style={[styles.button, { backgroundColor: c.primary }]}>
          <Text style={{ color: c.primaryFg, fontWeight: '600' }}>{t('common.save', 'Save')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// The app lock covers this screen too: it is a React root of its own, without
// AppLockGate, and names accounts and calendars. Nothing is loaded before the
// unlock, and every opening asks, whatever the grace time.
export default function WidgetCalendarConfigScreen(props: WidgetConfigurationScreenProps) {
  const [unlocked, setUnlocked] = useState(false);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locale, setLocale] = useState('en');
  const system = useColorScheme();
  const t = useMemo(() => makeFmt(locale, false).t, [locale]);
  const p = system === 'dark' ? DARK : LIGHT;

  const unlock = useCallback(async (language: string) => {
    const say = makeFmt(language, false).t;
    setError(null);
    try {
      const ok = await authenticateDevice(
        say('settings.security.app_lock.prompt_title', 'Unlock Bulwark'),
        say('settings.security.app_lock.prompt_subtitle', 'Confirm your device credentials to continue.'),
      );
      if (ok) setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : say('settings.security.app_lock.failed', 'Could not verify your device credentials.'));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [enabled, snapshot] = await Promise.all([readAppLockEnabled(), loadSnapshot()]);
      if (!alive) return;
      const language = snapshot?.locale ?? 'en';
      setLocale(language);
      if (!enabled) {
        setUnlocked(true);
        return;
      }
      setLocked(true);
      await unlock(language);
    })();
    return () => { alive = false; };
  }, [unlock]);

  if (unlocked) return <CalendarChoice {...props} />;
  return (
    <View style={[styles.root, styles.lock, { backgroundColor: String(p.bg) }]}>
      {locked && (
        <>
          <Text style={[styles.title, { color: String(p.fg) }]}>{t('settings.security.app_lock.locked_title', 'Bulwark is locked')}</Text>
          {error ? <Text style={{ color: String(p.muted), textAlign: 'center' }}>{error}</Text> : null}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={() => props.setResult('cancel')} style={styles.button}>
              <Text style={{ color: String(p.fg) }}>{t('common.cancel', 'Cancel')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void unlock(locale)} style={[styles.button, { backgroundColor: String(p.primary) }]}>
              <Text style={{ color: String(p.primaryFg), fontWeight: '600' }}>{t('settings.security.app_lock.unlock', 'Unlock')}</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  lock: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  root: { flex: 1, padding: 20, paddingTop: 48 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 16 },
  segment: { flexDirection: 'row', borderRadius: 10, padding: 3, marginBottom: 16 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 8 },
  list: { flex: 1 },
  section: { marginBottom: 16 },
  header: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, minHeight: 44 },
  box: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, paddingTop: 12 },
  button: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8 },
});
