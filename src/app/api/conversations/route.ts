import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  getUserFromAuthRequest,
  hasAnyAuthCredential,
  SESSION_EXPIRED_ERROR,
} from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const currentUser = await getUserFromAuthRequest(request);
    if (!currentUser) {
      return NextResponse.json(
        {
          error: hasAnyAuthCredential(request)
            ? SESSION_EXPIRED_ERROR
            : 'No token provided',
        },
        { status: 401 }
      );
    }

    // Get all conversations where current user is a participant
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

    // Filter conversations where current user is a participant
    const conversations = allConversations.filter((conv) => {
      const participants: string[] = JSON.parse(conv.participants);
      return participants.includes(currentUser.id);
    });

    // Get other user details for each conversation
    const conversationsWithUsers = await Promise.all(
      conversations.map(async (conv) => {
        const participants: string[] = JSON.parse(conv.participants);
        const otherUserId = participants.find((id) => id !== currentUser.id);

        if (!otherUserId) return null;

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

    // Filter out null values
    const validConversations = conversationsWithUsers.filter(Boolean);

    return NextResponse.json({ conversations: validConversations });
  } catch (error) {
    console.error('Get conversations error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
