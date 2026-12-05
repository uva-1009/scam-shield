import { ExternalLink, Loader2, Search } from 'lucide-react';
import type { FactCheckResult, FactCheckVerdict } from '../types';
import type { UiStrings } from '../utils/i18n';
import { isSafeHttpUrl } from '../utils/factCheck';

interface FactCheckPanelProps {
  factChecks: FactCheckResult[];
  isInvestigating: boolean;
  strings: UiStrings;
}

function getVerdictStyle(verdict: FactCheckVerdict): {
  badgeClass: string;
  cardClass: string;
} {
  if (verdict === 'FALSE') {
    return {
      badgeClass: 'bg-[#DC2626] text-white',
      cardClass: 'border-red-200 bg-[#FEF2F2]',
    };
  }
  if (verdict === 'TRUE') {
    return {
      badgeClass: 'bg-[#059669] text-white',
      cardClass: 'border-emerald-200 bg-[#ECFDF5]',
    };
  }
  return {
    badgeClass: 'bg-[#D97706] text-white',
    cardClass: 'border-amber-200 bg-[#FFFBEB]',
  };
}

export function FactCheckPanel({
  factChecks,
  isInvestigating,
  strings,
}: FactCheckPanelProps) {
  if (factChecks.length === 0 && !isInvestigating) {
    return null;
  }

  return (
    <section
      className="rounded-[24px] border border-slate-200 bg-white p-5 text-[#0F172A] space-y-4 shadow-xs animate-screen-in"
      aria-live="polite"
      data-testid="fact-check-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          <Search className="h-6 w-6 shrink-0 text-[#1D4ED8]" strokeWidth={2.5} aria-hidden="true" />
          <h3 className="text-[22px] font-extrabold text-[#0F172A] leading-tight">
            {strings.agentCheckedTitle}
          </h3>
        </div>

        {isInvestigating && (
          <div
            role="status"
            data-testid="agent-investigating-spinner"
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-[#EFF6FF] px-3 py-1.5 text-[18px] font-bold text-[#1E40AF]"
          >
            <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
            <span>{strings.agentInvestigating}</span>
          </div>
        )}
      </div>

      {factChecks.length === 0 && isInvestigating && (
        <p className="text-[19px] font-medium text-slate-600 leading-snug">
          {strings.agentWaitingHint}
        </p>
      )}

      {factChecks.length > 0 && (
        <div className="space-y-3" data-testid="fact-check-list">
          {factChecks.map((item) => {
            const { badgeClass, cardClass } = getVerdictStyle(item.verdict);
            const verdictLabel =
              item.verdict === 'FALSE'
                ? strings.verdictFalse
                : item.verdict === 'TRUE'
                  ? strings.verdictTrue
                  : strings.verdictUnverified;
            const safeSources = item.sources.filter((src) => isSafeHttpUrl(src.url));

            return (
              <article
                key={item.id}
                data-verdict={item.verdict}
                className={`rounded-2xl border p-4 space-y-2.5 ${cardClass}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[18px] font-extrabold text-[#0F172A]">
                    <Search className="h-5 w-5 shrink-0 text-slate-700" aria-hidden="true" />
                    <span>{strings.agentCheckedTitle}</span>
                  </div>

                  <span
                    className={`inline-flex items-center rounded-xl px-3 py-1 text-[18px] font-extrabold tracking-wide ${badgeClass}`}
                  >
                    {verdictLabel}
                  </span>
                </div>

                <p className="text-[20px] font-extrabold text-[#0F172A] leading-snug break-words">
                  “{item.claim}”
                </p>

                <p className="text-[19px] font-medium text-slate-800 leading-snug">
                  {item.explanation}
                </p>

                {safeSources.length > 0 && (
                  <div className="pt-1 space-y-2">
                    <p className="text-[17px] font-bold text-slate-600">
                      {strings.agentSourcesLabel}:
                    </p>
                    <div className="space-y-2">
                      {safeSources.map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[56px] w-full flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[18px] font-bold text-[#1D4ED8] hover:bg-blue-50 transition-colors break-words"
                        >
                          <span className="min-w-0 break-words leading-snug">{src.title}</span>
                          <ExternalLink className="h-5 w-5 shrink-0" aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
