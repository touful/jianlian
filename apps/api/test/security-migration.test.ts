import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

describe('新增回执迁移对旧结构/旧行只扩展（事务临时schema）', () => {
  it('保持旧ID/值/回执/sequence，新列默认值不重解释旧成功结果，rollback清理', async () => {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    const name = `receipt_migration_${randomUUID().replaceAll('-', '')}`;
    try {
      await client.query('BEGIN');
      await client.query(`CREATE SCHEMA "${name}"`);
      await client.query(`SET LOCAL search_path TO "${name}"`);
      await client.query('CREATE TABLE "User" (id SERIAL PRIMARY KEY, username TEXT); CREATE TABLE "WorkoutMutation" (id SERIAL PRIMARY KEY,"userId" INT NOT NULL REFERENCES "User"(id),key VARCHAR(36),fingerprint CHAR(64),result JSONB NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)');
      await client.query('INSERT INTO "User" (username) VALUES ($1)', ['old-owner']);
      const original = { ids: { '-1': 7 }, workouts: [{ id: 7, weight: 40, notes: '旧记录不改' }] };
      await client.query('INSERT INTO "WorkoutMutation" ("userId",key,fingerprint,result) VALUES (1,$1,$2,$3)', [randomUUID(), '0'.repeat(64), original]);
      const before = (await client.query('SELECT * FROM "WorkoutMutation"')).rows;
      const sequence = (await client.query('SELECT last_value FROM "WorkoutMutation_id_seq"')).rows;
      const sql = readFileSync(new URL('../prisma/migrations/20261025000000_security_receipts/migration.sql', import.meta.url), 'utf8');
      await client.query(sql);
      const after = (await client.query('SELECT id,"userId",key,fingerprint,result,"createdAt" FROM "WorkoutMutation"')).rows;
      expect(after).toEqual(before);
      expect((await client.query('SELECT last_value FROM "WorkoutMutation_id_seq"')).rows).toEqual(sequence);
      expect((await client.query('SELECT "snapshotHash","chargedBytes" FROM "WorkoutMutation"')).rows).toEqual([{ snapshotHash: null, chargedBytes: 0 }]);
      expect((await client.query('SELECT COUNT(*)::int n FROM "ReceiptSnapshot"')).rows[0].n).toBe(0);
    } finally { await client.query('ROLLBACK'); await client.end(); }
  });
});
