import { NextRequest, NextResponse } from 'next/server';
import {
  hasAnyAuthCredential,
  resolveAuthSession,
  SESSION_EXPIRED_ERROR,
} from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const session = await resolveAuthSession(request);

    if (!session) {
      return NextResponse.json(
        {
          error: hasAnyAuthCredential(request)
            ? SESSION_EXPIRED_ERROR
            : 'No token provided',
        },
        { status: 401 }
      );
    }

    return NextResponse.json({ user: session.user, token: session.token });
  } catch (error) {
    console.error('Get user error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
