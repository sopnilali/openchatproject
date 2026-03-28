import { cookies } from 'next/headers';
import { db } from '@/lib/db';
import { AUTH_COOKIE_NAME, getUserFromToken } from '@/lib/auth';
import { ChatPageClient } from '@/components/chat/chat-page-client';

export default async function Home() {
  const token = (await cookies()).get(AUTH_COOKIE_NAME)?.value ?? null;

  if (!token) {
    return (
      <ChatPageClient
        initialUser={null}
        initialToken={null}
        initialUsers={[]}
        initialConversations={[]}
      />
    );
  }

  const currentUser = await getUserFromToken(token);
  if (!currentUser) {
    return (
      <ChatPageClient
        initialUser={null}
        initialToken={null}
        initialUsers={[]}
        initialConversations={[]}
      />
    );
  }

  const users = await db.user.findMany({
    where: {
      NOT: {
        id: currentUser.id,
      },
    },
    select: {
      id: true,
      username: true,
      email: true,
      avatarUrl: true,
      status: true,
    },
    orderBy: {
      status: 'asc',
    },
  });

  const allConversations = await db.conversation.findMany({
    include: {
      messages: {
        orderBy: { timestamp: 'desc' },
        take: 1,
        include: {
          sender: {
            select: {
              id: true,
              username: true,
              avatarUrl: true,
            },
          },
        },
      },
    },
    orderBy: {
      updatedAt: 'desc',
    },
  });

  const conversations = await Promise.all(
    allConversations
      .filter((conv) => {
        const participants: string[] = JSON.parse(conv.participants);
        return participants.includes(currentUser.id);
      })
      .map(async (conv) => {
        const participants: string[] = JSON.parse(conv.participants);
        const otherUserId = participants.find((id) => id !== currentUser.id);
        if (!otherUserId) {
          return null;
        }

        const otherUser = await db.user.findUnique({
          where: { id: otherUserId },
          select: {
            id: true,
            username: true,
            email: true,
            avatarUrl: true,
            status: true,
          },
        });

        return {
          id: conv.id,
          otherUser,
          lastMessage: conv.messages[0] || null,
          updatedAt: conv.updatedAt,
        };
      })
  );

  const validConversations = conversations.filter(
    (conversation): conversation is NonNullable<(typeof conversations)[number]> => Boolean(conversation)
  );

  return (
    <ChatPageClient
      initialUser={currentUser}
      initialToken={token}
      initialUsers={users}
      initialConversations={validConversations}
    />
  );
}
