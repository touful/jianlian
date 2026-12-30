import { useEffect, useState } from 'react';
import { onReadsInvalidated } from '../api/read-cache';

/** 写入使正在展示/加载的数据失效时重新读取，避免取消后永久停在空视图。 */
export function useReadInvalidation(prefix: string): number {
  const [version, setVersion] = useState(0);
  useEffect(() => onReadsInvalidated(keys => {
    if (keys.some(key => key.startsWith(prefix))) setVersion(value => value + 1);
  }, prefix), [prefix]);
  return version;
}
