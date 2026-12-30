import { THEME_OPTIONS, setThemePreference, useTheme, type ThemePreference } from '../lib/theme';

/** 预览色块固定取各主题自身的底色和强调色，不随当前主题变化。 */
const SWATCHES: Record<ThemePreference, [string, string]> = {
  system: ['linear-gradient(135deg, #f6f7f9 50%, #0c0d10 50%)', '#c2410c'],
  light: ['#f6f7f9', '#c2410c'],
  dark: ['#0c0d10', '#d4ff3a'],
  paper: ['#f4efe6', '#b23a1b'],
};

export default function ThemeSettings() {
  const preference = useTheme(s => s.preference);
  return <section aria-label="外观设置">
    <div className="grid grid-cols-4 gap-2" role="group" aria-label="主题风格">
      {THEME_OPTIONS.map(option => {
        const [surface, accent] = SWATCHES[option.value];
        const selected = preference === option.value;
        return <button key={option.value} type="button" aria-pressed={selected} onClick={() => setThemePreference(option.value)}
          className={`flex min-h-20 flex-col items-center justify-center gap-2 rounded-2xl border bg-card px-1 py-3 text-xs transition-colors ${selected ? 'border-accent font-semibold text-ink' : 'border-line text-secondary'}`}>
          <span aria-hidden className="relative h-8 w-8 rounded-full border border-line" style={{ background: surface }}>
            <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-card" style={{ background: accent }} />
          </span>
          {option.label}
        </button>;
      })}
    </div>
    <p className="mt-2 text-xs text-muted">仅应用于本设备</p>
  </section>;
}
