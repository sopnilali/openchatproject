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
    const requestId = body?.requestId as string | undefined;
    const action = body?.action as 'accept' | 'reject' | undefined;

    if (!requestId || !action) {
      return NextResponse.json({ error: 'requestId and action are required' }, { status: 400 });
    }

    const requestRows = await db.$queryRaw<
      Array<{ id: string; requesterId: string; addresseeId: string; status: string }>
    >(Prisma.sql`
      SELECT id, "requesterId", "addresseeId", status
      FROM "Friendship"
      WHERE id = ${requestId}
      LIMIT 1
    `);
    const requestRecord = requestRows[0];
    if (!requestRecord) {
      return NextResponse.json({ error: 'Friend request not found' }, { status: 404 });
    }
    if (requestRecord.addresseeId !== currentUser.id) {
      return NextResponse.json({ error: 'Not authorized to respond' }, { status: 403 });
    }
    if (requestRecord.status !== 'pending') {
      return NextResponse.json({ error: 'Friend request already handled' }, { status: 400 });
    }

    const status = action === 'accept' ? 'accepted' : 'rejected';
    const updatedRows = await db.$queryRaw<
      Array<{ id: string; requesterId: string; addresseeId: string; status: string; createdAt: Date; updatedAt: Date }>
    >(Prisma.sql`
      UPDATE "Friendship"
      SET status = ${status}, "updatedAt" = NOW()
      WHERE id = ${requestId}
      RETURNING id, "requesterId", "addresseeId", status, "createdAt", "updatedAt"
    `);

    return NextResponse.json({ request: updatedRows[0] });
  } catch (error) {
    console.error('Respond friend request error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
