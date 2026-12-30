import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from './generated/prisma';

declare module 'fastify' {
  interface FastifyInstance {
    /** 数据库客户端（测试时可注入独立实例） */
    db: PrismaClient;
    /** JWT 签发（来自 @fastify/jwt） */
    authenticate: (request: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => Promise<void>;
  }
}
