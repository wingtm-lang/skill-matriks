import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { useStyleHistoryText } from '../i18n/styleHistoryText';
import { StyleHistoryItem, efficiencyPoints } from '../utils/styleHistory';
import { EffPill } from './EffPill';

/** Tabel riwayat satu operator: Style No, Proses, Mesin, Max Pcs (dengan tanggal), Efisiensi. */
export const OperatorHistoryTable: React.FC<{ rows: { styleNo: string; item: StyleHistoryItem }[] }> = ({ rows }) => {
  const { getMonthName } = useLanguage();
  const tx = useStyleHistoryText();

  const fmtDate = (iso: string) => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]} ${getMonthName(parseInt(m[2], 10)).slice(0, 3)} ${m[1]}` : '-';
  };

  return (
    <div className="overflow-x-auto border border-[#E0E8E8] rounded-xl">
      <table className="min-w-full text-xs">
        <thead>
          <tr className="bg-[#EAF5F5] text-[#405858] text-[10px] uppercase tracking-wide">
            <th className="py-2 px-3 text-left">{tx.thStyle}</th>
            <th className="py-2 px-3 text-left">{tx.thProcess}</th>
            <th className="py-2 px-3 text-left">{tx.thMachine}</th>
            <th className="py-2 px-3 text-center" title={tx.pcsTip}>{tx.thMaxPcs}</th>
            <th className="py-2 px-3 text-center">{tx.thEff}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ styleNo, item }) => (
            <tr key={`${styleNo}|${item.process}`} className="border-t border-[#F1F5F5]">
              <td className="py-2 px-3 font-mono font-bold text-[#102A2A] whitespace-nowrap">{styleNo}</td>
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
          ))}
        </tbody>
      </table>
    </div>
  );
};
