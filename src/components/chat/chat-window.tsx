'use client';

import { useEffect, useRef, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useChatStore, User, Message } from '@/stores/chat-store';
import { useAuthStore } from '@/stores/auth-store';
import { useSocket } from '@/hooks/use-socket';
import { toast } from '@/hooks/use-toast';
import { MoreVertical, Send, Smile } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChatEmojiPicker } from './chat-emoji-picker';

interface ChatWindowProps {
  selectedUser: User | null;
  onBack?: () => void;
}

export function ChatWindow({ selectedUser, onBack }: ChatWindowProps) {
  const {
    messages,
    selectedConversation,
    typingUsers,
    onlineUsers,
    addMessage,
    removeMessage,
    markMessageUnsent,
    upsertConversationFromMessage,
    setMessages,
    updateSelectedConversationId,
  } = useChatStore();
  const { user: currentUser, token } = useAuthStore();
  const { sendMessage, sendTypingIndicator, markAsSeen, deleteMessageForEveryone } = useSocket();
  const [inputMessage, setInputMessage] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Filter messages for current conversation
  const conversationMessages = selectedUser
    ? messages.filter(
        (m) =>
          (m.senderId === currentUser?.id && m.receiverId === selectedUser.id) ||
          (m.senderId === selectedUser.id && m.receiverId === currentUser?.id)
      )
    : [];

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [conversationMessages.length]);

  // Mark messages as seen when viewing
  useEffect(() => {
    if (selectedUser && conversationMessages.length > 0) {
      const unseenMessages = conversationMessages
        .filter((m) => m.senderId === selectedUser.id && m.status !== 'seen')
        .map((m) => m.id);

      if (unseenMessages.length > 0) {
        markAsSeen(unseenMessages, selectedUser.id);
      }
    }
  }, [conversationMessages, selectedUser, markAsSeen]);

  const isUserOnline = selectedUser ? onlineUsers.includes(selectedUser.id) : false;
  const isTyping = selectedUser ? typingUsers.find((t) => t.userId === selectedUser.id)?.isTyping : false;

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  const formatTime = (timestamp: Date | string) => {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatDate = (timestamp: Date | string) => {
    const date = new Date(timestamp);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return 'Today';
    } else if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    } else {
      return date.toLocaleDateString([], {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      });
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputMessage(e.target.value);

    // Send typing indicator
    if (selectedUser) {
      sendTypingIndicator(selectedUser.id, true);

      // Clear previous timeout
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }

      // Stop typing after 2 seconds of inactivity
      typingTimeoutRef.current = setTimeout(() => {
        sendTypingIndicator(selectedUser.id, false);
      }, 2000);
    }
  };

  const insertEmoji = (emoji: string) => {
    setInputMessage((prev) => prev + emoji);
    setEmojiOpen(false);

    if (selectedUser) {
      sendTypingIndicator(selectedUser.id, true);
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => {
        sendTypingIndicator(selectedUser.id, false);
      }, 2000);
    }
  };

  const handleSendMessage = async () => {
    if (!inputMessage.trim() || !selectedUser || !currentUser || isSending) return;

    setIsSending(true);
    const content = inputMessage.trim();
    setInputMessage('');

    // Stop typing indicator
    sendTypingIndicator(selectedUser.id, false);

    // Find or create conversation ID
    let conversationId = selectedConversation?.id || '';

    if (!conversationId) {
      // Generate a temporary conversation ID (will be updated by server response)
      conversationId = `temp-${Date.now()}`;
    }

    // Optimistically add message to UI
    const tempMessage: Message = {
      id: `temp-${Date.now()}`,
      senderId: currentUser.id,
      receiverId: selectedUser.id,
      content,
      conversationId,
      timestamp: new Date(),
      status: 'sent',
      sender: {
        id: currentUser.id,
        username: currentUser.username,
        avatarUrl: currentUser.avatarUrl,
      },
      receiver: {
        id: selectedUser.id,
        username: selectedUser.username,
        avatarUrl: selectedUser.avatarUrl,
      },
    };

    addMessage(tempMessage);
    upsertConversationFromMessage(tempMessage, currentUser.id);

    let socketResult = await sendMessage({
      senderId: currentUser.id,
      receiverId: selectedUser.id,
      content,
      conversationId,
    });

    if (
      !socketResult.ok &&
      (socketResult.error === 'Could not connect' || socketResult.error === 'No socket') &&
      token
    ) {
      try {
        const res = await fetch('/api/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            receiverId: selectedUser.id,
            content,
            conversationId:
              selectedConversation?.id && !selectedConversation.id.startsWith('temp-')
                ? selectedConversation.id
                : undefined,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.message) {
            addMessage(data.message);
            upsertConversationFromMessage(data.message, currentUser.id);
            if (
              data.message.conversationId &&
              !String(data.message.conversationId).startsWith('temp-')
            ) {
              updateSelectedConversationId(data.message.conversationId);
            }
            setIsSending(false);
            return;
          }
        } else if (res.status === 403) {
          socketResult = { ok: false, error: 'Only friends can chat' };
        }
      } catch {
        socketResult = { ok: false, error: 'network' };
      }
    }

    if (!socketResult.ok) {
      removeMessage(tempMessage.id);
      setInputMessage(content);
      const desc =
        socketResult.error === 'Only friends can chat'
          ? 'You can only message accepted friends.'
          : socketResult.error === 'timeout'
            ? 'Server took too long. Check your connection and try again.'
            : 'Check your connection and try again.';
      toast({
        variant: 'destructive',
        title: 'Message not sent',
        description: desc,
      });
    }

    setIsSending(false);
  };

  const handleDeleteMessage = async (messageId: string, mode: 'me' | 'everyone') => {
    if (!token) return;
    if (mode === 'everyone') {
      markMessageUnsent(messageId);
      try {
        await deleteMessageForEveryone(messageId);
        await fetch(
          `/api/messages?messageId=${encodeURIComponent(messageId)}&mode=everyone`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
      } catch (error) {
        console.error('Unsend message error:', error);
      }
      return;
    }
    try {
      const res = await fetch(
        `/api/messages?messageId=${encodeURIComponent(messageId)}&mode=${mode}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) return;
      removeMessage(messageId);
    } catch (error) {
      console.error('Delete message error:', error);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Group messages by date
  const groupedMessages = conversationMessages.reduce((groups: { date: string; messages: Message[] }[], message) => {
    const date = formatDate(message.timestamp);
    const existingGroup = groups.find((g) => g.date === date);

    if (existingGroup) {
      existingGroup.messages.push(message);
    } else {
      groups.push({ date, messages: [message] });
    }

    return groups;
  }, []);

  if (!selectedUser) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-background">
        <div className="text-center text-muted-foreground">
          <div className="p-4 rounded-full bg-muted inline-block mb-4">
            <svg
              className="h-12 w-12"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
              />
            </svg>
          </div>
          <h3 className="text-lg font-medium mb-2">Select a conversation</h3>
          <p className="text-sm">Choose from your existing conversations or start a new one</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Header */}
      <div className="px-4 py-3 border-b flex items-center justify-between bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex items-center gap-3">
          {onBack && (
            <Button variant="ghost" size="sm" onClick={onBack} className="md:hidden">
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
          )}
          <div className="relative">
            <Avatar className="h-10 w-10">
              <AvatarImage src={selectedUser.avatarUrl || ''} alt={selectedUser.username} />
              <AvatarFallback>{getInitials(selectedUser.username)}</AvatarFallback>
            </Avatar>
            <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-background ${
              isUserOnline ? 'bg-green-500' : 'bg-gray-400'
            }`} />
          </div>
          <div>
            <h3 className="font-medium">{selectedUser.username}</h3>
            <p className={`text-xs ${isTyping ? 'text-primary' : isUserOnline ? 'text-green-600' : 'text-muted-foreground'}`}>
              {isTyping ? (
                <span className="font-medium">typing...</span>
              ) : isUserOnline ? (
                'Online'
              ) : (
                'Offline'
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon">
            <MoreVertical className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {/* Messages — native overflow so flex height + scrollRef work (Radix viewport is not the Root) */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4 md:p-6"
      >
        <div className="space-y-6">
          {groupedMessages.map((group) => (
            <div key={group.date}>
              {/* Date Separator */}
              <div className="flex items-center justify-center my-4">
                <span className="px-3 py-1 bg-muted rounded-full text-xs text-muted-foreground">
                  {group.date}
                </span>
              </div>

              {/* Messages */}
              {group.messages.map((message, index) => {
                const isOwn = message.senderId === currentUser?.id;
                const showAvatar = index === 0 || group.messages[index - 1]?.senderId !== message.senderId;
                const isUnsent = message.status === 'unsent';

                return (
                  <div
                    key={message.id}
                    className={cn('flex items-end gap-2 mb-1 group', isOwn ? 'justify-end' : 'justify-start')}
                  >
                    {!isOwn && showAvatar && (
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={message.sender?.avatarUrl || ''} />
                        <AvatarFallback>{message.sender ? getInitials(message.sender.username) : ''}</AvatarFallback>
                      </Avatar>
                    )}
                    {!isOwn && !showAvatar && <div className="w-8" />}

                    <div className="flex flex-col gap-1 max-w-[80%]">
                    <div
                      className={cn(
                        'rounded-2xl px-4 py-2.5 shadow-sm border transition-colors',
                        isOwn
                          ? 'bg-primary text-primary-foreground rounded-br-md border-primary/40'
                          : 'bg-card text-card-foreground rounded-bl-md border-border/70'
                      )}
                    >
                      <p className={cn('text-sm whitespace-pre-wrap break-words', isUnsent && 'italic opacity-80')}>
                        {message.content}
                      </p>
                      <div className={cn('flex items-center justify-end gap-1 mt-1.5', isOwn ? '' : 'justify-start')}>
                        <span className="text-[11px] opacity-70">{formatTime(message.timestamp)}</span>
                        {isOwn && (
                          <span className="text-xs">
                            {message.status === 'seen' ? (
                              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                                <path d="M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41L6 19l1.41-1.41L1.83 12 .41 13.41z" />
                              </svg>
                            ) : message.status === 'delivered' ? (
                              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                                <path d="M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41L6 19l1.41-1.41L1.83 12 .41 13.41z" />
                              </svg>
                            ) : (
                              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                                <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                              </svg>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                    {isOwn && !isUnsent && (
                      <div className={cn('flex gap-2 text-[11px] px-1 opacity-0 group-hover:opacity-100 transition-opacity', 'justify-end')}>
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-foreground hover:underline"
                          onClick={() => handleDeleteMessage(message.id, 'me')}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-foreground hover:underline"
                          onClick={() => handleDeleteMessage(message.id, 'everyone')}
                        >
                          Unsend
                        </button>
                      </div>
                    )}
                    </div>

                    {isOwn && showAvatar && (
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={message.sender?.avatarUrl || ''} />
                        <AvatarFallback>{message.sender ? getInitials(message.sender.username) : ''}</AvatarFallback>
                      </Avatar>
                    )}
                    {isOwn && !showAvatar && <div className="w-8" />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Typing Indicator */}
        {isTyping && (
          <div className="flex items-center gap-2 mt-2">
            <Avatar className="h-8 w-8">
              <AvatarImage src={selectedUser.avatarUrl || ''} />
              <AvatarFallback>{getInitials(selectedUser.username)}</AvatarFallback>
            </Avatar>
            <div className="bg-muted rounded-2xl px-4 py-2">
              <div className="flex gap-1">
                <span className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      <div className="p-4 border-t bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex items-center gap-2 rounded-2xl border bg-card p-2 shadow-sm">
          <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0"
                aria-label="Insert emoji"
              >
                <Smile className="h-5 w-5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto max-w-[min(100vw-1rem,340px)] border-0 bg-transparent p-0 shadow-none"
              align="start"
              side="top"
              sideOffset={8}
            >
              <div className="overflow-hidden rounded-xl border bg-popover shadow-md">
                <ChatEmojiPicker onEmojiSelect={insertEmoji} />
              </div>
            </PopoverContent>
          </Popover>
          <Input
            value={inputMessage}
            onChange={handleInputChange}
            onKeyPress={handleKeyPress}
            placeholder="Type a message..."
            className="flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0"
            disabled={isSending}
          />
          <Button
            onClick={handleSendMessage}
            disabled={!inputMessage.trim() || isSending}
            size="icon"
            className="shrink-0"
          >
            <Send className="h-5 w-5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
