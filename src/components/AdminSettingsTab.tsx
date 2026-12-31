import React, { useState } from 'react';
import { Users, Upload, ShieldAlert } from 'lucide-react';
import { AuthUser } from '../types';
import { UserManagementTab } from './UserManagementTab';
import { DailyUploadPanel } from './DailyUploadPanel';

interface Props {
  currentUser: AuthUser;
}

type SubTab = 'users' | 'upload';

/** Menu Admin Setting: hanya untuk admin master. */
export const AdminSettingsTab: React.FC<Props> = ({ currentUser }) => {
  const [sub, setSub] = useState<SubTab>('users');

  if (currentUser.role !== 'admin master') {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-6 flex items-center gap-3 text-sm text-rose-900">
        <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" aria-hidden="true" />
        Menu ini hanya dapat diakses oleh admin master.
      </div>
    );
  }

  const items: { id: SubTab; label: string; icon: React.ReactNode }[] = [
    { id: 'users', label: 'Manajemen Pengguna', icon: <Users className="w-4 h-4" aria-hidden="true" /> },
    { id: 'upload', label: 'Upload Harian', icon: <Upload className="w-4 h-4" aria-hidden="true" /> },
  ];

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Admin Setting" className="flex flex-wrap gap-2">
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            role="tab"
            aria-selected={sub === it.id}
            onClick={() => setSub(it.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
              sub === it.id
                ? 'bg-[#405858] text-white border-[#405858] shadow-2xs'
                : 'bg-white text-[#506868] border-[#E0E8E8] hover:bg-[#E0E8E8]'
            }`}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </div>

      {sub === 'users' && <UserManagementTab currentUser={currentUser} />}
      {sub === 'upload' && <DailyUploadPanel />}
    </div>
  );
};
