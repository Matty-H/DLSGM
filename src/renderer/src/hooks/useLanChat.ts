import { useCallback, useEffect, useRef, useState } from 'react';
import {
  appendMessage,
  getChatMessages,
  getChatStatus,
  isOwnMessage,
  onChatEvent,
  sendChatMessage,
  setChatApi,
  setChatEnabled,
  type ChatMessage,
  type ChatStatus
} from '../lib/lanChat.js';
import { ipcErrorMessage } from '../lib/gameTools.js';

/**
 * État de la discussion en réseau local. Monté au niveau de l'App : les
 * messages continuent d'arriver pendant qu'on est sur un autre onglet, et
 * la pastille de l'onglet Partage compte ceux qu'on n'a pas encore vus.
 */
export function useLanChat(visible: boolean) {
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const deviceRef = useRef('');
  deviceRef.current = status?.deviceName ?? '';

  const reload = useCallback(() => {
    getChatMessages().then(setMessages).catch(() => undefined);
  }, []);

  useEffect(() => {
    getChatStatus().then(setStatus).catch(() => undefined);
    reload();
    return onChatEvent(event => {
      if (event.type === 'status') setStatus(event.status);
      else if (event.type === 'reset') {
        setUnread(0);
        reload();
      } else {
        setMessages(prev => appendMessage(prev, event.message));
        if (!visibleRef.current && !isOwnMessage(event.message, deviceRef.current)) setUnread(n => n + 1);
      }
    });
  }, [reload]);

  useEffect(() => {
    if (visible) setUnread(0);
  }, [visible]);

  const run = useCallback(async (action: () => Promise<ChatStatus | void>) => {
    setError(null);
    setBusy(true);
    try {
      const next = await action();
      if (next) setStatus(next);
    } catch (e) {
      setError(ipcErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const send = useCallback((text: string) => run(() => sendChatMessage(text)), [run]);
  const toggleApi = useCallback((enabled: boolean) => run(() => setChatApi(enabled)), [run]);
  const toggleEnabled = useCallback((enabled: boolean) => run(() => setChatEnabled(enabled)), [run]);

  // La recherche des autres PC et le regroupement sous un seul salon se font dans main (lan-chat.ts).
  return { status, messages, unread, error, busy, send, toggleApi, toggleEnabled };
}

export type LanChatState = ReturnType<typeof useLanChat>;
