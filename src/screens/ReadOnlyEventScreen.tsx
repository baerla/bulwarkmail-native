// A widget's event of a signed-in account that is not the active one. Tapping
// it must not switch the whole app to that account, so the event is read
// through a client of its own and shown read-only (docs/adr/0001). Replying to
// an invitation works; "Open in <account>" is the old behaviour (switch, then
// open it in the Calendar tab).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type { Calendar, CalendarEvent } from '../api/types';
import { EventDetailSheet } from '../components/calendar/EventDetailSheet';
import { getUserParticipantId } from '../lib/calendar-participants';
import type { RootStackParamList } from '../navigation/types';
import { setPendingCalendarOpen } from '../navigation/pending-calendar-open';
import { useAccountStore } from '../stores/account-store';
import { useAuthStore } from '../stores/auth-store';
import { useLocaleStore } from '../stores/locale-store';
import { useSettingsStore } from '../stores/settings-store';
import { toast } from '../stores/toast-store';
import { useColors } from '../theme/colors';
import { loadCalendars, loadEventById, loadSelfEmails } from '../widgets/calendar-jmap';
import { openClient, rsvp } from '../widgets/jmap';
import type { JMAPClient } from '../api/jmap-client';

type Status = 'accepted' | 'declined' | 'tentative';

export default function ReadOnlyEventScreen() {
  const c = useColors();
  const t = useLocaleStore((s) => s.t);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { appAccountId, serverId, jmapAccountId, occurrence } =
    useRoute<RouteProp<RootStackParamList, 'ReadOnlyEvent'>>().params;
  const account = useAccountStore((s) => s.accounts.find((a) => a.id === appAccountId));
  const timeFormat = useSettingsStore((s) => s.calendarTimeFormat);
  const label = account?.displayName || account?.email || account?.username || appAccountId;

  const [event, setEvent] = useState<CalendarEvent | null>(null);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [selfEmails, setSelfEmails] = useState<string[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [sheetOpen, setSheetOpen] = useState(true);
  const clientRef = React.useRef<JMAPClient | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const client = await openClient(appAccountId);
        if (!client) throw new Error('no session');
        clientRef.current = client;
        const [cals, emails] = await Promise.all([loadCalendars(client), loadSelfEmails(client)]);
        const loaded = await loadEventById(client, cals, serverId, jmapAccountId, occurrence);
        if (!alive) return;
        setCalendars(cals);
        setSelfEmails(emails);
        setEvent(loaded);
        setState(loaded ? 'ready' : 'missing');
      } catch {
        if (alive) setState('missing');
      }
    })();
    return () => { alive = false; };
  }, [appAccountId, serverId, jmapAccountId, occurrence]);

  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] } as never));

  const openInAccount = async () => {
    await useAuthStore.getState().switchAccount(appAccountId);
    if (useAuthStore.getState().activeAccountId !== appAccountId) return;
    setPendingCalendarOpen({
      kind: 'event',
      eventId: jmapAccountId ? `${jmapAccountId}:${serverId}` : serverId,
      serverId,
      accountId: jmapAccountId,
    });
    navigation.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'Calendar' } }] } as never);
  };

  const onRsvp = async (e: CalendarEvent, participantId: string, status: Status) => {
    const client = clientRef.current;
    const ok = client ? await rsvp(client, serverId, participantId, status, jmapAccountId).catch(() => false) : false;
    if (!ok) {
      toast.error(t('calendar.rsvp_failed', 'Couldn’t send your answer. Try again.'));
      return;
    }
    setEvent({
      ...e,
      participants: {
        ...e.participants,
        [participantId]: { ...e.participants?.[participantId], participationStatus: status },
      },
    } as CalendarEvent);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
      {state === 'loading' && <ActivityIndicator color={c.primary} />}
      {state === 'missing' && (
        <Text style={{ color: c.text, textAlign: 'center' }}>
          {t('calendar.event_unavailable', 'This event can’t be loaded right now.')}
        </Text>
      )}
      <Text style={{ color: c.textMuted }}>{label}</Text>
      {state !== 'loading' && (
        <>
          <Pressable accessibilityRole="button" onPress={() => void openInAccount()} style={{ padding: 12 }}>
            <Text style={{ color: c.primary, fontWeight: '600' }}>
              {t('calendar.open_in_account', 'Open in {account}', { account: label })}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={goBack} style={{ padding: 12 }}>
            <Text style={{ color: c.text }}>{t('common.close', 'Close')}</Text>
          </Pressable>
        </>
      )}
      <EventDetailSheet
        event={sheetOpen && state === 'ready' ? event : null}
        calendars={calendars}
        timeFormat={timeFormat}
        currentUserEmails={selfEmails}
        onClose={() => setSheetOpen(false)}
        onRsvp={onRsvp}
      />
    </View>
  );
}
