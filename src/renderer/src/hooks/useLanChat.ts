import { useCallback, useEffect, useRef, useState } from 'react';
import {
  appendMessage,
  discoverChatPeers,
  getChatMessages,
  getChatStatus,
  isOwnMessage,
  joinChat,
  leaveChat,
  onChatEvent,
  sendChatMessage,
  setChatApi,
  setChatEnabled,
  type ChatMessage,
  type ChatPeer,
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
  const [peers, setPeers] = useState<ChatPeer[]>([]);
  const [isDiscovering, setIsDiscovering] = useState(false);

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
  const join = useCallback((host: string, port: number) => run(() => joinChat(host, port)), [run]);
  const leave = useCallback(() => run(() => leaveChat()), [run]);
  const toggleApi = useCallback((enabled: boolean) => run(() => setChatApi(enabled)), [run]);
  const toggleEnabled = useCallback((enabled: boolean) => run(() => setChatEnabled(enabled)), [run]);

  const discover = useCallback(async () => {
    setIsDiscovering(true);
    try {
      setPeers(await discoverChatPeers());
    } catch {
      // la saisie de l'adresse ne dépend pas de la découverte
    } finally {
      setIsDiscovering(false);
    }
  }, []);

  // Recherche automatique des autres PC tant que l'onglet Discussion est visible
  // et qu'on n'est pas déjà dans un salon.
  const searching = visible && status?.role !== 'member';
  useEffect(() => {
    if (!searching) return;
    discover();
    const timer = setInterval(discover, 5000);
    return () => clearInterval(timer);
  }, [searching, discover]);

  return { status, messages, unread, error, busy, peers, isDiscovering, send, join, leave, toggleApi, toggleEnabled, discover };
}

export type LanChatState = ReturnType<typeof useLanChat>;
