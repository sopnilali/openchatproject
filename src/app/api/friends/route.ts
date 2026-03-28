import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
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

    const [incomingRequests, outgoingRequests, friends] = await Promise.all([
      db.$queryRaw<
        Array<{
          id: string;
          fromUserId: string;
          fromUsername: string;
          fromEmail: string;
          fromAvatarUrl: string | null;
          fromStatus: string;
        }>
      >(Prisma.sql`
        SELECT
          f.id,
          u.id AS "fromUserId",
          u.username AS "fromUsername",
          u.email AS "fromEmail",
          u."avatarUrl" AS "fromAvatarUrl",
          u.status AS "fromStatus"
        FROM "Friendship" f
        JOIN "User" u ON u.id = f."requesterId"
        WHERE f."addresseeId" = ${currentUser.id} AND f.status = 'pending'
        ORDER BY f."createdAt" DESC
      `),
      db.$queryRaw<
        Array<{
          id: string;
          toUserId: string;
          toUsername: string;
          toEmail: string;
          toAvatarUrl: string | null;
          toStatus: string;
        }>
      >(Prisma.sql`
        SELECT
          f.id,
          u.id AS "toUserId",
          u.username AS "toUsername",
          u.email AS "toEmail",
          u."avatarUrl" AS "toAvatarUrl",
          u.status AS "toStatus"
        FROM "Friendship" f
        JOIN "User" u ON u.id = f."addresseeId"
        WHERE f."requesterId" = ${currentUser.id} AND f.status = 'pending'
        ORDER BY f."createdAt" DESC
      `),
      db.$queryRaw<
        Array<{
          id: string;
          username: string;
          email: string;
          avatarUrl: string | null;
          status: string;
        }>
      >(Prisma.sql`
        SELECT
          u.id,
          u.username,
          u.email,
          u."avatarUrl" AS "avatarUrl",
          u.status
        FROM "Friendship" f
        JOIN "User" u
          ON u.id = CASE
            WHEN f."requesterId" = ${currentUser.id} THEN f."addresseeId"
            ELSE f."requesterId"
          END
        WHERE f.status = 'accepted'
          AND (f."requesterId" = ${currentUser.id} OR f."addresseeId" = ${currentUser.id})
        ORDER BY f."updatedAt" DESC
      `),
    ]);

    return NextResponse.json({
      incomingRequests: incomingRequests.map((f) => ({
        id: f.id,
        fromUser: {
          id: f.fromUserId,
          username: f.fromUsername,
          email: f.fromEmail,
          avatarUrl: f.fromAvatarUrl,
          status: f.fromStatus,
        },
      })),
      outgoingRequests: outgoingRequests.map((f) => ({
        id: f.id,
        toUser: {
          id: f.toUserId,
          username: f.toUsername,
          email: f.toEmail,
          avatarUrl: f.toAvatarUrl,
          status: f.toStatus,
        },
      })),
      friends,
    });
  } catch (error) {
    console.error('Get friends error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
