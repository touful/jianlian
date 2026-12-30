import type { FastifyInstance, FastifyError } from 'fastify';
import { Prisma } from '../generated/prisma';
import { config } from '../config';

/**
 * 业务错误的统一基类：携带 HTTP 状态码，由本插件统一映射响应。
 * 各模块的 XxxError 均继承此类，避免多份同构样板。
 */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

/**
 * 统一错误响应结构：{ statusCode, message }
 * 生产环境隐藏内部细节（SQL/堆栈/路径），不向前端泄露实现信息。
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    // Ajv 请求校验错误（schema 由 TypeBox 定义；Fastify 默认 400）
    if (error.validation) {
      void reply.status(400).send({
        statusCode: 400,
        message: `参数错误: ${error.message}`,
      });
      return;
    }

    // Prisma 已知业务约束错误 → 映射为明确的 4xx
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      switch (error.code) {
        case 'P2002':
          void reply.status(409).send({ statusCode: 409, message: '数据已存在（唯一性冲突）' });
          return;
        case 'P2025':
          void reply.status(404).send({ statusCode: 404, message: '数据不存在' });
          return;
        // 事务超时/已关闭（P2028）与连接池等待超时（P2024）：整笔已回滚，可用同一操作标识安全重试。
        case 'P2028':
        case 'P2024':
          request.log.warn({ prismaCode: error.code }, '数据库事务或连接超时');
          void reply.status(503).send({ statusCode: 503, message: '服务器繁忙，本次请求未完成；请稍后重试，写入请复用原操作标识' });
          return;
        default:
          request.log.error({ prismaCode: error.code }, '数据库请求错误');
          void reply.status(500).send({ statusCode: 500, message: '服务器内部错误' });
          return;
      }
    }

    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error(error);
      void reply.status(500).send({
        statusCode: 500,
        message: config.isProd ? '服务器内部错误' : error.message,
      });
      return;
    }

    void reply.status(status).send({
      statusCode: status,
      message: error.message,
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    void reply.status(404).send({ statusCode: 404, message: '接口不存在' });
  });
}
