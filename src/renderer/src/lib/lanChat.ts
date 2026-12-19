import type { ChatEvent, ChatMessage, ChatPeer, ChatStatus } from '../../../shared/ipc-types';

/** Discussion en réseau local (voir src/main/lan-chat.ts) : surcouches IPC et regroupement des messages, sans DOM. */

export type { ChatEvent, ChatMessage, ChatPeer, ChatStatus };

export const getChatStatus = () => window.electronAPI.getChatStatus();
export const getChatMessages = () => window.electronAPI.getChatMessages();
export const sendChatMessage = (text: string) => window.electronAPI.sendChatMessage(text);
export const joinChat = (host: string, port: number) => window.electronAPI.joinChat(host, port);
export const discoverChatPeers = () => window.electronAPI.discoverChatPeers();
export const setChatEnabled = (enabled: boolean) => window.electronAPI.setChatEnabled(enabled);
export const leaveChat = () => window.electronAPI.leaveChat();
export const setChatApi = (enabled: boolean) => window.electronAPI.setChatApi(enabled);
export const onChatEvent = (callback: (event: ChatEvent) => void) => window.electronAPI.onChatEvent(callback);

/** Ajoute un message reçu : ignoré s'il est déjà là (rejeu à la reconnexion), jamais plus de `max` gardés. */
export function appendMessage(list: ChatMessage[], message: ChatMessage, max = 500): ChatMessage[] {
  if (list.some(m => m.n === message.n)) return list;
  const next = [...list, message].sort((a, b) => a.n - b.n);
  return next.length > max ? next.slice(next.length - max) : next;
}

/** Ce message vient de ce PC (ou de l'IA qui y tourne) : il s'affiche à droite et ne compte pas comme non lu. */
export function isOwnMessage(message: ChatMessage, deviceName: string): boolean {
  return message.from === deviceName || message.from.endsWith(`(${deviceName})`);
}
