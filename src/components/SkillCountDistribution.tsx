import React, { useMemo } from 'react';
import { Layers } from 'lucide-react';
import { Operator } from '../types';
import { getOperatorMultiSkillCount } from '../utils/ieCalculations';
import { useLanguage } from '../i18n/LanguageContext';

interface SkillCountDistributionProps {
  operators: Operator[]; // operator yang sedang ditampilkan di tab Multi-Skill Matrix
}

// Warna batang: makin banyak skill makin hijau
const BAR_COLORS = ['#94A3B8', '#2AAFA3', '#0d9488', '#059669', '#047857', '#065F46', '#064E3B', '#022C22'];

/**
 * Sebaran operator menurut jumlah skill (kategori mesin dengan poin > 0).
 * Memakai getOperatorMultiSkillCount, definisi yang sama dengan kolom Skill di Skill Matrix.
 * "N skill" berarti tepat N skill, bukan "minimal N".
 */
export const SkillCountDistribution: React.FC<SkillCountDistributionProps> = ({ operators }) => {
  const { language } = useLanguage();
  const id = language === 'id';

  const stats = useMemo(() => {
    // satu orang dihitung sekali (per NIK); bila ada beberapa record, ambil jumlah skill tertinggi
    const perNik = new Map<string, number>();
    (operators || []).forEach((op) => {
      if (String(op.status || '').toUpperCase() === 'RESIGNED') return;
      const key = String(op.nik || op.id || '').trim();
      if (!key) return;
      const c = getOperatorMultiSkillCount(op);
      perNik.set(key, Math.max(perNik.get(key) ?? 0, c));
    });

    const total = perNik.size;
    const byCount: Record<number, number> = {};
    let maxSeen = 0;
    perNik.forEach((c) => {
      byCount[c] = (byCount[c] || 0) + 1;
      if (c > maxSeen) maxSeen = c;
    });

    const maxRow = Math.max(3, maxSeen); // minimal tampil 1, 2, 3 skill
    const rows = Array.from({ length: maxRow }, (_, i) => {
      const skills = i + 1;
      const count = byCount[skills] || 0;
      return { skills, count, pct: total > 0 ? (count / total) * 100 : 0 };
    });

    const multi = rows.filter((r) => r.skills >= 2).reduce((a, r) => a + r.count, 0);
    return {
      total,
      rows,
      none: byCount[0] || 0,
      multi,
      multiPct: total > 0 ? (multi / total) * 100 : 0,
    };
  }, [operators]);

  return (
    <section
      aria-labelledby="skill-count-title"
      className="bg-white border border-[#D8E5E5] rounded-[20px] p-4 sm:p-5 shadow-[0_4px_20px_rgba(22,63,59,0.04)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-[10px] bg-[#EAF5F5] border border-[#D8E5E5] flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5 text-[#214E49]" aria-hidden="true" />
          </div>
          <div>
            <h3 id="skill-count-title" className="text-sm font-bold text-[#102A2A] leading-tight">
              {id ? 'Distribusi Jumlah Skill Operator' : 'Operator Skill Count Distribution'}
            </h3>
            <p className="text-[11px] text-[#647878] mt-0.5">
              {id
                ? 'Jumlah operator menurut banyaknya kategori mesin yang dikuasai (poin > 0).'
                : 'Number of operators by how many machine categories they master (points > 0).'}
            </p>
          </div>
        </div>

        <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
          <span className="font-bold">{id ? 'Multi-skill (≥ 2 skill)' : 'Multi-skill (≥ 2 skills)'}:</span>{' '}
          <span className="font-bold tabular-nums">{stats.multi.toLocaleString()}</span>{' '}
          {id ? 'orang' : 'operators'} ({stats.multiPct.toFixed(1)}%)
        </div>
      </div>

      {stats.total === 0 ? (
        <p className="py-8 text-center text-xs text-[#788888]">
          {id ? 'Belum ada data operator untuk ditampilkan.' : 'No operator data to display.'}
        </p>
      ) : (
        <ul className="mt-4 space-y-2" role="list">
          {stats.rows.map((r) => (
            <li key={r.skills} className="grid grid-cols-[72px_1fr_auto] sm:grid-cols-[88px_1fr_auto] items-center gap-3">
              <span className="text-xs font-bold text-[#183935]">
                {r.skills} Skill
              </span>
              <div className="h-3.5 rounded-full bg-[#EEF3F3] overflow-hidden" aria-hidden="true">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: r.count > 0 ? `${Math.max(r.pct, 2)}%` : '0%',
                    backgroundColor: BAR_COLORS[Math.min(r.skills - 1, BAR_COLORS.length - 1)],
                  }}
                />
              </div>
              <span className="text-xs text-[#405858] tabular-nums whitespace-nowrap text-right min-w-[110px]">
                <span className="font-bold text-[#102A2A]">{r.count.toLocaleString()}</span>{' '}
                {id ? 'orang' : 'operators'} · {r.pct.toFixed(1)}%
              </span>
            </li>
          ))}
        </ul>
      )}

      {stats.total > 0 && (
        <p className="mt-3 pt-3 border-t border-[#E0E8E8] text-[11px] text-[#708888]">
          {id ? 'Total' : 'Total'}: <span className="font-bold tabular-nums">{stats.total.toLocaleString()}</span>{' '}
          {id ? 'operator' : 'operators'}
          {stats.none > 0 && (
            <>
              {' · '}
              {id ? 'Tanpa skill (Helper)' : 'No skill (Helper)'}: <span className="font-bold tabular-nums">{stats.none.toLocaleString()}</span>
            </>
          )}
        </p>
      )}
    </section>
  );
};
