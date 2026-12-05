import { useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import type { SavedCaseRecord } from '../types';
import type { UiStrings } from '../utils/i18n';

interface FooterBarProps {
  savedCases: SavedCaseRecord[];
  strings: UiStrings;
  isUrgentAlert: boolean;
  onSelectSavedCase: (record: SavedCaseRecord) => void;
  onDeleteAll: () => void;
}

export function FooterBar({
  savedCases,
  strings,
  isUrgentAlert,
  onSelectSavedCase,
  onDeleteAll,
}: FooterBarProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [showSavedList, setShowSavedList] = useState(false);
  const [deletedNotice, setDeletedNotice] = useState(false);

  const handleConfirmDelete = () => {
    onDeleteAll();
    setConfirmingDelete(false);
    setShowSavedList(false);
    setDeletedNotice(true);
    window.setTimeout(() => setDeletedNotice(false), 4000);
  };

  return (
    <footer
      className={`border-t px-5 py-5 text-center space-y-4 ${
        isUrgentAlert
          ? 'border-red-400/30 bg-[#7F1D1D] text-red-100'
          : 'border-slate-200/80 bg-slate-50/90 text-slate-600'
      }`}
    >
      <div className="flex flex-wrap items-center justify-center gap-3">
        {savedCases.length > 0 && (
          <button
            type="button"
            onClick={() => setShowSavedList((v) => !v)}
            aria-expanded={showSavedList}
            className="min-h-[54px] inline-flex items-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-[18px] font-bold text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              {strings.savedReportsButton} ({savedCases.length})
            </span>
          </button>
        )}

        {savedCases.length > 0 && !confirmingDelete && (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="min-h-[54px] inline-flex items-center gap-2 rounded-2xl border border-red-200 bg-[#FEF2F2] px-4 py-2.5 text-[18px] font-bold text-[#991B1B] hover:bg-red-100 transition-colors cursor-pointer"
          >
            <Trash2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{strings.deleteAllButton}</span>
          </button>
        )}
      </div>

      {confirmingDelete && (
        <div
          role="region"
          aria-label={strings.confirmDeletePrompt}
          className="rounded-2xl border border-red-300 bg-[#FEF2F2] p-4 text-[#0F172A] space-y-3"
        >
          <p className="text-[19px] font-bold text-[#991B1B]">{strings.confirmDeletePrompt}</p>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="min-h-[54px] rounded-xl bg-[#DC2626] px-4 py-2.5 text-[18px] font-extrabold text-white hover:bg-[#B91C1C] cursor-pointer"
            >
              {strings.confirmDeleteYes}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="min-h-[54px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[18px] font-bold text-[#0F172A] hover:bg-slate-100 cursor-pointer"
            >
              {strings.cancelLabel}
            </button>
          </div>
        </div>
      )}

      {deletedNotice && (
        <p role="status" className="text-[18px] font-bold text-[#047857]">
          {strings.deletedNotice}
        </p>
      )}

      {showSavedList && savedCases.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-left space-y-2">
          {savedCases.map((record) => (
            <button
              key={record.id}
              type="button"
              onClick={() => {
                onSelectSavedCase(record);
                setShowSavedList(false);
              }}
              className="min-h-[60px] w-full flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-[19px] font-bold text-[#0F172A] hover:border-slate-400 transition-colors cursor-pointer"
            >
              <span>{record.scamType}</span>
              <span className="font-mono-tabular text-[17px] text-slate-500">
                {record.createdAt}
              </span>
            </button>
          ))}
        </div>
      )}

      <p
        className={`text-[17px] leading-snug font-medium ${
          isUrgentAlert ? 'text-red-100/90' : 'text-slate-500'
        }`}
      >
        {strings.footerDisclaimer}
      </p>
    </footer>
  );
}
