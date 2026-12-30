import React from 'react';
import { AppState, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { Lock } from './icons';
import Button from './Button';
import { MODAL_ORIENTATIONS } from '../lib/modal-orientations';
import {
  authenticateDevice,
  forgetDevicePrompts,
  getInitialAppLockEnabled,
  guardWindows,
  isDeviceAuthInProgress,
  isLeavingApp,
  revealWindows,
  setAppLockState,
  shouldLockAfterBackground,
  syncNativeAppLockEnabled,
} from '../lib/app-lock';
import { useSettingsStore } from '../stores/settings-store';
import { useLocaleStore } from '../stores/locale-store';
import { useColors } from '../theme/colors';
import { spacing, typography, type ThemePalette } from '../theme/tokens';

/**
 * Full-screen device-credential lock gate (#203). Uses a native Modal so it
 * covers every screen and open sheet, and raises an opaque cover while inactive
 * so app-switcher snapshots never expose mail content.
 */
export function AppLockGate() {
  const c = useColors();
  const styles = React.useMemo(() => makeStyles(c), [c]);
  const t = useLocaleStore((s) => s.t);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const appLockGraceSeconds = useSettingsStore((s) => s.appLockGraceSeconds);

  const [locked, setLockedState] = React.useState(() => getInitialAppLockEnabled());
  // Links and notification taps wait on this (whenUnlocked), so it is told at
  // once rather than after the next render.
  const setLocked = React.useCallback((next: boolean) => {
    setAppLockState({ locked: next });
    setLockedState(next);
  }, []);
  const [privacyCover, setPrivacyCover] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [unlocking, setUnlocking] = React.useState(false);

  const lockedRef = React.useRef(locked);
  lockedRef.current = locked;
  const initializedRef = React.useRef(false);
  const backgroundedAtRef = React.useRef<number | null>(null);
  const authenticatingRef = React.useRef(false);
  const appStateRef = React.useRef<string | null | undefined>(AppState.currentState);

  const promptUnlock = React.useCallback(async () => {
    if (authenticatingRef.current) return;
    authenticatingRef.current = true;
    setUnlocking(true);
    setError(null);
    try {
      const ok = await authenticateDevice(
        t('settings.security.app_lock.prompt_title', 'Unlock Bulwark'),
        t('settings.security.app_lock.prompt_subtitle', 'Confirm your device credentials to continue.'),
      );
      if (ok) {
        backgroundedAtRef.current = null;
        setLocked(false);
        revealWindows();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('settings.security.app_lock.failed', 'Could not verify your device credentials.'));
    } finally {
      authenticatingRef.current = false;
      setUnlocking(false);
    }
  }, [t, setLocked]);

  // A gate that goes away takes its screen, and any prompt on it, with it.
  // The window guard stays as it is: the gate that replaces this one may have
  // set it already, and switching it off here would leave that one unguarded.
  React.useEffect(() => forgetDevicePrompts, []);

  // Android covers the windows natively while the app is away: a Modal set
  // from here comes too late for the way back (see AppLockWindowGuard).
  React.useEffect(() => {
    if (!hydrated) return;
    guardWindows(appLockEnabled, c.background);
    if (!appLockEnabled) revealWindows();
  }, [hydrated, appLockEnabled, c.background]);

  React.useEffect(() => {
    if (!hydrated) return;
    setAppLockState({ enabled: appLockEnabled });
    void syncNativeAppLockEnabled(appLockEnabled);
    if (!appLockEnabled) {
      initializedRef.current = true;
      backgroundedAtRef.current = null;
      setLocked(false);
      setPrivacyCover(false);
      setError(null);
      return;
    }
    if (!initializedRef.current) {
      initializedRef.current = true;
      setLocked(true);
      void promptUnlock();
    }
  }, [hydrated, appLockEnabled, promptUnlock, setLocked]);

  React.useEffect(() => {
    if (!hydrated || !appLockEnabled) return undefined;
    const sub = AppState.addEventListener('change', (next) => {
      const prev = appStateRef.current;
      appStateRef.current = next;
      if (next !== 'active') {
        if (isLeavingApp(next)) {
          if (backgroundedAtRef.current === null) backgroundedAtRef.current = Date.now();
          // Android has its native cover.
          if (Platform.OS !== 'android') setPrivacyCover(true);
        }
        return;
      }
      if (prev !== 'active') {
        setPrivacyCover(false);
        if (authenticatingRef.current) return;
        // Still locked: the prompt was just dismissed, so it isn't opened again at once.
        if (lockedRef.current && isDeviceAuthInProgress()) return;
        const mustLock = shouldLockAfterBackground(appLockEnabled, appLockGraceSeconds, backgroundedAtRef.current, Date.now());
        if (mustLock) {
          setLocked(true);
          void promptUnlock();
        } else {
          backgroundedAtRef.current = null;
          if (!lockedRef.current) revealWindows();
        }
      }
    });
    return () => sub.remove();
  }, [hydrated, appLockEnabled, appLockGraceSeconds, promptUnlock, setLocked]);

  if (!locked && !privacyCover) return null;

  return (
    <Modal
      visible
      transparent={false}
      animationType="none"
      statusBarTranslucent
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={() => undefined}
    >
      {/* AppLockWindowGuard.kt finds this window by the nativeID and leaves it uncovered. */}
      <View style={styles.screen} testID="app-lock-gate" nativeID="app-lock-gate" collapsable={false}>
        {locked && (
          <View style={styles.content}>
            <Lock size={32} color={c.text} />
            <Text style={styles.title}>{t('settings.security.app_lock.locked_title', 'Bulwark is locked')}</Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Button
              size="lg"
              disabled={unlocking}
              onPress={() => { void promptUnlock(); }}
            >
              {t('settings.security.app_lock.unlock', 'Unlock')}
            </Button>
          </View>
        )}
      </View>
    </Modal>
  );
}

function makeStyles(c: ThemePalette) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: c.background,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xxxl,
    },
    content: {
      alignItems: 'center',
      gap: spacing.xl,
      maxWidth: 320,
    },
    title: {
      ...typography.h2,
      color: c.text,
      textAlign: 'center',
    },
    error: {
      ...typography.caption,
      color: c.error,
      textAlign: 'center',
    },
  });
}
