'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuthStore } from '@/stores/auth-store';
import { useChatStore, User } from '@/stores/chat-store';
import { ChatList } from './chat-list';
import { ChatWindow } from './chat-window';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sun, Moon, LogOut, Settings, User as UserIcon, Menu, X } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useSocket } from '@/hooks/use-socket';

interface ChatLayoutProps {
  onLogout: () => void;
}

export function ChatLayout({ onLogout }: ChatLayoutProps) {
  const { user, token } = useAuthStore();
  const {
    users,
    conversations,
    setUsers,
    setConversations,
    selectedUser,
    setSelectedUser,
    setSelectedConversation,
    isConnected,
    applyPolledMessagesForPair,
  } = useChatStore();
  useSocket();
  const { theme, setTheme } = useTheme();
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Check if mobile
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
      if (window.innerWidth < 768) {
        setIsSidebarOpen(false);
      } else {
        setIsSidebarOpen(true);
      }
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Fetch initial data
  useEffect(() => {
    const fetchData = async () => {
      if (!token) return;

      try {
        // Fetch users
        const usersRes = await fetch('/api/users', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const usersData = await usersRes.json();
        if (usersData.users) {
          setUsers(usersData.users);
        }

        // Fetch conversations
        const convRes = await fetch('/api/conversations', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const convData = await convRes.json();
        if (convData.conversations) {
          setConversations(convData.conversations);
        }
      } catch (error) {
        console.error('Error fetching data:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [token, setUsers, setConversations]);

  // Fetch messages when user is selected (merge so other chats stay in memory)
  useEffect(() => {
    const fetchMessages = async () => {
      if (!token || !selectedUser || !user) return;

      try {
        const res = await fetch(`/api/messages?userId=${selectedUser.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 403) {
          return;
        }
        const data = await res.json();
        if (data.messages) {
          applyPolledMessagesForPair(user.id, selectedUser.id, data.messages);
        }
      } catch (error) {
        console.error('Error fetching messages:', error);
      }
    };

    fetchMessages();
  }, [token, selectedUser, user, applyPolledMessagesForPair]);

  // Vercel / no Socket.IO: poll open chat + sidebar so messages feel real-time
  useEffect(() => {
    if (isConnected || !token || !user || !selectedUser) return;

    const pollMessages = async () => {
      try {
        const res = await fetch(`/api/messages?userId=${selectedUser.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.messages) {
          applyPolledMessagesForPair(user.id, selectedUser.id, data.messages);
        }
      } catch {
        /* ignore */
      }
    };

    const t = setInterval(pollMessages, 3500);
    void pollMessages();
    return () => clearInterval(t);
  }, [isConnected, token, user, selectedUser, applyPolledMessagesForPair]);

  useEffect(() => {
    if (isConnected || !token) return;

    const pollConversations = async () => {
      try {
        const convRes = await fetch('/api/conversations', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const convData = await convRes.json();
        if (convData.conversations) {
          setConversations(convData.conversations);
        }
      } catch {
        /* ignore */
      }
    };

    const t = setInterval(pollConversations, 8000);
    return () => clearInterval(t);
  }, [isConnected, token, setConversations]);

  const handleSelectUser = useCallback((user: User) => {
    setSelectedUser(user);
    const existingConversation = conversations.find((conv) => conv.otherUser?.id === user.id) ?? null;
    setSelectedConversation(existingConversation);
    if (isMobile) {
      setIsSidebarOpen(false);
    }
  }, [setSelectedUser, setSelectedConversation, conversations, isMobile]);

  const handleBack = useCallback(() => {
    setIsSidebarOpen(true);
    setSelectedUser(null);
    setSelectedConversation(null);
  }, [setSelectedUser, setSelectedConversation]);

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className="flex min-h-0 h-screen bg-background">
      {/* Sidebar */}
      <div
        className={`${
          isMobile
            ? `fixed inset-y-0 left-0 z-50 transform transition-transform duration-200 ease-in-out ${
                isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
              }`
            : 'md:sticky md:top-0 md:z-30 md:h-screen md:shrink-0 md:self-start'
        } w-80 flex-shrink-0 border-r bg-background`}
      >
        <div className="flex h-full min-h-0 flex-col">
          {/* Sidebar Header */}
          <div className="shrink-0 border-b p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10">
                <AvatarImage src={user?.avatarUrl || ''} alt={user?.username || ''} />
                <AvatarFallback>{user ? getInitials(user.username) : ''}</AvatarFallback>
              </Avatar>
              <div>
                <p className="font-medium">{user?.username}</p>
                <div className="flex items-center gap-1">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isConnected ? 'bg-green-500' : 'bg-gray-400'
                    }`}
                  />
                  <span className="text-xs text-muted-foreground">
                    {isConnected ? 'Live (socket)' : 'Syncing (HTTP)'}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {isMobile && (
                <Button variant="ghost" size="icon" onClick={() => setIsSidebarOpen(false)}>
                  <X className="h-5 w-5" />
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon">
                    <Settings className="h-5 w-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel>My Account</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem>
                    <UserIcon className="mr-2 h-4 w-4" />
                    Profile
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                    {theme === 'dark' ? (
                      <>
                        <Sun className="mr-2 h-4 w-4" />
                        Light Mode
                      </>
                    ) : (
                      <>
                        <Moon className="mr-2 h-4 w-4" />
                        Dark Mode
                      </>
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onLogout} className="text-destructive">
                    <LogOut className="mr-2 h-4 w-4" />
                    Logout
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Chat List */}
          <div className="flex min-h-0 flex-1 flex-col">
            <ChatList
              onSelectUser={handleSelectUser}
              selectedUserId={selectedUser?.id || null}
            />
          </div>
        </div>
      </div>

      {/* Mobile Overlay */}
      {isMobile && isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Main Chat Area */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile Header */}
        {isMobile && !isSidebarOpen && (
          <div className="p-4 border-b flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => setIsSidebarOpen(true)}>
              <Menu className="h-5 w-5" />
            </Button>
            {selectedUser && (
              <div className="flex items-center gap-2">
                <Avatar className="h-8 w-8">
                  <AvatarImage src={selectedUser.avatarUrl || ''} />
                  <AvatarFallback>{getInitials(selectedUser.username)}</AvatarFallback>
                </Avatar>
                <span className="font-medium">{selectedUser.username}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ChatWindow selectedUser={selectedUser} onBack={isMobile ? handleBack : undefined} />
        </div>
      </div>
    </div>
  );
}
