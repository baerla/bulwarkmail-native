import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Alert, Platform } from 'react-native';
import { SettingsSection, SettingItem, ToggleSwitch } from './settings-section';
import Button from '../Button';
import { spacing, typography, type ThemePalette } from '../../theme/tokens';
import { useColors } from '../../theme/colors';
import { ALL_DEBUG_CATEGORIES, useSettingsStore, type DebugCategory } from '../../stores/settings-store';
import { useLocaleStore, type TranslateFn } from '../../stores/locale-store';
import { useSettingLocked } from '../../stores/policy-store';
import { clearCachedData } from '../../lib/clear-cached-data';
import { loadRefreshRecord, type RefreshRecord, type RefreshTrigger } from '../../widgets/refresh-record';

function triggerLabel(t: TranslateFn, trigger: RefreshTrigger): string {
  switch (trigger) {
    case 'worker':
      return t('settings.troubleshooting.widget_trigger.worker', 'background job');
    case 'background':
      return t('settings.troubleshooting.widget_trigger.background', 'app left the screen');
    case 'push':
      return t('settings.troubleshooting.widget_trigger.push', 'new message');
    case 'foreground':
      return t('settings.troubleshooting.widget_trigger.foreground', 'app open');
    case 'launcher':
      return t('settings.troubleshooting.widget_trigger.launcher', 'launcher timer');
    case 'widget-added':
      return t('settings.troubleshooting.widget_trigger.widget_added', 'widget added');
  }
}

/** One line for the refresh record: when, what started it, and whether it worked. */
function widgetRefreshText(t: TranslateFn, record: RefreshRecord | null): string {
  if (!record) return t('settings.troubleshooting.widget_refresh_none', 'No refresh yet.');
  const when = new Date(record.at).toLocaleString();
  const what = triggerLabel(t, record.trigger);
  return record.ok
    ? t('settings.troubleshooting.widget_refresh_ok', '{when}, {what}.', { when, what })
    : t('settings.troubleshooting.widget_refresh_failed', '{when}, {what}, failed: {error}.', {
        when,
        what,
        error: record.error ?? '',
      });
}

/** Settings → Storage & backup → Troubleshooting (webmail: the Debug page). */
export function TroubleshootingSettings() {
  const c = useColors();
  const styles = React.useMemo(() => makeStyles(c), [c]);
  const t = useLocaleStore((s) => s.t);
  const debugMode = useSettingsStore((s) => s.debugMode);
  const debugModeLocked = useSettingLocked('debugMode');
  const debugCategories = useSettingsStore((s) => s.debugCategories);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const [refreshing, setRefreshing] = useState(false);
  const [widgetRecord, setWidgetRecord] = useState<RefreshRecord | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void loadRefreshRecord().then(setWidgetRecord);
  }, []);

  const handleRefreshCache = async () => {
    setRefreshing(true);
    try {
      await clearCachedData();
    } catch (err) {
      Alert.alert(
        t('settings.advanced.refresh_cache.label', 'Refresh cached data'),
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.container}>
      <SettingsSection
        title={t('settings.troubleshooting.cache_title', 'Cached data')}
        description={t('settings.troubleshooting.cache_desc', 'When a list looks stale or wrong.')}
      >
        <SettingItem
          label={t('settings.advanced.refresh_cache.label', 'Refresh cached data')}
          description={t(
            'settings.advanced.refresh_cache.description',
            'Reload contacts, calendars, and folders from the server. Keeps your accounts and sessions — fixes a stale or wrong view without signing out.',
          )}
          noBorder
        >
          <Button variant="outline" size="sm" onPress={() => void handleRefreshCache()} loading={refreshing}>
            {t('settings.advanced.refresh_cache.button', 'Refresh')}
          </Button>
        </SettingItem>
      </SettingsSection>

      {Platform.OS === 'android' ? (
        <SettingsSection
          title={t('settings.troubleshooting.widget_refresh_title', 'Home-screen widgets')}
          description={t(
            'settings.troubleshooting.widget_refresh_desc',
            'When the widgets last refreshed, and what started it.',
          )}
        >
          <SettingItem
            label={t('settings.troubleshooting.widget_refresh_label', 'Last widget refresh')}
            description={widgetRefreshText(t, widgetRecord)}
            noBorder
          />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title={t('settings.advanced.debug_mode.label', 'Debug Mode')}
        description={t('settings.advanced.debug_mode.description', 'Enable detailed logging for troubleshooting')}
      >
        <SettingItem label={t('settings.advanced.debug_mode.label', 'Debug Mode')} noBorder={!debugMode} locked={debugModeLocked}>
          <ToggleSwitch checked={debugMode} onChange={(v) => updateSetting('debugMode', v)} />
        </SettingItem>
        {debugMode && (
          <View style={styles.categories}>
            <Text style={styles.hint}>
              {t(
                'settings.advanced.debug_categories.description',
                "Select which categories to log. Disable categories you don't need to reduce console noise.",
              )}
            </Text>
            {ALL_DEBUG_CATEGORIES.map((cat: DebugCategory, i) => (
              <SettingItem
                key={cat}
                label={t(`settings.advanced.debug_categories.${cat}`, cat)}
                description={t(`settings.advanced.debug_categories.${cat}_description`, '')}
                noBorder={i === ALL_DEBUG_CATEGORIES.length - 1}
              >
                <ToggleSwitch
                  checked={debugCategories[cat] !== false}
                  onChange={(v) => updateSetting('debugCategories', { ...debugCategories, [cat]: v })}
                />
              </SettingItem>
            ))}
          </View>
        )}
      </SettingsSection>
    </View>
  );
}

function makeStyles(c: ThemePalette) {
  return StyleSheet.create({
    container: { gap: spacing.xxl },
    categories: {
      marginStart: spacing.xs,
      paddingStart: spacing.lg,
      borderStartWidth: 2,
      borderStartColor: c.muted,
    },
    hint: { ...typography.caption, color: c.mutedForeground, paddingTop: spacing.md },
  });
}
