import DisclosureIcon from './DisclosureIcon';

/** 常用二级肌肉入口复用本机搜索，不改变主分类、目录范围或增加读取。 */
export default function MuscleShortcuts({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  return <details className="text-sm text-secondary"><summary className="disclosure-summary cursor-pointer"><span>按肌肉查找</span><DisclosureIcon /></summary><div className="flex flex-wrap gap-1 pb-1">{['臀部','股四头肌','腘绳肌','小腿','前臂','背阔肌','后束','腹肌','下背'].map(word => <button type="button" key={word} aria-pressed={query === word} onClick={() => onChange(query === word ? '' : word)} className="touch-button rounded-lg px-2 text-xs aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent-text">{word}</button>)}</div></details>;
}
