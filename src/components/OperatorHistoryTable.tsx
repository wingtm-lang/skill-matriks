import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { useStyleHistoryText } from '../i18n/styleHistoryText';
import { OperatorHistoryRow, efficiencyPoints } from '../utils/styleHistory';
import { EffPill } from './EffPill';

interface OperatorHistoryTableProps {
  rows: OperatorHistoryRow[];
  /** Kode factory/line yang sedang dilihat ("1", "9"). Baris dari line lain diberi pil kuning. */
  currentFactoryCode?: string;
  currentLineCode?: string;
}

/**
 * Riwayat satu operator: Style No, Line (pil), Proses, Mesin, Max Pcs (dengan tanggal), Efisiensi.
 * Kolom Line hanya tampil bila datanya memuat factory/line (riwayat seluruh line).
 */
export const OperatorHistoryTable: React.FC<OperatorHistoryTableProps> = ({ rows, currentFactoryCode, currentLineCode }) => {
  const { getMonthName } = useLanguage();
  const tx = useStyleHistoryText();

  const fmtDate = (iso: string) => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]} ${getMonthName(parseInt(m[2], 10)).slice(0, 3)} ${m[1]}` : '-';
  };

  const showLine = rows.some((r) => r.item.line);
  const otherCount = rows.filter((r) => r.item.line && !(r.item.factory === currentFactoryCode && r.item.line === currentLineCode)).length;

  return (
    <div className="space-y-1.5">
      {showLine && otherCount > 0 && <p className="text-[10px] text-[#788888]">{tx.lineLegend}</p>}
      <div className="overflow-x-auto border border-[#E0E8E8] rounded-xl">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="bg-[#EAF5F5] text-[#405858] text-[10px] uppercase tracking-wide">
              <th className="py-2 px-3 text-left">{tx.thStyle}</th>
              {showLine && <th className="py-2 px-2 text-center">{tx.thLine}</th>}
              <th className="py-2 px-3 text-left">{tx.thProcess}</th>
              <th className="py-2 px-3 text-left">{tx.thMachine}</th>
              <th className="py-2 px-3 text-center" title={tx.pcsTip}>{tx.thMaxPcs}</th>
              <th className="py-2 px-3 text-center">{tx.thEff}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ styleNo, item }) => {
              const isCurrent = !item.line || (item.factory === currentFactoryCode && item.line === currentLineCode);
              const sameFactory = item.factory === currentFactoryCode;
              return (
                <tr key={`${item.factory || ''}|${item.line || ''}|${styleNo}|${item.process}`} className="border-t border-[#F1F5F5]">
                  <td className="py-2 px-3 font-mono font-bold text-[#102A2A] whitespace-nowrap">{styleNo}</td>
                  {showLine && (
                    <td className="py-2 px-2 text-center">
                      <span
                        title={isCurrent ? tx.lineCurrentTip : tx.lineOtherTip(`Factory ${item.factory}`, `Line ${item.line}`)}
                        className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${
                          isCurrent
                            ? 'bg-[#EAF5F5] text-[#214E49] border-[#BDE5E2]'
                            : 'bg-amber-50 text-amber-800 border-amber-300'
                        }`}
                      >
                        {sameFactory ? `L${item.line}` : `F${item.factory} · L${item.line}`}
                      </span>
                    </td>
                  )}
                  <td className="py-2 px-3 text-[#102A2A]">
                    {item.process}
                    {item.lastDate && <span className="block text-[10px] text-[#8A9BA8]">{tx.lastRun(fmtDate(item.lastDate))}</span>}
                  </td>
                  <td className="py-2 px-3 text-[#405858]">{item.machine || '-'}</td>
                  <td className="py-2 px-3 text-center" title={tx.pcsTip}>
                    <span className="font-bold tabular-nums">{item.maxPcs.toLocaleString()}</span>
                    {item.maxPcsDate && <span className="block text-[10px] text-[#8A9BA8]">{tx.onDate(fmtDate(item.maxPcsDate))}</span>}
                  </td>
                  <td className="py-2 px-3 text-center">
                    <EffPill rate={item.maxEff} title={tx.effTip(efficiencyPoints(item.maxEff))} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
