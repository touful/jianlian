import { recordLabel, type RecordValues } from '@jiansheng/shared';

/** 日常展示隐藏旧组标记，保留原记录供编辑和恢复。 */
export default function RecordSummary({ value }: { value: RecordValues }) {
  return recordLabel({ ...value, setRole: null });
}
