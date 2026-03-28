import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

const hasFriendshipDelegate = (client: PrismaClient | undefined): client is PrismaClient =>
  Boolean(client && 'friendship' in (client as unknown as Record<string, unknown>))

const createClient = () =>
  new PrismaClient({
    log: ['query'],
  })

const dbClient = hasFriendshipDelegate(globalForPrisma.prisma)
  ? globalForPrisma.prisma
  : createClient()

export const db = dbClient

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = dbClient
}