import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import {
  getUserFromAuthRequest,
  hasAnyAuthCredential,
  SESSION_EXPIRED_ERROR,
} from '@/lib/auth';

/** Push `message-unsent` via chat-service HTTP so both users update even if only REST unsend ran. */
async function notifyChatServiceUnsent(
  messageId: string,
  senderId: string,
  receiverId: string
) {
  const url = process.env.CHAT_BROADCAST_URL ?? 'http://127.0.0.1:3004/broadcast-unsent';
  const secret = process.env.CHAT_INTERNAL_SECRET ?? 'openchat-dev-internal';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Chat-Internal': secret,
      },
      body: JSON.stringify({ messageId, senderId, receiverId }),
    });
    if (!res.ok) {
      console.warn('notifyChatServiceUnsent failed:', res.status);
    }
  } catch (e) {
    console.warn('notifyChatServiceUnsent error:', e);
  }
}

async function areUsersFriends(userA: string, userB: string): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT id
    FROM "Friendship"
    WHERE status = 'accepted'
      AND (
        ("requesterId" = ${userA} AND "addresseeId" = ${userB})
        OR
        ("requesterId" = ${userB} AND "addresseeId" = ${userA})
      )
    LIMIT 1
  `);
  return rows.length > 0;
}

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

    const { searchParams } = new URL(request.url);
    const otherUserId = searchParams.get('userId');
    const limit = parseInt(searchParams.get('limit') || '50');
    const before = searchParams.get('before');

    if (!otherUserId) {
      return NextResponse.json(
        { error: 'userId parameter is required' },
        { status: 400 }
      );
    }
    const isFriend = await areUsersFriends(currentUser.id, otherUserId);
    if (!isFriend) {
      return NextResponse.json(
        { error: 'Only friends can chat' },
        { status: 403 }
      );
    }

    const hiddenRows = await db.$queryRaw<Array<{ messageId: string }>>(Prisma.sql`
      SELECT "messageId"
      FROM "MessageHidden"
      WHERE "userId" = ${currentUser.id}
    `);
    const hiddenMessageIds = hiddenRows.map((r) => r.messageId);

    // Build the where clause for pagination
    const whereClause: {
      id?: { notIn: string[] };
      OR: Array<{ senderId: string; receiverId: string }>;
      timestamp?: { lt: Date };
    } = {
      OR: [
        { senderId: currentUser.id, receiverId: otherUserId },
        { senderId: otherUserId, receiverId: currentUser.id },
      ],
    };
    if (hiddenMessageIds.length > 0) {
      whereClause.id = { notIn: hiddenMessageIds };
    }

    if (before) {
      whereClause.timestamp = { lt: new Date(before) };
    }

    // Get messages between current user and other user
    const messages = await db.message.findMany({
      where: whereClause,
      include: {
        sender: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
        receiver: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: limit,
    });

    // Reverse to get chronological order
    const orderedMessages = messages.reverse();

    return NextResponse.json({ messages: orderedMessages });
  } catch (error) {
    console.error('Get messages error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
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

    const body = await request.json();
    const { receiverId, content, conversationId } = body;

    if (!receiverId || !content) {
      return NextResponse.json(
        { error: 'receiverId and content are required' },
        { status: 400 }
      );
    }
    const isFriend = await areUsersFriends(currentUser.id, receiverId);
    if (!isFriend) {
      return NextResponse.json(
        { error: 'Only friends can chat' },
        { status: 403 }
      );
    }

    // Verify receiver exists
    const receiver = await db.user.findUnique({
      where: { id: receiverId },
    });

    if (!receiver) {
      return NextResponse.json(
        { error: 'Receiver not found' },
        { status: 404 }
      );
    }

    // Create or find conversation
    let conversation;
    if (conversationId) {
      conversation = await db.conversation.findUnique({
        where: { id: conversationId },
      });
    }

    if (!conversation) {
      // Find existing conversation between users
      const existingConversations = await db.conversation.findMany();
      conversation = existingConversations.find((c) => {
        const participants = JSON.parse(c.participants);
        return participants.includes(currentUser.id) && participants.includes(receiverId);
      });

      if (!conversation) {
        // Create new conversation
        conversation = await db.conversation.create({
          data: {
            participants: JSON.stringify([currentUser.id, receiverId]),
          },
        });
      }
    }

    // Create message
    const message = await db.message.create({
      data: {
        senderId: currentUser.id,
        receiverId,
        content,
        conversationId: conversation.id,
        status: 'sent',
      },
      include: {
        sender: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
        receiver: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
      },
    });

    // Update conversation's lastMessageId
    await db.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageId: message.id,
        updatedAt: new Date(),
      },
    });

    return NextResponse.json({ message });
  } catch (error) {
    console.error('Create message error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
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

    const { searchParams } = new URL(request.url);
    const messageId = searchParams.get('messageId');
    const mode = searchParams.get('mode'); // me | everyone

    if (!messageId || (mode !== 'me' && mode !== 'everyone')) {
      return NextResponse.json(
        { error: 'messageId and valid mode are required' },
        { status: 400 }
      );
    }

    const message = await db.message.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        senderId: true,
        receiverId: true,
      },
    });
    if (!message) {
      return NextResponse.json({ error: 'Message not found' }, { status: 404 });
    }

    const isParticipant =
      message.senderId === currentUser.id || message.receiverId === currentUser.id;
    if (!isParticipant) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    if (mode === 'everyone') {
      if (message.senderId !== currentUser.id) {
        return NextResponse.json(
          { error: 'Only sender can unsend for everyone' },
          { status: 403 }
        );
      }
      await db.message.update({
        where: { id: messageId },
        data: {
          content: 'This message was unsent',
          status: 'unsent',
        },
      });
      await notifyChatServiceUnsent(messageId, message.senderId, message.receiverId);
      return NextResponse.json({ success: true, mode: 'everyone' });
    }

    await db.$executeRaw(Prisma.sql`
      INSERT INTO "MessageHidden" ("id", "userId", "messageId", "hiddenAt")
      VALUES (${crypto.randomUUID()}, ${currentUser.id}, ${messageId}, NOW())
      ON CONFLICT ("userId", "messageId") DO NOTHING
    `);

    return NextResponse.json({ success: true, mode: 'me' });
  } catch (error) {
    console.error('Delete message error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
