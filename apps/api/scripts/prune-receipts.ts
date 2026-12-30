// 显式维护命令，不挂服务启动。不触碰训练记录；按用户锁清理过期回执与无引用快照。
import 'dotenv/config';
import { prisma } from '../src/db';
import { lockUser } from '../src/modules/mutate';
import { pruneUserReceipts } from '../src/modules/receipts';

const url = new URL(process.env.DATABASE_URL ?? '');
const execute = process.argv.includes('--execute');
if (!execute) throw new Error('此命令清理超过7天且无保留引用的回执；备份后显式传入 --execute');
if (process.env.NODE_ENV !== 'production' && (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/jiansheng_security_test')) {
  throw new Error('本地维护仅允许回环jiansheng_security_test');
}
try {
  let afterId = 0, processed = 0;
  for (;;) {
    const users = await prisma.user.findMany({ where: { id: { gt: afterId } }, select: { id: true }, orderBy: { id: 'asc' }, take: 100 });
    if (!users.length) break;
    for (const user of users) {
      await prisma.$transaction(async tx => { await lockUser(tx, user.id); await pruneUserReceipts(tx, user.id); });
      afterId = user.id; processed++;
    }
  }
  console.log(`回执维护完成：${processed}个用户，训练数据未改动`);
} finally { await prisma.$disconnect(); }
