import { useCallback, useEffect, useState } from 'react';
import type { MissionId } from '../api';

/** One home-screen conversation, kept in this browser only. */
export interface ChatMessage {
  role: 'learner' | 'sense';
  text: string;
  /** Sarita's lesson suggestion for the question before it. */
  missionId?: MissionId;
  reason?: string;
  failed?: boolean;
}
export interface Chat { id: string; title: string; updated: number; messages: ChatMessage[] }

const KEY = 'chartsense.chats';
const MAX_CHATS = 30;
const MAX_MESSAGES = 60;

function load(): Chat[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data.filter((c): c is Chat => !!c && typeof c.id === 'string' && Array.isArray(c.messages)) : [];
  } catch { return []; }
}

export const hasChats = () => load().length > 0;

export const titleFrom = (text: string) => { const t = text.trim().replace(/\s+/g, ' '); return t.length > 48 ? `${t.slice(0, 47)}…` : t; };

export function useChats() {
  const [chats, setChats] = useState<Chat[]>(load);
  const [activeId, setActiveId] = useState<string | null>(null);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(chats)); } catch { /* not remembered */ } }, [chats]);

  /** Adds a message to a chat, creating the chat on its first message. Returns the chat id. */
  const append = useCallback((id: string | null, message: ChatMessage): string => {
    const chatId = id ?? `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    setChats((all) => {
      const found = all.find((c) => c.id === chatId);
      const chat: Chat = found
        ? { ...found, updated: Date.now(), messages: [...found.messages, message].slice(-MAX_MESSAGES) }
        : { id: chatId, title: titleFrom(message.text), updated: Date.now(), messages: [message] };
      return [chat, ...all.filter((c) => c.id !== chatId)].slice(0, MAX_CHATS);
    });
    setActiveId(chatId);
    return chatId;
  }, []);
  const remove = useCallback((id: string) => {
    setChats((all) => all.filter((c) => c.id !== id));
    setActiveId((a) => (a === id ? null : a));
  }, []);

  return { chats, active: chats.find((c) => c.id === activeId) ?? null, open: setActiveId, startNew: () => setActiveId(null), append, remove };
}
