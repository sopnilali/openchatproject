'use client';

import { useEffect, useState, useCallback } from 'react';
import { ThemeProvider } from 'next-themes';
import { useAuthStore } from '@/stores/auth-store';
import { useChatStore, Conversation, User } from '@/stores/chat-store';
import { AuthForm } from '@/components/chat/auth-form';
import { ChatLayout } from '@/components/chat/chat-layout';
import { useToast } from '@/hooks/use-toast';

interface ChatPageClientProps {
  initialUser: User | null;
  initialToken: string | null;
  initialUsers: User[];
  initialConversations: Conversation[];
}

export function ChatPageClient({
  initialUser,
  initialToken,
  initialUsers,
  initialConversations,
}: ChatPageClientProps) {
  const { login, logout, setLoading, isLoading, isAuthenticated } = useAuthStore();
  const { setUsers, setConversations } = useChatStore();
  const [error, setError] = useState<string | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (initialUser && initialToken) {
      login(initialUser, initialToken);
      setUsers(initialUsers);
      setConversations(initialConversations);
      return;
    }

    const checkAuth = async () => {
      const storedToken = useAuthStore.getState().token;
      if (storedToken) {
        try {
          const res = await fetch('/api/auth/me', {
            credentials: 'include',
            headers: { Authorization: `Bearer ${storedToken}` },
          });
          if (res.ok) {
            const data = await res.json();
            const token = typeof data.token === 'string' ? data.token : storedToken;
            login(data.user, token);
          } else {
            logout();
          }
        } catch {
          logout();
        }
      } else {
        setLoading(false);
      }
    };

    checkAuth();
  }, [initialUser, initialToken, initialUsers, initialConversations, login, logout, setLoading, setUsers, setConversations]);

  const handleLogin = useCallback(async (email: string, password: string) => {
    setIsAuthLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Login failed');
        return;
      }

      login(data.user, data.token);
      toast({
        title: 'Welcome back!',
        description: `Logged in as ${data.user.username}`,
      });
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setIsAuthLoading(false);
    }
  }, [login, toast]);

  const handleRegister = useCallback(async (username: string, email: string, password: string) => {
    setIsAuthLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Registration failed');
        return;
      }

      await handleLogin(email, password);
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setIsAuthLoading(false);
    }
  }, [handleLogin]);

  const handleLogout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    logout();
    toast({
      title: 'Logged out',
      description: 'You have been logged out successfully.',
    });
  }, [logout, toast]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <AuthForm
          onLogin={handleLogin}
          onRegister={handleRegister}
          isLoading={isAuthLoading}
          error={error}
        />
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <ChatLayout onLogout={handleLogout} />
    </ThemeProvider>
  );
}
