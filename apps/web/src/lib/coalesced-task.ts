/** 合并同一次恢复触发的网页/原生事件；销毁后不再启动工作。 */
export function coalescedTask(task: () => Promise<void>, delay = 120) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false, disposed = false;
  return {
    request() {
      if (disposed || timer || running) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (disposed) return;
        running = true;
        void task().catch(() => {}).finally(() => { running = false; });
      }, delay);
    },
    dispose() { disposed = true; if (timer) clearTimeout(timer); timer = undefined; },
  };
}
