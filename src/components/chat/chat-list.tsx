'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useChatStore, User, Conversation } from '@/stores/chat-store';
import { useAuthStore } from '@/stores/auth-store';
import { Search, MessageCircle } from 'lucide-react';
import { useState, useMemo, useEffect, useCallback, type KeyboardEvent } from 'react';

interface ChatListProps {
  onSelectUser: (user: User) => void;
  selectedUserId: string | null;
}

export function ChatList({ onSelectUser, selectedUserId }: ChatListProps) {
  const { users, conversations, onlineUsers } = useChatStore();
  const { user: currentUser, token } = useAuthStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'users' | 'conversations'>('conversations');
  const [friendStatusMap, setFriendStatusMap] = useState<Record<string, 'none' | 'friends' | 'outgoing' | 'incoming'>>({});
  const [incomingRequestMap, setIncomingRequestMap] = useState<Record<string, string>>({});
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const filteredUsers = useMemo(() => {
    return users.filter((user) =>
      user.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
      user.email.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [users, searchQuery]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return conversations.filter((conv) => {
      if (!conv.otherUser) return false;
      if (!q) return true;
      const u = conv.otherUser;
      return (
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [conversations, searchQuery]);

  const isUserOnline = (userId: string) => {
    // Check both the onlineUsers array (real-time) and user status (from DB)
    return onlineUsers.includes(userId) || users.find(u => u.id === userId)?.status === 'online';
  };

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  const formatTime = (date: Date | string) => {
    const d = new Date(date);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else if (diffDays === 1) {
      return 'Yesterday';
    } else if (diffDays < 7) {
      return d.toLocaleDateString([], { weekday: 'short' });
    } else {
      return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
  };

  const loadFriendStatuses = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/friends', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();

      const nextStatusMap: Record<string, 'none' | 'friends' | 'outgoing' | 'incoming'> = {};
      const nextIncomingMap: Record<string, string> = {};

      users.forEach((u) => {
        nextStatusMap[u.id] = 'none';
      });

      (data.friends ?? []).forEach((u: { id: string }) => {
        nextStatusMap[u.id] = 'friends';
      });
      (data.outgoingRequests ?? []).forEach((r: { toUser: { id: string } }) => {
        nextStatusMap[r.toUser.id] = 'outgoing';
      });
      (data.incomingRequests ?? []).forEach((r: { id: string; fromUser: { id: string } }) => {
        nextStatusMap[r.fromUser.id] = 'incoming';
        nextIncomingMap[r.fromUser.id] = r.id;
      });

      setFriendStatusMap(nextStatusMap);
      setIncomingRequestMap(nextIncomingMap);
    } catch (error) {
      console.error('Load friend statuses error:', error);
    }
  }, [token, users]);

  useEffect(() => {
    loadFriendStatuses();
  }, [loadFriendStatuses]);

  const handleSendFriendRequest = useCallback(async (targetUserId: string) => {
    if (!token) return;
    setBusyUserId(targetUserId);
    try {
      const res = await fetch('/api/friends/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ targetUserId }),
      });
      if (res.ok) {
        setFriendStatusMap((prev) => ({ ...prev, [targetUserId]: 'outgoing' }));
      }
    } finally {
      setBusyUserId(null);
    }
  }, [token]);

  const handleAcceptRequest = useCallback(async (fromUserId: string) => {
    if (!token) return;
    const requestId = incomingRequestMap[fromUserId];
    if (!requestId) return;

    setBusyUserId(fromUserId);
    try {
      const res = await fetch('/api/friends/respond', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ requestId, action: 'accept' }),
      });
      if (res.ok) {
        setFriendStatusMap((prev) => ({ ...prev, [fromUserId]: 'friends' }));
      }
    } finally {
      setBusyUserId(null);
    }
  }, [incomingRequestMap, token]);

  const handleUnfriend = useCallback(async (targetUserId: string) => {
    if (!token) return;
    setBusyUserId(targetUserId);
    try {
      const res = await fetch('/api/friends/remove', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ targetUserId }),
      });
      if (res.ok) {
        setFriendStatusMap((prev) => ({ ...prev, [targetUserId]: 'none' }));
      }
    } finally {
      setBusyUserId(null);
    }
  }, [token]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-muted/30">
      <div className="sticky top-0 z-10 shrink-0 border-b bg-muted/95 backdrop-blur-sm supports-[backdrop-filter]:bg-muted/80">
        {/* Header */}
        <div className="p-4">
          <h2 className="text-lg font-semibold mb-3">Messages</h2>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={
                viewMode === 'conversations'
                  ? 'Search by name or email…'
                  : 'Find people by name or email…'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              aria-label={viewMode === 'conversations' ? 'Search chats' : 'Find users'}
            />
          </div>
        </div>

        {/* View Mode Toggle */}
        <div className="flex border-t">
        <button
          onClick={() => setViewMode('conversations')}
          className={`flex-1 py-2 text-sm font-medium transition-colors ${
            viewMode === 'conversations'
              ? 'border-b-2 border-primary text-primary'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Chats
        </button>
        <button
          onClick={() => setViewMode('users')}
          className={`flex-1 py-2 text-sm font-medium transition-colors ${
            viewMode === 'users'
              ? 'border-b-2 border-primary text-primary'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Friends
        </button>
        </div>
      </div>

      {/* List */}
      <ScrollArea className="min-h-0 flex-1">
        {viewMode === 'conversations' ? (
          <div className="divide-y">
            {filteredConversations.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                <MessageCircle className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">
                  {conversations.length === 0
                    ? 'No conversations yet'
                    : searchQuery.trim()
                      ? 'No chats match your search'
                      : 'No conversations yet'}
                </p>
                <p className="text-xs mt-1">
                  {conversations.length === 0
                    ? 'Add a friend under Friends, then open a chat.'
                    : 'Try a different name or email.'}
                </p>
              </div>
            ) : (
              filteredConversations.map((conversation) => (
                <ConversationItem
                  key={conversation.id}
                  conversation={conversation}
                  isSelected={conversation.otherUser?.id === selectedUserId}
                  isOnline={conversation.otherUser ? isUserOnline(conversation.otherUser.id) : false}
                  onSelect={() => conversation.otherUser && onSelectUser(conversation.otherUser)}
                  getInitials={getInitials}
                  formatTime={formatTime}
                />
              ))
            )}
          </div>
        ) : (
          <div className="divide-y">
            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                <MessageCircle className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">
                  {users.length === 0
                    ? 'No other users yet'
                    : 'No users match your search'}
                </p>
                <p className="text-xs mt-1">
                  {users.length === 0
                    ? 'Register another account or wait for people to join.'
                    : 'Try another name or email.'}
                </p>
              </div>
            ) : (
              filteredUsers.map((user) => (
                <UserItem
                  key={user.id}
                  user={user}
                  isSelected={user.id === selectedUserId}
                  isOnline={isUserOnline(user.id)}
                  onSelect={() => {
                    if ((friendStatusMap[user.id] ?? 'none') === 'friends') {
                      onSelectUser(user);
                    }
                  }}
                  getInitials={getInitials}
                  friendStatus={friendStatusMap[user.id] ?? 'none'}
                  isBusy={busyUserId === user.id}
                  onAddFriend={() => handleSendFriendRequest(user.id)}
                  onAcceptFriend={() => handleAcceptRequest(user.id)}
                  onUnfriend={() => handleUnfriend(user.id)}
                />
              ))
            )}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  isSelected: boolean;
  isOnline: boolean;
  onSelect: () => void;
  getInitials: (name: string) => string;
  formatTime: (date: Date | string) => string;
}

function ConversationItem({
  conversation,
  isSelected,
  isOnline,
  onSelect,
  getInitials,
  formatTime,
}: ConversationItemProps) {
  const { otherUser, lastMessage } = conversation;

  if (!otherUser) return null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`flex w-full cursor-pointer items-center gap-3 p-4 text-left transition-colors hover:bg-muted/50 ${
        isSelected ? 'bg-muted' : ''
      }`}
    >
      <div className="relative">
        <Avatar className="h-12 w-12">
          <AvatarImage src={otherUser.avatarUrl || ''} alt={otherUser.username} />
          <AvatarFallback>{getInitials(otherUser.username)}</AvatarFallback>
        </Avatar>
        <span className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-background ${
          isOnline ? 'bg-green-500' : 'bg-gray-400'
        }`} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium truncate">{otherUser.username}</p>
          <span className={`text-xs ${isOnline ? 'text-green-600' : 'text-muted-foreground'}`}>
            {isOnline ? 'Online' : 'Offline'}
          </span>
          {lastMessage && (
            <span className="text-xs text-muted-foreground">
              {formatTime(lastMessage.timestamp)}
            </span>
          )}
        </div>
        {lastMessage && (
          <p className="text-sm text-muted-foreground truncate">
            {lastMessage.content}
          </p>
        )}
      </div>
    </div>
  );
}

interface UserItemProps {
  user: User;
  isSelected: boolean;
  isOnline: boolean;
  onSelect: () => void;
  getInitials: (name: string) => string;
  friendStatus: 'none' | 'friends' | 'outgoing' | 'incoming';
  isBusy: boolean;
  onAddFriend: () => void;
  onAcceptFriend: () => void;
  onUnfriend: () => void;
}

function UserItem({
  user,
  isSelected,
  isOnline,
  onSelect,
  getInitials,
  friendStatus,
  isBusy,
  onAddFriend,
  onAcceptFriend,
  onUnfriend,
}: UserItemProps) {
  const renderFriendAction = () => {
    if (friendStatus === 'friends') {
      return (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            onUnfriend();
          }}
        >
          Unfriend
        </Button>
      );
    }
    if (friendStatus === 'outgoing') {
      return <span className="text-xs text-muted-foreground">Pending</span>;
    }
    if (friendStatus === 'incoming') {
      return (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            onAcceptFriend();
          }}
        >
          Accept
        </Button>
      );
    }
    return (
      <Button
        type="button"
        size="sm"
        className="h-7"
        disabled={isBusy}
        onClick={(e) => {
          e.stopPropagation();
          onAddFriend();
        }}
      >
        Add
      </Button>
    );
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      className={`flex w-full cursor-pointer items-center gap-3 p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        isSelected ? 'bg-muted' : ''
      }`}
    >
      <div className="relative">
        <Avatar className="h-12 w-12">
          <AvatarImage src={user.avatarUrl || ''} alt={user.username} />
          <AvatarFallback>{getInitials(user.username)}</AvatarFallback>
        </Avatar>
        <span className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-background ${
          isOnline ? 'bg-green-500' : 'bg-gray-400'
        }`} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium truncate">{user.username}</p>
          <span className={`text-xs font-medium ${isOnline ? 'text-green-600' : 'text-muted-foreground'}`}>
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground truncate">{user.email}</p>
          {renderFriendAction()}
        </div>
      </div>
    </div>
  );
}
