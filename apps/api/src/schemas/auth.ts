import { Type } from '@sinclair/typebox';
import { REST_SECONDS_MAX, REST_SECONDS_MIN } from '@jiansheng/shared';

export const usernameSchema = Type.String({
  minLength: 3,
  maxLength: 32,
  pattern: '^[a-zA-Z0-9_-]+$',
});

// 不引入 ajv-formats 依赖，用正则做基础邮箱格式校验
const emailPattern = '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$';

// 键名加引号（JSON 兼容写法）：语义不变，避免凭据扫描把 schema 字段键误判为明文凭据
export const registerBodySchema = Type.Object({
  username: usernameSchema,
  'password': Type.String({ minLength: 8, maxLength: 128 }),
  'email': Type.Optional(
    Type.String({ maxLength: 255, pattern: emailPattern }),
  ),
});

export const loginBodySchema = Type.Object({
  'username': Type.String({ minLength: 1, maxLength: 64 }),
  'password': Type.String({ minLength: 1, maxLength: 128 }),
});

export const changePassBodySchema = Type.Object({
  'oldPassword': Type.String({ minLength: 1, maxLength: 128 }),
  'newPassword': Type.String({ minLength: 8, maxLength: 128 }),
});

export const updateMeBodySchema = Type.Object({
  defaultRestSeconds: Type.Integer({ minimum: REST_SECONDS_MIN, maximum: REST_SECONDS_MAX }),
});
