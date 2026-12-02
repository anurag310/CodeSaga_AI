'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { CircleHelp, CreditCard, LogOut, Settings2, UserRound, Users, Wallet, ChevronRight } from 'lucide-react';
import type { ApiUser } from '../lib/api';
import { clearSession } from '../lib/api';

type Props = {
  user: ApiUser | null;
  onNavigate: (page: string, settingsSection?: string) => void;
  onHelp: () => void;
};

export function ProfileMenu({ user, onNavigate, onHelp }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'U';

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  function navigate(page: string, section?: string) {
    setOpen(false);
    onNavigate(page, section);
  }

  function signOut() {
    clearSession();
    setOpen(false);
    router.replace('/login');
  }

  return <div className="profile-menu-root" ref={root}>
    <button className="avatar top-avatar profile-menu-trigger" aria-label="Open account menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {initials}
    </button>
    <AnimatePresence>
      {open && <motion.div className="profile-menu-popover" role="menu" initial={{ opacity: 0, y: 6, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 4, scale: .98 }} transition={{ duration: .14 }}>
        <div className="profile-menu-identity">
          <div className="avatar profile-menu-avatar">{initials}</div>
          <span><b>{user?.name || 'Account'}</b><small>{user?.email || 'Loading account…'}</small></span>
        </div>
        <div className="profile-menu-plan"><span>Account type</span><b>{user?.role || 'Member'}</b></div>
        <div className="profile-menu-divider" />
        <button role="menuitem" onClick={() => navigate('Settings', 'Profile')}><UserRound size={15}/><span>My Profile</span><ChevronRight size={13}/></button>
        <button role="menuitem" onClick={() => navigate('Settings', 'Security')}><Settings2 size={15}/><span>Account Settings</span><ChevronRight size={13}/></button>
        <button role="menuitem" onClick={() => navigate('Settings', 'Workspace')}><Users size={15}/><span>Workspace Settings</span><ChevronRight size={13}/></button>
        <button role="menuitem" onClick={() => navigate('Billing')}><CreditCard size={15}/><span>Subscription &amp; Billing</span><ChevronRight size={13}/></button>
        <button role="menuitem" onClick={() => navigate('Billing')}><Wallet size={15}/><span>Usage &amp; Limits</span><ChevronRight size={13}/></button>
        <button role="menuitem" onClick={() => { setOpen(false); onHelp(); }}><CircleHelp size={15}/><span>Help &amp; Support</span><ChevronRight size={13}/></button>
        <div className="profile-menu-divider" />
        <button className="profile-menu-signout" role="menuitem" onClick={signOut}><LogOut size={15}/><span>Sign out</span></button>
      </motion.div>}
    </AnimatePresence>
  </div>;
}
