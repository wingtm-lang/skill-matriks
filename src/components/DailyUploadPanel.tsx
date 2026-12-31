import React, { useEffect, useRef, useState } from 'react';
import { Upload, AlertTriangle, CheckCircle2, RefreshCw, FileSpreadsheet } from 'lucide-react';
import { hintFromFileName, importDaily, parseDailyFile, loadImportStatus, ImportResult, ParsedDaily, FactoryStatus } from '../utils/dailyImport';

const FACTORIES = ['1', '2', '3A', '3B'];

interface Props {
  /** Kode factory awal ("1", "2", "3A", "3B"); selain itu diabaikan. */
  defaultFactory?: string;
}

const fmt = (n: number) => n.toLocaleString('id-ID');

const todayWIB = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }); // yyyy-MM-dd
const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86400000);
const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${parseInt(d, 10)} ${bulan[parseInt(m, 10) - 1]} ${y}`;
};

export const DailyUploadPanel: React.FC<Props> = ({ defaultFactory }) => {
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedDaily | null>(null);
  const [factory, setFactory] = useState('');
  const [date, setDate] = useState('');
  const [hintDate, setHintDate] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<ImportResult | null>(null);
  const [callError, setCallError] = useState('');
  const [done, setDone] = useState<ImportResult | null>(null);
  const seq = useRef(0);

  // Tanggal data terakhir per factory
  const [status, setStatus] = useState<FactoryStatus[] | null>(null);
  const [statusError, setStatusError] = useState('');
  const refreshStatus = async () => {
    const res = await loadImportStatus();
    if (res.error) { setStatusError(res.error); setStatus(null); } else { setStatusError(''); setStatus(res.data || []); }
  };
  useEffect(() => { refreshStatus(); }, []);
  useEffect(() => { if (done) refreshStatus(); }, [done]);

  const reset = () => {
    setFileName(''); setParsed(null); setFactory(''); setDate(''); setHintDate(null);
    setReplace(false); setChecking(false); setSaving(false); setCheck(null); setCallError(''); setDone(null);
    seq.current++;
  };

  const onFile = async (f: File | null) => {
    reset();
    if (!f) return;
    setFileName(f.name);
    const p = await parseDailyFile(f);
    const hint = hintFromFileName(f.name);
    setParsed(p);
    setHintDate(hint.date);
    setDate(p.date || hint.date || '');
    setFactory(hint.factory || (defaultFactory && FACTORIES.includes(defaultFactory) ? defaultFactory : ''));
  };

  const canCheck = !!parsed && parsed.issues.length === 0 && parsed.rows.length > 0 && !!factory && /^\d{4}-\d{2}-\d{2}$/.test(date);

  // Periksa otomatis (tanpa menyimpan) setiap file/factory/tanggal/opsi ganti berubah
  useEffect(() => {
    if (!canCheck || !parsed) { setCheck(null); return; }
    const my = ++seq.current;
    setChecking(true);
    setCallError('');
    importDaily(factory, date, parsed.rows, false, replace).then((res) => {
      if (my !== seq.current) return;
      setChecking(false);
      if (res.error) { setCheck(null); setCallError(res.error); } else setCheck(res.result || null);
    });
  }, [parsed, factory, date, replace]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!parsed || !check?.ok) return;
    setSaving(true);
    setCallError('');
    const res = await importDaily(factory, date, parsed.rows, true, replace);
    setSaving(false);
    if (res.error) setCallError(res.error);
    else if (res.result?.committed) setDone(res.result);
    else { setCheck(res.result || null); }
  };

  const dateDiffers = !!parsed?.date && !!hintDate && parsed.date !== hintDate;

  return (
    <div className="bg-white rounded-2xl border border-[#E0E8E8] shadow-[0_8px_30px_rgba(48,72,72,0.06)]">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E0E8E8]">
        <div>
          <h3 className="text-sm font-bold text-[#304848] flex items-center gap-2">
            <Upload className="w-4 h-4 text-[#2AAFA3]" aria-hidden="true" />
            Upload Data Harian (Excel)
          </h3>
          <p className="text-[11px] text-[#788888] mt-0.5">Satu file per factory per hari. Data diperiksa dulu sebelum disimpan.</p>
        </div>
      </div>

        <div className="p-5 space-y-4 text-xs text-[#304848]">
          {/* Update terakhir per factory */}
          <div>
            <p className="text-[11px] text-[#607070] mb-1.5 font-semibold">Data terakhir per factory:</p>
            {statusError ? (
              <p className="text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">Gagal memuat status: {statusError}</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(status || [{ factory: '1' }, { factory: '2' }, { factory: '3A' }, { factory: '3B' }] as FactoryStatus[]).map((s) => {
                  const lag = s.last_date ? daysBetween(s.last_date, todayWIB()) : null;
                  const tone =
                    lag === null ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : lag <= 2 ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : lag <= 5 ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900';
                  return (
                    <div key={s.factory} className={`rounded-xl border p-2.5 ${status ? tone : 'bg-[#F8FBFB] border-[#D5E5E5]'}`}>
                      <div className="text-[10px] font-bold opacity-80">Factory {s.factory}</div>
                      {status ? (
                        s.last_date ? (
                          <>
                            <div className="text-sm font-bold font-mono">{fmtDate(s.last_date)}</div>
                            <div className="text-[10px] opacity-80">
                              {lag === 0 ? 'hari ini' : lag !== null && lag > 0 ? `${lag} hari lalu` : ''} · {fmt(Number(s.rows_last_date || 0))} baris
                            </div>
                          </>
                        ) : (
                          <div className="text-sm font-bold">Belum ada data</div>
                        )
                      ) : (
                        <div className="text-sm text-[#788888]">Memuat…</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-[10px] text-[#788888] mt-1">Hijau: terbaru (maks. 2 hari), kuning: 3–5 hari, merah: lebih dari 5 hari atau belum ada data.</p>
          </div>

          {done ? (
            <div className="space-y-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-bold text-emerald-900">
                    Tersimpan (Factory {factory}, {date}): {fmt(done.inserted)} baris baru{done.updated > 0 ? `, ${fmt(done.updated)} baris diperbarui` : ''}.
                  </p>
                  {done.deleted > 0 && <p className="text-emerald-800 mt-0.5">{fmt(done.deleted)} baris lama pada tanggal itu dihapus (ganti total).</p>}
                  {done.kept_rows > 0 && <p className="text-emerald-800 mt-0.5">{fmt(done.kept_rows)} baris lama yang tidak ada di file dibiarkan.</p>}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={reset} className="px-3.5 py-2 rounded-xl border border-[#D0DCDC] font-semibold cursor-pointer hover:bg-[#F8F8F8]">Upload file lain</button>
                <button type="button" onClick={() => window.location.reload()} className="px-3.5 py-2 rounded-xl bg-[#2AAFA3] text-white font-semibold cursor-pointer hover:bg-[#23968C] flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Muat ulang data
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-[11px] text-[#607070] mb-1 font-semibold">File Excel (.xlsx) per factory per hari:</label>
                <label className="flex items-center gap-2 border border-dashed border-[#B8CCCC] rounded-xl px-3 py-3 cursor-pointer hover:bg-[#F8FBFB]">
                  <FileSpreadsheet className="w-4 h-4 text-[#2AAFA3]" aria-hidden="true" />
                  <span className="font-semibold">{fileName || 'Pilih file…'}</span>
                  <input type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => onFile(e.target.files?.[0] || null)} />
                </label>
                <p className="text-[10px] text-[#788888] mt-1">Contoh nama file: F3A-2026-12-16.xlsx (factory dan tanggal dibaca dari nama file, bisa diubah di bawah).</p>
              </div>

              {parsed && parsed.issues.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-1">
                  <p className="font-bold text-rose-900 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> Format file bermasalah</p>
                  <ul className="list-disc pl-5 text-rose-800">
                    {parsed.issues.slice(0, 15).map((m, i) => <li key={i}>{m}</li>)}
                    {parsed.issues.length > 15 && <li>…dan {parsed.issues.length - 15} masalah lain</li>}
                  </ul>
                </div>
              )}

              {parsed && parsed.rows.length > 0 && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#607070] mb-1 font-semibold">Factory:</label>
                      <select value={factory} onChange={(e) => { setFactory(e.target.value); setReplace(false); }}
                        className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 font-bold cursor-pointer">
                        <option value="">-- Pilih factory --</option>
                        {FACTORIES.map((f) => <option key={f} value={f}>Factory {f}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#607070] mb-1 font-semibold">Tanggal data:</label>
                      <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setReplace(false); }}
                        className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 font-bold" />
                    </div>
                  </div>
                  {dateDiffers && (
                    <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      Tanggal di dalam file ({parsed.date}) berbeda dengan tanggal di nama file ({hintDate}). Periksa sebelum menyimpan.
                    </p>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { k: 'Baris operator', v: fmt(parsed.rows.length) },
                      { k: 'Jumlah line', v: fmt(parsed.lineCount) },
                      { k: 'Total production', v: fmt(parsed.totalProduction) },
                      { k: 'Efisiensi rata-rata', v: `${parsed.avgRate}%` },
                    ].map((c) => (
                      <div key={c.k} className="bg-[#F8FBFB] border border-[#D5E5E5] rounded-xl p-2.5">
                        <div className="text-[10px] text-[#788888]">{c.k}</div>
                        <div className="text-sm font-bold font-mono">{c.v}</div>
                      </div>
                    ))}
                  </div>

                  {checking && <p className="text-[#607070] flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Memeriksa data…</p>}
                  {callError && <p className="text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{callError}</p>}

                  {check && !checking && (
                    <div className="space-y-2.5">
                      {check.existing > 0 && !replace && (
                        <div className="bg-sky-50 border border-sky-200 rounded-xl px-3 py-2.5 text-sky-950 space-y-1">
                          <p className="font-bold">
                            Factory {factory} tanggal {date} sudah punya {fmt(check.existing)} baris. Data digabung:
                          </p>
                          <ul className="list-disc pl-5">
                            <li><b>{fmt(check.new_rows)}</b> baris baru ditambahkan</li>
                            <li><b>{fmt(check.changed_rows)}</b> baris yang sama diperbarui dengan isi file (isinya berbeda)</li>
                            <li><b>{fmt(check.same_rows)}</b> baris sama persis, tidak diubah</li>
                            <li><b>{fmt(check.kept_rows)}</b> baris lama yang tidak ada di file dibiarkan</li>
                          </ul>
                          <p className="text-[10px] text-sky-800">
                            Baris dianggap sama bila Line, NIK, Style, Mesin, Process, dan Table sama. Bila hanya Table yang berbeda dan baris itu satu-satunya
                            untuk operator dan proses tersebut, baris dianggap sama dan Table-nya diperbarui.
                          </p>
                        </div>
                      )}
                      {check.existing > 0 && (
                        <details className="text-[11px] text-[#607070]">
                          <summary className="cursor-pointer font-semibold">Opsi lanjutan</summary>
                          <label className="flex items-start gap-2 mt-1.5 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 cursor-pointer text-amber-900">
                            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="mt-0.5" />
                            <span>
                              Ganti total: <b>hapus semua {fmt(check.existing)} baris</b> factory {factory} tanggal {date} (termasuk yang tidak ada di file
                              dan operator yang ditambahkan lewat Add Operator), lalu simpan isi file.
                            </span>
                          </label>
                        </details>
                      )}
                      {check.error_count > 0 && (
                        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-1">
                          <p className="font-bold text-rose-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> {fmt(check.error_count)} masalah, data belum bisa disimpan
                          </p>
                          <ul className="list-disc pl-5 text-rose-800 max-h-40 overflow-y-auto">
                            {check.errors.map((m, i) => <li key={i}>{m}</li>)}
                            {check.error_count > check.errors.length && <li>…dan {fmt(check.error_count - check.errors.length)} lainnya</li>}
                          </ul>
                        </div>
                      )}
                      {check.warning_count > 0 && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1">
                          <p className="font-bold text-amber-900">{fmt(check.warning_count)} peringatan (tidak menghalangi penyimpanan)</p>
                          <ul className="list-disc pl-5 text-amber-800 max-h-32 overflow-y-auto">
                            {check.warnings.map((m, i) => <li key={i}>{m}</li>)}
                          </ul>
                        </div>
                      )}
                      {check.ok && (
                        <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Semua {fmt(check.rows)} baris valid dan siap disimpan.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={reset} className="px-3.5 py-2 rounded-xl border border-[#D0DCDC] font-semibold cursor-pointer hover:bg-[#F8F8F8]">Kosongkan</button>
                <button type="button" onClick={save} disabled={!check?.ok || checking || saving}
                  className="px-4 py-2 rounded-xl bg-[#D0A018] hover:bg-[#B88C10] text-white font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5">
                  {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  {!check?.ok ? 'Simpan'
                    : replace ? `Ganti total (${fmt(check.rows)} baris)`
                    : check.existing > 0 ? `Simpan (${fmt(check.new_rows)} baru, ${fmt(check.changed_rows)} diperbarui)`
                    : `Simpan ${fmt(check.rows)} baris`}
                </button>
              </div>
            </>
          )}
        </div>
    </div>
  );
};
