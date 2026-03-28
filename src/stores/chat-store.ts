import { create } from 'zustand';

export interface User {
  id: string;
  username: string;
  email: string;
  avatarUrl: string | null;
  status: string;
}

export interface Message {
  id: string;
  senderId: string;
  receiverId: string;
  content: string;
  conversationId: string;
  timestamp: Date | string;
  status: string;
  sender?: {
    id: string;
    username: string;
    avatarUrl: string | null;
  };
  receiver?: {
    id: string;
    username: string;
    avatarUrl: string | null;
  };
}

export interface Conversation {
  id: string;
  otherUser: User | null;
  lastMessage: Message | null;
  updatedAt: Date | string;
}

interface TypingUser {
  userId: string;
  isTyping: boolean;
}

interface ChatState {
  users: User[];
  conversations: Conversation[];
  messages: Message[];
  selectedUser: User | null;
  selectedConversation: Conversation | null;
  typingUsers: TypingUser[];
  onlineUsers: string[];
  isConnected: boolean;
  setUsers: (users: User[]) => void;
  setConversations: (conversations: Conversation[]) => void;
  setMessages: (messages: Message[]) => void;
  addMessage: (message: Message) => void;
  removeMessage: (messageId: string) => void;
  markMessageUnsent: (messageId: string) => void;
  upsertConversationFromMessage: (message: Message, currentUserId: string) => void;
  setSelectedUser: (user: User | null) => void;
  setSelectedConversation: (conversation: Conversation | null) => void;
  updateSelectedConversationId: (conversationId: string) => void;
  setTypingUser: (userId: string, isTyping: boolean) => void;
  setOnlineUsers: (users: string[]) => void;
  addOnlineUser: (userId: string) => void;
  removeOnlineUser: (userId: string) => void;
  setConnected: (isConnected: boolean) => void;
  updateUserStatus: (userId: string, status: string) => void;
  markMessagesAsSeen: (messageIds: string[]) => void;
  /** Merge polled messages for one pair; keeps other chats in memory; updates sidebar for new server rows. */
  applyPolledMessagesForPair: (
    meId: string,
    otherUserId: string,
    serverList: Message[]
  ) => void;
}

export const useChatStore = create<ChatState>((set) => ({
  users: [],
  conversations: [],
  messages: [],
  selectedUser: null,
  selectedConversation: null,
  typingUsers: [],
  onlineUsers: [],
  isConnected: false,

  setUsers: (users) => set((state) => {
    // Initialize online users from the users' status
    const onlineFromDb = users.filter(u => u.status === 'online').map(u => u.id);
    // Merge with existing online users (from socket)
    const mergedOnline = [...new Set([...state.onlineUsers, ...onlineFromDb])];
    return { users, onlineUsers: mergedOnline };
  }),

  setConversations: (conversations) => set({ conversations }),

  setMessages: (messages) => set({ messages }),

  addMessage: (message) => set((state) => {
    // Check if this is an update to a temp message
    if (message.id.startsWith('temp-')) {
      return {
        messages: [...state.messages, message],
      };
    }
    // Match outgoing temp row: same content OR already marked unsent (content changed locally)
    const tempIndex = state.messages.findIndex(
      (m) =>
        m.id.startsWith('temp-') &&
        m.senderId === message.senderId &&
        m.receiverId === message.receiverId &&
        (m.content === message.content || m.status === 'unsent')
    );
    if (tempIndex !== -1) {
      const existing = state.messages[tempIndex];
      const newMessages = [...state.messages];
      // If user unsent before server ack, keep unsent text + adopt real id from server
      newMessages[tempIndex] =
        existing.status === 'unsent'
          ? {
              ...message,
              content: 'This message was unsent',
              status: 'unsent',
            }
          : message;
      return { messages: newMessages };
    }
    // Check for duplicate by ID — merge if existing row is unsent (avoid restoring text)
    const dupIndex = state.messages.findIndex((m) => m.id === message.id);
    if (dupIndex !== -1) {
      const existing = state.messages[dupIndex];
      if (existing.status === 'unsent') {
        const newMessages = [...state.messages];
        newMessages[dupIndex] = {
          ...message,
          content: 'This message was unsent',
          status: 'unsent',
        };
        return { messages: newMessages };
      }
      return state;
    }
    return {
      messages: [...state.messages, message],
    };
  }),

  removeMessage: (messageId) => set((state) => {
    const messageToRemove = state.messages.find((m) => m.id === messageId);
    if (!messageToRemove) return state;

    const nextMessages = state.messages.filter((m) => m.id !== messageId);

    const nextConversations = state.conversations.map((conv) => {
      if (conv.lastMessage?.id !== messageId) {
        return conv;
      }
      const fallback = [...nextMessages]
        .filter((m) => m.conversationId === conv.id)
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0] ?? null;
      return {
        ...conv,
        lastMessage: fallback,
        updatedAt: fallback?.timestamp ?? conv.updatedAt,
      };
    });

    return {
      messages: nextMessages,
      conversations: nextConversations,
    };
  }),

  markMessageUnsent: (messageId) => set((state) => {
    const id = String(messageId);
    const updatedMessages = state.messages.map((m) =>
      String(m.id) === id
        ? { ...m, content: 'This message was unsent', status: 'unsent' }
        : m
    );

    const updatedConversations = state.conversations.map((conv) =>
      conv.lastMessage && String(conv.lastMessage.id) === id
        ? {
            ...conv,
            lastMessage: {
              ...conv.lastMessage,
              content: 'This message was unsent',
              status: 'unsent',
            },
          }
        : conv
    );

    return {
      messages: updatedMessages,
      conversations: updatedConversations,
    };
  }),

  upsertConversationFromMessage: (message, currentUserId) => set((state) => {
    const otherUserId = message.senderId === currentUserId ? message.receiverId : message.senderId;

    const otherUserFromUsers = state.users.find((u) => u.id === otherUserId) ?? null;
    const otherUserFromMessage =
      message.senderId === currentUserId ? message.receiver : message.sender;

    const otherUser = otherUserFromUsers ?? (otherUserFromMessage
      ? {
          id: otherUserFromMessage.id,
          username: otherUserFromMessage.username,
          email: '',
          avatarUrl: otherUserFromMessage.avatarUrl,
          status: 'offline',
        }
      : null);

    const conversationIndex = state.conversations.findIndex(
      (c) => c.otherUser?.id === otherUserId || c.id === message.conversationId
    );

    if (conversationIndex === -1) {
      const createdConversation = {
        id: message.conversationId,
        otherUser,
        lastMessage: message,
        updatedAt: message.timestamp,
      };

      return {
        conversations: [createdConversation, ...state.conversations],
        selectedConversation:
          state.selectedConversation ||
          (state.selectedUser?.id === otherUserId ? createdConversation : null),
      };
    }

    const updatedConversation = {
      ...state.conversations[conversationIndex],
      id: message.conversationId,
      otherUser: state.conversations[conversationIndex].otherUser ?? otherUser,
      lastMessage: message,
      updatedAt: message.timestamp,
    };

    const nextConversations = [...state.conversations];
    nextConversations.splice(conversationIndex, 1);

    return {
      conversations: [updatedConversation, ...nextConversations],
      selectedConversation:
        state.selectedConversation &&
        (state.selectedConversation.id === updatedConversation.id ||
          state.selectedConversation.otherUser?.id === updatedConversation.otherUser?.id)
          ? updatedConversation
          : state.selectedConversation,
    };
  }),

  setSelectedUser: (selectedUser) => set({ selectedUser }),

  setSelectedConversation: (selectedConversation) => set({ selectedConversation }),

  updateSelectedConversationId: (conversationId) => set((state) => {
    if (state.selectedConversation) {
      return {
        selectedConversation: {
          ...state.selectedConversation,
          id: conversationId,
        },
      };
    }
    return state;
  }),

  setTypingUser: (userId, isTyping) => set((state) => {
    const existing = state.typingUsers.find(t => t.userId === userId);
    if (existing) {
      return {
        typingUsers: state.typingUsers.map(t =>
          t.userId === userId ? { ...t, isTyping } : t
        ),
      };
    }
    return {
      typingUsers: [...state.typingUsers, { userId, isTyping }],
    };
  }),

  setOnlineUsers: (onlineUsers) => set({ onlineUsers }),

  addOnlineUser: (userId) => set((state) => ({
    onlineUsers: state.onlineUsers.includes(userId)
      ? state.onlineUsers
      : [...state.onlineUsers, userId],
  })),

  removeOnlineUser: (userId) => set((state) => ({
    onlineUsers: state.onlineUsers.filter(id => id !== userId),
  })),

  setConnected: (isConnected) => set({ isConnected }),

  updateUserStatus: (userId, status) => set((state) => ({
    users: state.users.map(u =>
      u.id === userId ? { ...u, status } : u
    ),
  })),

  markMessagesAsSeen: (messageIds) => set((state) => ({
    messages: state.messages.map(m =>
      messageIds.includes(m.id) ? { ...m, status: 'seen' } : m
    ),
  })),

  applyPolledMessagesForPair: (meId, otherUserId, serverList) =>
    set((state) => {
      const inPair = (m: Message) =>
        (m.senderId === meId && m.receiverId === otherUserId) ||
        (m.senderId === otherUserId && m.receiverId === meId);

      const outside = state.messages.filter((m) => !inPair(m));
      const prevPair = state.messages.filter(inPair);

      const keepTemps = prevPair.filter((m) => {
        if (!m.id.startsWith('temp-')) return false;
        return !serverList.some(
          (s) =>
            s.senderId === m.senderId &&
            s.receiverId === m.receiverId &&
            s.content === m.content
        );
      });

      const mergedPair = [...serverList, ...keepTemps].sort(
        (a, b) =>
          new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );

      const prevIds = new Set(prevPair.map((m) => m.id));
      const newServerMsgs = serverList.filter((m) => !prevIds.has(m.id));

      let conversations = state.conversations;
      let selectedConversation = state.selectedConversation;

      const orderedNews = [...newServerMsgs].sort(
        (a, b) =>
          new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );

      for (const msg of orderedNews) {
        const oid = msg.senderId === meId ? msg.receiverId : msg.senderId;
        const otherUserFromUsers = state.users.find((u) => u.id === oid) ?? null;
        const otherUserFromMessage =
          msg.senderId === meId ? msg.receiver : msg.sender;
        const otherUser =
          otherUserFromUsers ??
          (otherUserFromMessage
            ? {
                id: otherUserFromMessage.id,
                username: otherUserFromMessage.username,
                email: '',
                avatarUrl: otherUserFromMessage.avatarUrl,
                status: 'offline',
              }
            : null);

        const conversationIndex = conversations.findIndex(
          (c) => c.otherUser?.id === oid || c.id === msg.conversationId
        );

        if (conversationIndex === -1) {
          const createdConversation = {
            id: msg.conversationId,
            otherUser,
            lastMessage: msg,
            updatedAt: msg.timestamp,
          };
          conversations = [createdConversation, ...conversations];
          if (
            !selectedConversation &&
            state.selectedUser?.id === oid
          ) {
            selectedConversation = createdConversation;
          }
        } else {
          const updatedConversation = {
            ...conversations[conversationIndex],
            id: msg.conversationId,
            otherUser: conversations[conversationIndex].otherUser ?? otherUser,
            lastMessage: msg,
            updatedAt: msg.timestamp,
          };
          const nextConversations = [...conversations];
          nextConversations.splice(conversationIndex, 1);
          conversations = [updatedConversation, ...nextConversations];
          if (
            selectedConversation &&
            (selectedConversation.id === updatedConversation.id ||
              selectedConversation.otherUser?.id ===
                updatedConversation.otherUser?.id)
          ) {
            selectedConversation = updatedConversation;
          }
        }
      }

      return {
        messages: [...outside, ...mergedPair],
        conversations,
        selectedConversation,
      };
    }),
}));
