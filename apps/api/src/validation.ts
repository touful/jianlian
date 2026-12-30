import type { FastifySchemaCompiler, RouteOptions } from 'fastify';
import AjvCompiler from '@fastify/ajv-compiler';

const buildValidator = AjvCompiler();
// 官方编译器运行时接收route definition，4.x声明却写成裸schema；仅在适配边界修正类型。
const bodyValidator = buildValidator({}, { customOptions: { coerceTypes: false } }) as unknown as FastifySchemaCompiler<unknown>;
const recordValidator = buildValidator({}, { customOptions: { coerceTypes: false, removeAdditional: false } }) as unknown as FastifySchemaCompiler<unknown>;
const urlValidator = buildValidator({}, { customOptions: {} }) as unknown as FastifySchemaCompiler<unknown>;

/** 默认：JSON不能把null/boolean/数组转换为真实训练值（未知字段按Fastify默认剥离）；URL参数保留标准转换。 */
export const defaultValidatorCompiler: FastifySchemaCompiler<unknown> = definition =>
  (definition.httpPart === 'body' ? bodyValidator : urlValidator)(definition);

/** 训练记录写入：body另外拒绝未知字段，不静默删除后返回成功。由路由显式选用。 */
export const strictRecordValidatorCompiler: FastifySchemaCompiler<unknown> = definition =>
  (definition.httpPart === 'body' ? recordValidator : urlValidator)(definition);

/** 训练记录接口前缀；在此下注册却未显式选用严格校验的路由在启动时拒绝，防止新路由静默放宽。 */
export const STRICT_RECORD_PREFIXES = ['/api/workout-sets', '/api/workouts/sync'] as const;

export function requireStrictRecordValidation(route: Pick<RouteOptions, 'method' | 'url' | 'validatorCompiler'>): void {
  if (STRICT_RECORD_PREFIXES.some(prefix => route.url.startsWith(prefix)) && route.validatorCompiler !== strictRecordValidatorCompiler) {
    throw new Error(`训练记录路由须显式使用严格校验：${String(route.method)} ${route.url}`);
  }
}
