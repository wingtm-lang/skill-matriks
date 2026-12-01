import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { 
  X, 
  User, 
  KeyRound, 
  AlertCircle, 
  CheckCircle2, 
  Save, 
  Eye, 
  EyeOff
} from 'lucide-react';
import { AuthUser } from '../types';
import { changePassword } from '../utils/authService';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { useLanguage } from '../i18n/LanguageContext';

interface ProfileModalProps {
  user: AuthUser;
  isOpen: boolean;
  onClose: () => void;
  onUserUpdated?: (user: AuthUser) => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  user,
  isOpen,
  onClose,
}) => {
  const { language } = useLanguage();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Halaman di belakang jendela tidak bisa di-scroll selama jendela terbuka
  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const isPasswordChangeAttempt = oldPassword.trim() || newPassword.trim() || confirmPassword.trim();

    try {
      let passwordSuccess = true;
      const messages: string[] = [];

      // Ubah password jika kolom password diisi (Tampilan Default Pabrik hanya diubah admin master di Manajemen Pengguna)
      if (isPasswordChangeAttempt) {
        if (!oldPassword.trim()) {
          setErrorMsg(language === 'id' ? 'Password saat ini wajib diisi untuk mengubah password' : 'Current password is required');
          setIsLoading(false);
          return;
        }
        if (!newPassword.trim()) {
          setErrorMsg(language === 'id' ? 'Password baru tidak boleh kosong' : 'New password cannot be empty');
          setIsLoading(false);
          return;
        }
        if (newPassword.length < 4) {
          setErrorMsg(language === 'id' ? 'Password baru minimal 4 karakter' : 'New password must be at least 4 characters');
          setIsLoading(false);
          return;
        }
        if (newPassword !== confirmPassword) {
          setErrorMsg(language === 'id' ? 'Konfirmasi password baru tidak cocok' : 'Password confirmation does not match');
          setIsLoading(false);
          return;
        }

        const passRes = await changePassword(user.nik, oldPassword, newPassword);
        if (passRes.success) {
          passwordSuccess = true;
          messages.push(language === 'id' ? 'Password berhasil diperbarui' : 'Password updated');
          setOldPassword('');
          setNewPassword('');
          setConfirmPassword('');
        } else {
          passwordSuccess = false;
          setErrorMsg(passRes.message);
        }
      }

      if (passwordSuccess && messages.length > 0) {
        setSuccessMsg(messages.join(' & ') + ' ' + (language === 'id' ? 'dan disinkronkan ke Google Sheets!' : 'and synced to Google Sheets!'));
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setIsLoading(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs animate-fadeIn overflow-hidden" role="dialog" aria-modal="true">
      <div className="bg-white rounded-[16px] max-w-md w-full max-h-[calc(100dvh-1.5rem)] flex flex-col shadow-2xl border border-[#D8E5E5] overflow-hidden">
        
        {/* Header without Account Details */}
        <div className="bg-[#214E49] text-white p-5 sm:p-6 shrink-0 flex items-center justify-between relative overflow-hidden">
          <div className="absolute -right-8 -bottom-8 w-32 h-32 rounded-full bg-white/5 pointer-events-none" />
          <div className="flex items-center space-x-3 relative z-10">
            <div className="w-10 h-10 rounded-[10px] bg-white/10 border border-white/20 flex items-center justify-center text-white">
              <User className="w-5 h-5 text-[#F4C430]" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-white tracking-tight">
                {user.name}
              </h3>
              <p className="text-xs text-[#A3C8C4] font-medium">
                NIK: {user.nik}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={language === 'id' ? 'Tutup' : 'Close'}
            className="p-1.5 rounded-[8px] bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto min-h-0">
          
          <form onSubmit={handleSubmit} className="space-y-4">
            
            {errorMsg && (
              <div className="p-3 rounded-[10px] bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-3 rounded-[10px] bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Section Header: Ubah Password */}
            <div className="flex items-center gap-2 pt-1 border-b border-[#D8E5E5] pb-2">
              <KeyRound className="w-4 h-4 text-[#214E49]" />
              <h4 className="text-xs sm:text-[13px] font-bold text-[#102A2A]">
                {language === 'id' ? 'Ubah Password (Opsional)' : 'Change Password (Optional)'}
              </h4>
            </div>

            {/* Old Password */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#102A2A]">
                {language === 'id' ? 'Password Saat Ini' : 'Current Password'}
              </label>
              <div className="relative">
                <input
                  type={showOld ? 'text' : 'password'}
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  placeholder={language === 'id' ? 'Masukkan password lama...' : 'Enter current password...'}
                  className="w-full bg-[#FFFFFF] text-xs sm:text-sm pl-3 pr-10 py-2.5 rounded-[10px] border border-[#D8E5E5] focus:border-[#214E49] text-[#102A2A]"
                />
                <button
                  type="button"
                  onClick={() => setShowOld(!showOld)}
                  aria-label={showOld ? 'Hide current password' : 'Show current password'}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#647878] hover:text-[#102A2A] cursor-pointer"
                >
                  {showOld ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {/* New Password */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#102A2A]">
                {language === 'id' ? 'Password Baru' : 'New Password'}
              </label>
              <div className="relative">
                <input
                  type={showNew ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={language === 'id' ? 'Minimal 4 karakter...' : 'Min. 4 characters...'}
                  className="w-full bg-[#FFFFFF] text-xs sm:text-sm pl-3 pr-10 py-2.5 rounded-[10px] border border-[#D8E5E5] focus:border-[#214E49] text-[#102A2A]"
                />
                <button
                  type="button"
                  onClick={() => setShowNew(!showNew)}
                  aria-label={showNew ? 'Hide new password' : 'Show new password'}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#647878] hover:text-[#102A2A] cursor-pointer"
                >
                  {showNew ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {/* Confirm Password */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#102A2A]">
                {language === 'id' ? 'Konfirmasi Password Baru' : 'Confirm New Password'}
              </label>
              <div className="relative">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={language === 'id' ? 'Ulangi password baru...' : 'Repeat new password...'}
                  className="w-full bg-[#FFFFFF] text-xs sm:text-sm pl-3 pr-10 py-2.5 rounded-[10px] border border-[#D8E5E5] focus:border-[#214E49] text-[#102A2A]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#647878] hover:text-[#102A2A] cursor-pointer"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-[#647878] hover:bg-[#EAF5F5] rounded-[8px] cursor-pointer transition-colors"
              >
                {language === 'id' ? 'Tutup' : 'Close'}
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="px-5 py-2 text-xs font-bold text-white bg-[#214E49] hover:bg-[#163F3B] rounded-[8px] shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50 transition-all"
              >
                {isLoading ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>{language === 'id' ? 'Menyimpan...' : 'Saving...'}</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>{language === 'id' ? 'Simpan Pengaturan' : 'Save Settings'}</span>
                  </>
                )}
              </button>
            </div>

          </form>

        </div>

      </div>
    </div>,
    document.body
  );
};
