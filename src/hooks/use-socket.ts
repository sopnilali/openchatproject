'use client';

import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuthStore } from '@/stores/auth-store';
import { useChatStore, Message } from '@/stores/chat-store';

const CONNECT_WAIT_MS = 12_000;
const MESSAGE_ACK_MS = 35_000;

/** Socket.IO must hit a long-lived server (e.g. Railway), not Vercel. */
function getSocketBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (raw) {
    return raw.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
    return 'http://localhost:3003';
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
  const { user, isAuthenticated } = useAuthStore();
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
      if (typeof console !== 'undefined') {
        console.warn(
          '[openchat] NEXT_PUBLIC_SOCKET_URL is not set. Deploy the chat service (port 3003) and set this env to its public https URL (e.g. on Vercel → Project Settings → Environment Variables).'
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
    if (socketRef.current?.connected) {
      socketRef.current.emit('seen', {
        messageIds,
        senderId,
      });
    }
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
