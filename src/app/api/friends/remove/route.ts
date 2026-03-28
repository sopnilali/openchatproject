import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import {
  getUserFromAuthRequest,
  hasAnyAuthCredential,
  SESSION_EXPIRED_ERROR,
} from '@/lib/auth';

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
    const targetUserId = body?.targetUserId as string | undefined;
    if (!targetUserId) {
      return NextResponse.json({ error: 'targetUserId is required' }, { status: 400 });
    }
    if (targetUserId === currentUser.id) {
      return NextResponse.json({ error: 'Invalid user' }, { status: 400 });
    }

    const deletedRows = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      DELETE FROM "Friendship"
      WHERE status = 'accepted'
        AND (
          ("requesterId" = ${currentUser.id} AND "addresseeId" = ${targetUserId})
          OR
          ("requesterId" = ${targetUserId} AND "addresseeId" = ${currentUser.id})
        )
      RETURNING id
    `);

    if (deletedRows.length === 0) {
      return NextResponse.json({ error: 'Friendship not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Remove friend error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
