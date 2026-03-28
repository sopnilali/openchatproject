import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  getUserFromAuthRequest,
  hasAnyAuthCredential,
  SESSION_EXPIRED_ERROR,
} from '@/lib/auth';

/** Mark incoming messages as seen (REST fallback when Socket.IO is unavailable). */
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
    const messageIds = body?.messageIds as string[] | undefined;
    const senderId = body?.senderId as string | undefined;

    if (!Array.isArray(messageIds) || messageIds.length === 0 || !senderId) {
      return NextResponse.json(
        { error: 'messageIds and senderId are required' },
        { status: 400 }
      );
    }

    await db.message.updateMany({
      where: {
        id: { in: messageIds },
        senderId,
        receiverId: currentUser.id,
        NOT: { status: 'seen' },
      },
      data: { status: 'seen' },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Mark seen error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
