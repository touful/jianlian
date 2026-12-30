// 发布修改版时，请将链接指向用户可免费获取本实例对应源码的位置。
const source = import.meta.env.VITE_SOURCE_URL || 'https://github.com/touful/jianlian';

export default function SourceLink() {
  return <p className="mt-6 text-center text-xs text-secondary">
    <a className="underline underline-offset-4" href={source} target="_blank" rel="noopener noreferrer">
      查看简练源码 · AGPL-3.0
    </a>
  </p>;
}
