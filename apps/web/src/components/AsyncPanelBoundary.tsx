import { Component, type ReactNode } from 'react';

/** 按需页面加载失败时保留已打开的训练，不让网络错误清空整个界面。 */
export default class AsyncPanelBoundary extends Component<{ children: ReactNode; onClose?: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert" className="m-4 rounded-xl bg-accent-soft p-4 text-sm leading-6 text-accent-text">暂时无法打开，请恢复网络后重新打开应用。本机已保存的记录仍然保留。{this.props.onClose && <button type="button" onClick={this.props.onClose} className="ml-2 min-h-11 font-semibold">继续训练</button>}</div>;
  }
}
