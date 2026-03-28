'use client';

import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuthStore } from '@/stores/auth-store';
import { useChatStore, Message } from '@/stores/chat-store';

const CONNECT_WAIT_MS = 12_000;
const MESSAGE_ACK_MS = 35_000;

function isVercelHost(hostname: string): boolean {
  return hostname === 'vercel.app' || hostname.endsWith('.vercel.app');
}

/**
 * Socket.IO cannot run on Vercel serverless. URL must be another host (Railway, Render, Fly, VPS).
 */
function getSocketBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (raw) {
    const cleaned = raw.replace(/\/$/, '');
    try {
      const u = new URL(cleaned);
      if (isVercelHost(u.hostname)) {
        if (typeof console !== 'undefined') {
          console.warn(
            '[openchat] NEXT_PUBLIC_SOCKET_URL must not be your *.vercel.app site — that host only serves the Next.js app, not Socket.IO. ' +
              'On Vercel: leave this env unset (HTTP polling + REST). For sockets: deploy mini-services/chat-service (e.g. Railway/Render/Fly) and set this to the HTTPS URL of that host (port 443 / wss, not :3003).'
          );
        }
        return null;
      }
    } catch {
      /* non-URL string; pass through */
    }
    return cleaned;
  }

  if (typeof window === 'undefined') {
    return null;
  }

  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return 'http://localhost:3003';
  }

  if (isVercelHost(host)) {
    return null;
  }

  if (process.env.NODE_ENV === 'development') {
    return `http://${host}:3003`;
  }

  return null;
}

function ensureConnected(socket: Socket, ms: number): Promise<boolean> {
  if (socket.connected) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('connect', onConnect);
      resolve(v);
    };
    const onConnect = () => finish(true);
    socket.once('connect', onConnect);
    socket.connect();
    const timer = setTimeout(() => finish(socket.connected), ms);
  });
}

export type SendMessageResult = { ok: true } | { ok: false; error: string };

export function useSocket() {
  const socketRef = useRef<Socket | null>(null);
  const { user, isAuthenticated, token } = useAuthStore();
  const {
    addMessage,
    markMessageUnsent,
    upsertConversationFromMessage,
    setTypingUser,
    addOnlineUser,
    removeOnlineUser,
    setConnected,
    updateUserStatus,
    markMessagesAsSeen,
    updateSelectedConversationId,
  } = useChatStore();

  // Keep latest handlers so connect() does not need to change when store slices rebind.
  const handlersRef = useRef({
    addMessage,
    markMessageUnsent,
    upsertConversationFromMessage,
    setTypingUser,
    addOnlineUser,
    removeOnlineUser,
    setConnected,
    updateUserStatus,
    markMessagesAsSeen,
    updateSelectedConversationId,
    user,
    token,
  });
  handlersRef.current = {
    addMessage,
    markMessageUnsent,
    upsertConversationFromMessage,
    setTypingUser,
    addOnlineUser,
    removeOnlineUser,
    setConnected,
    updateUserStatus,
    markMessagesAsSeen,
    updateSelectedConversationId,
    user,
    token,
  };

  const connect = useCallback(() => {
    const u = handlersRef.current.user;
    if (!u) return;

    if (socketRef.current) {
      if (socketRef.current.connected) return;
      socketRef.current.connect();
      return;
    }

    const socketUrl = getSocketBaseUrl();
    if (!socketUrl) {
      if (typeof console !== 'undefined' && process.env.NODE_ENV === 'production') {
        console.warn(
          '[openchat] Set NEXT_PUBLIC_SOCKET_URL to your Socket.IO host (e.g. Railway HTTPS URL). Do not use your *.vercel.app site or :3003 on Vercel — there is no socket server there.'
        );
      }
      handlersRef.current.setConnected(false);
      return;
    }

    const socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 50,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 20000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('Socket connected');
      handlersRef.current.setConnected(true);
      const currentUser = handlersRef.current.user;
      if (currentUser) {
        socket.emit('join', {
          userId: currentUser.id,
          username: currentUser.username,
        });
      }
    });

    socket.on('disconnect', () => {
      console.log('Socket disconnected');
      handlersRef.current.setConnected(false);
    });

    socket.on('message', (message: Message) => {
      handlersRef.current.addMessage(message);
      const currentUser = handlersRef.current.user;
      if (currentUser) {
        handlersRef.current.upsertConversationFromMessage(message, currentUser.id);
      }
    });

    socket.on('message-sent', (message: Message) => {
      handlersRef.current.addMessage(message);
      const currentUser = handlersRef.current.user;
      if (currentUser) {
        handlersRef.current.upsertConversationFromMessage(message, currentUser.id);
      }
      if (message.conversationId && !message.conversationId.startsWith('temp-')) {
        handlersRef.current.updateSelectedConversationId(message.conversationId);
      }
    });

    socket.on('typing', (data: { senderId: string; isTyping: boolean }) => {
      handlersRef.current.setTypingUser(data.senderId, data.isTyping);
    });

    socket.on('online-users', (data: { users: Array<{ id: string }> }) => {
      data.users.forEach((u) => handlersRef.current.addOnlineUser(u.id));
    });

    socket.on('user-status', (data: { userId: string; status: string }) => {
      handlersRef.current.updateUserStatus(data.userId, data.status);
      if (data.status === 'online') {
        handlersRef.current.addOnlineUser(data.userId);
      } else {
        handlersRef.current.removeOnlineUser(data.userId);
      }
    });

    socket.on('messages-seen', (data: { messageIds: string[] }) => {
      handlersRef.current.markMessagesAsSeen(data.messageIds);
    });

    socket.on('message-unsent', (data: { messageId: string }) => {
      handlersRef.current.markMessageUnsent(data.messageId);
    });

    socket.on('error', (error: Error) => {
      console.error('Socket error:', error);
    });
  }, []);

  const disconnect = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
      setConnected(false);
    }
  }, [setConnected]);

  const sendMessage = useCallback(
    async (messageData: {
      senderId: string;
      receiverId: string;
      content: string;
      conversationId: string;
    }): Promise<SendMessageResult> => {
      const socket = socketRef.current;
      if (!socket) {
        return { ok: false, error: 'No socket' };
      }

      const online = await ensureConnected(socket, CONNECT_WAIT_MS);
      if (!online) {
        return { ok: false, error: 'Could not connect' };
      }

      const payload = {
        ...messageData,
        timestamp: new Date(),
        status: 'sent',
      };

      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          resolve({ ok: false, error: 'timeout' });
        }, MESSAGE_ACK_MS);

        socket.emit(
          'message',
          payload,
          (res: { ok: boolean; error?: string } | undefined) => {
            clearTimeout(timer);
            if (res?.ok === true) {
              resolve({ ok: true });
            } else {
              resolve({
                ok: false,
                error: res?.error ?? 'Failed to send',
              });
            }
          }
        );
      });
    },
    []
  );

  const sendTypingIndicator = useCallback((receiverId: string, isTyping: boolean) => {
    const socket = socketRef.current;
    const u = handlersRef.current.user;
    if (socket?.connected && u) {
      socket.emit('typing', {
        senderId: u.id,
        receiverId,
        isTyping,
      });
    }
  }, []);

  const markAsSeen = useCallback((messageIds: string[], senderId: string) => {
    if (!messageIds.length) return;
    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit('seen', { messageIds, senderId });
      return;
    }
    const { token, markMessagesAsSeen } = handlersRef.current;
    void (async () => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const res = await fetch('/api/messages/seen', {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ messageIds, senderId }),
        });
        if (res.ok) {
          markMessagesAsSeen(messageIds);
        }
      } catch {
        /* ignore */
      }
    })();
  }, []);

  const deleteMessageForEveryone = useCallback(async (messageId: string): Promise<boolean> => {
    const u = handlersRef.current.user;
    const socket = socketRef.current;
    if (!u || !socket) return false;
    const online = await ensureConnected(socket, CONNECT_WAIT_MS);
    if (!online) return false;
    socket.emit('delete-message', {
      messageId,
      userId: u.id,
    });
    return true;
  }, []);

  useEffect(() => {
    if (isAuthenticated && user) {
      connect();
    } else {
      disconnect();
    }

    return () => {
      disconnect();
    };
  }, [isAuthenticated, user, connect, disconnect]);

  return {
    sendMessage,
    sendTypingIndicator,
    markAsSeen,
    deleteMessageForEveryone,
    connect,
    disconnect,
  };
}
