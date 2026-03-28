import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type { NextRequest } from 'next/server';
import { db } from './db';

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
export const AUTH_COOKIE_NAME = 'chat_token';

/** Shown when a token was sent but JWT verification failed (expired, wrong secret, or stale client storage). */
export const SESSION_EXPIRED_ERROR = 'Your session expired. Please sign in again.';

export function hasAnyAuthCredential(request: NextRequest): boolean {
  return Boolean(
    extractToken(request.headers.get('authorization')) ??
      request.cookies.get(AUTH_COOKIE_NAME)?.value
  );
}

/**
 * Valid Bearer token wins if it verifies; otherwise uses auth cookie.
 * Returns the JWT string that was used so the client can refresh persisted storage.
 */
export async function resolveAuthSession(
  request: NextRequest
): Promise<{ user: AuthUser; token: string } | null> {
  const bearer = extractToken(request.headers.get('authorization'));
  const cookieToken = request.cookies.get(AUTH_COOKIE_NAME)?.value ?? null;
  if (bearer) {
    const user = await getUserFromToken(bearer);
    if (user) return { user, token: bearer };
  }
  if (cookieToken) {
    const user = await getUserFromToken(cookieToken);
    if (user) return { user, token: cookieToken };
  }
  return null;
}

export async function getUserFromAuthRequest(request: NextRequest): Promise<AuthUser | null> {
  const session = await resolveAuthSession(request);
  return session?.user ?? null;
}

export interface JWTPayload {
  userId: string;
  email: string;
  username: string;
}

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  avatarUrl: string | null;
  status: string;
}

// Hash password
export async function hashPassword(password: string): Promise<string> {
  const saltRounds = 10;
  return bcrypt.hash(password, saltRounds);
}

// Verify password
export async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  return bcrypt.compare(password, hashedPassword);
}

// Generate JWT token
export function generateToken(payload: JWTPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

// Verify JWT token
export function verifyToken(token: string): JWTPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as JWTPayload;
  } catch {
    return null;
  }
}

// Get user from token
export async function getUserFromToken(token: string): Promise<AuthUser | null> {
  const payload = verifyToken(token);
  if (!payload) return null;

  const user = await db.user.findUnique({
    where: { id: payload.userId },
    select: {
      id: true,
      email: true,
      username: true,
      avatarUrl: true,
      status: true,
    },
  });

  return user;
}

// Extract token from Authorization header
export function extractToken(authHeader: string | null): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.substring(7);
}

// Prefer Authorization header, fallback to auth cookie for SSR/API calls.
export function extractTokenFromRequest(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization');
  const bearerToken = extractToken(authHeader);
  if (bearerToken) {
    return bearerToken;
  }

  return request.cookies.get(AUTH_COOKIE_NAME)?.value ?? null;
}

// Validate email format
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// Validate password strength
export function isValidPassword(password: string): { valid: boolean; message: string } {
  if (password.length < 6) {
    return { valid: false, message: 'Password must be at least 6 characters' };
  }
  return { valid: true, message: '' };
}
