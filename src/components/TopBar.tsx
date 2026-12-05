import { Globe, ShieldCheck, X } from 'lucide-react';
import { LANGUAGE_OPTIONS, type UiStrings } from '../utils/i18n';
import type { LanguageCode } from '../types';

interface TopBarProps {
  language: LanguageCode;
  onSelectLanguage: (lang: LanguageCode) => void;
  pickerOpen: boolean;
  onTogglePicker: () => void;
  strings: UiStrings;
  isUrgentAlert: boolean;
  isDecoyActive: boolean;
}

export function TopBar({
  language,
  onSelectLanguage,
  pickerOpen,
  onTogglePicker,
  strings,
  isUrgentAlert,
  isDecoyActive,
}: TopBarProps) {
  const activeOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === language) ?? LANGUAGE_OPTIONS[0];

  const headerClasses = isUrgentAlert
    ? 'bg-[#991B1B] text-white border-b border-red-400/30'
    : isDecoyActive
      ? 'bg-[#4C1D95] text-white border-b border-purple-300/30'
      : 'bg-white/95 backdrop-blur-md text-[#0F172A] border-b border-slate-200/80';

  const triggerClasses = isUrgentAlert
    ? 'bg-white/15 text-white hover:bg-white/25 border border-white/30'
    : isDecoyActive
      ? 'bg-white/15 text-white hover:bg-white/25 border border-white/30'
      : 'bg-slate-100 text-[#0F172A] hover:bg-slate-200 border border-slate-200';

  return (
    <header className={`${headerClasses} transition-colors duration-300`}>
      <div className="flex items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-xs ${
              isUrgentAlert
                ? 'bg-white text-[#991B1B]'
                : isDecoyActive
                  ? 'bg-white text-[#581C87]'
                  : 'bg-gradient-to-br from-[#059669] to-[#047857] text-white'
            }`}
            aria-hidden="true"
          >
            <ShieldCheck className="h-6 w-6" strokeWidth={2.5} />
          </div>
          <span className="text-[24px] font-extrabold tracking-tight leading-none whitespace-nowrap truncate">
            {strings.appName}
          </span>
        </div>

        <button
          type="button"
          onClick={onTogglePicker}
          aria-expanded={pickerOpen}
          aria-controls="language-picker-panel"
          className={`min-h-[54px] shrink-0 inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-[19px] font-bold transition-colors whitespace-nowrap cursor-pointer ${triggerClasses}`}
        >
          {pickerOpen ? (
            <>
              <X className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{strings.closeLanguagePicker}</span>
            </>
          ) : (
            <>
              <Globe className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{activeOption.nativeLabel}</span>
            </>
          )}
        </button>
      </div>

      {pickerOpen && (
        <nav
          id="language-picker-panel"
          aria-label={strings.chooseLanguage}
          className="border-t border-slate-200 bg-[#F8FAFC] text-[#0F172A] px-5 py-4 animate-screen-in"
        >
          <p className="mb-3 text-[19px] font-bold text-slate-700">{strings.chooseLanguage}</p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {LANGUAGE_OPTIONS.map((opt) => {
              const selected = opt.code === language;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    onSelectLanguage(opt.code);
                    onTogglePicker();
                  }}
                  aria-pressed={selected}
                  className={`min-h-[60px] flex items-center justify-between rounded-2xl border px-4 py-3 text-left text-[20px] font-bold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#047857] text-white border-[#047857] shadow-xs'
                      : 'bg-white text-[#0F172A] border-slate-200 hover:border-slate-400 hover:bg-slate-50'
                  }`}
                >
                  <span className="whitespace-nowrap truncate">{opt.displayName}</span>
                  {selected && <span aria-hidden="true">✓</span>}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}
