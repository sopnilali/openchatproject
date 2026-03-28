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
      return NextResponse.json({ error: 'Cannot add yourself' }, { status: 400 });
    }

    const targetUser = await db.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const existing = await db.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
      SELECT id, status
      FROM "Friendship"
      WHERE ("requesterId" = ${currentUser.id} AND "addresseeId" = ${targetUserId})
         OR ("requesterId" = ${targetUserId} AND "addresseeId" = ${currentUser.id})
      LIMIT 1
    `);

    if (existing.length > 0) {
      if (existing[0].status === 'accepted') {
        return NextResponse.json({ error: 'Already friends' }, { status: 400 });
      }
      if (existing[0].status === 'pending') {
        return NextResponse.json({ error: 'Friend request already pending' }, { status: 400 });
      }
    }

    const inserted = await db.$queryRaw<
      Array<{ id: string; requesterId: string; addresseeId: string; status: string; createdAt: Date; updatedAt: Date }>
    >(Prisma.sql`
      INSERT INTO "Friendship" ("id", "requesterId", "addresseeId", "status", "createdAt", "updatedAt")
      VALUES (${crypto.randomUUID()}, ${currentUser.id}, ${targetUserId}, 'pending', NOW(), NOW())
      RETURNING id, "requesterId", "addresseeId", status, "createdAt", "updatedAt"
    `);

    return NextResponse.json({ request: inserted[0] });
  } catch (error) {
    console.error('Send friend request error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
