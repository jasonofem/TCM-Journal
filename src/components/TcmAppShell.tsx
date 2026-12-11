'use client';

import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  ComputedTrade,
  FirmOverviewResponse,
  FirmTraderSummary,
  ImportBatchRecord,
  JournalAccount,
  TradeRecord,
  UserProfile,
} from '@/lib/types';
import AdminCommandView from './AdminCommandView';
import AnalyticsView from './AnalyticsView';
import AutoImportPanel from './AutoImportPanel';
import DashboardView from './DashboardView';
import LoginBoard from './LoginBoard';
import Navbar, { AppTab } from './Navbar';
import SettingsSyncView from './SettingsSyncView';
import TradeLogView from './TradeLogView';
import { TradeFormModal, TradeInspectorDrawer } from './TradeModal';

interface TcmAppShellProps {
  initialUser: UserProfile | null;
  initialDbMode: 'postgres' | 'local_sqlite' | 'unconfigured_vercel';
  initialHasUsers: boolean;
  initialHasAdmin: boolean;
}

export default function TcmAppShell({
  initialUser,
  initialDbMode,
  initialHasUsers,
  initialHasAdmin,
}: TcmAppShellProps) {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(initialUser);
  const [inspectedUser, setInspectedUser] = useState<UserProfile | null>(initialUser);
  const [activeTab, setActiveTab] = useState<AppTab>(
    initialUser?.role === 'admin' ? 'firm' : 'dashboard'
  );

  const [dbMode] = useState(initialDbMode);
  const [hasUsers, setHasUsers] = useState(initialHasUsers);
  const [hasAdmin, setHasAdmin] = useState(initialHasAdmin);

  const [accounts, setAccounts] = useState<Omit<JournalAccount, 'apiToken'>[]>([]);
  const [loadingDesk, setLoadingDesk] = useState(false);
  const [deskError, setDeskError] = useState('');
  const [addingAccount, setAddingAccount] = useState(false);
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountCapital, setNewAccountCapital] = useState('10000');
  const [newAccountNumber, setNewAccountNumber] = useState('');
  const requestSeq = useRef(0);
  const [rawTrades, setRawTrades] = useState<TradeRecord[]>([]);
  const [batches, setBatches] = useState<ImportBatchRecord[]>([]);
  const [firmOverview, setFirmOverview] = useState<FirmOverviewResponse | null>(null);
  const [loadingFirm, setLoadingFirm] = useState(false);

  const [showOrderModal, setShowOrderModal] = useState(false);
  const [editingTrade, setEditingTrade] = useState<ComputedTrade | null>(null);
  const [inspectingTrade, setInspectingTrade] = useState<{
    trade: ComputedTrade;
    ownerCurrency: string;
  } | null>(null);

  const fetchDeskData = useCallback(async (targetTraderId: string, accountId?: string) => {
    const seq = ++requestSeq.current;
    setLoadingDesk(true);
    setDeskError('');
    try {
      const params = new URLSearchParams({ traderId: targetTraderId });
      if (accountId) params.set('accountId', accountId);
      const res = await fetch(`/api/trades?${params}`, { cache: 'no-store' });
      const data = await res.json();
      if (seq !== requestSeq.current) return;
      if (!res.ok) { setDeskError(data.error || 'Could not load account.'); return; }
      setInspectedUser(data.targetUser);
      setAccounts(data.accounts || []);
      setRawTrades(data.trades || []);
      setBatches(data.batches || []);
    } catch {
      if (seq === requestSeq.current) setDeskError('Could not load account. Please try again.');
    } finally {
      if (seq === requestSeq.current) setLoadingDesk(false);
    }
  }, []);

  const fetchFirmOverview = useCallback(async () => {
    setLoadingFirm(true);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as FirmOverviewResponse;
        setFirmOverview(data);
      }
    } finally {
      setLoadingFirm(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!currentUser) return;
    const target = inspectedUser || currentUser;
    await fetchDeskData(target.traderId, target.journalAccountId);
    if (currentUser.role === 'admin') {
      await fetchFirmOverview();
    }
  }, [currentUser, inspectedUser, fetchDeskData, fetchFirmOverview]);

  useEffect(() => {
    if (!currentUser) return;
    const targetId = inspectedUser?.traderId || currentUser.traderId;
    fetchDeskData(targetId);
    if (currentUser.role === 'admin') {
      fetchFirmOverview();
    }
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleAuthenticated(user: UserProfile) {
    setCurrentUser(user);
    setInspectedUser(user);
    setHasUsers(true);
    if (user.role === 'admin') setHasAdmin(true);
    setActiveTab(user.role === 'admin' ? 'firm' : 'dashboard');
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setCurrentUser(null);
    setInspectedUser(null);
    setRawTrades([]);
    setBatches([]);
    setFirmOverview(null);
    setAccounts([]);
    requestSeq.current++;
  }

  async function handleDeleteTrade(id: string) {
    const res = await fetch(`/api/trades/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await refreshAll();
    }
  }

  function handleInspectTrader(
    target: FirmTraderSummary['user'],
    goToTab: 'dashboard' | 'import' | 'trades' = 'dashboard'
  ) {
    setAddingAccount(false);
    setShowOrderModal(false); setInspectingTrade(null); setEditingTrade(null);
    setRawTrades([]);
    setAccounts([]);
    setInspectedUser({ ...target, apiToken: '' });
    fetchDeskData(target.traderId);
    setActiveTab(goToTab);
  }

  function handleReturnToOwnDesk() {
    if (!currentUser) return;
    setAddingAccount(false);
    setShowOrderModal(false); setInspectingTrade(null); setEditingTrade(null);
    setRawTrades([]);
    setAccounts([]);
    setInspectedUser(currentUser);
    fetchDeskData(currentUser.traderId);
    setActiveTab('dashboard');
  }

  function handleExportExcel() {
    if (!inspectedUser) return;
    window.location.href = `/api/export/excel?traderId=${encodeURIComponent(inspectedUser.traderId)}&accountId=${encodeURIComponent(inspectedUser.journalAccountId || inspectedUser.id)}`;
  }


  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectedUser) return;
    setDeskError('');
    try {
      const res = await fetch('/api/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetTraderId: inspectedUser.traderId, accountName: newAccountName,
          initialCapital: Number(newAccountCapital), accountNumber: newAccountNumber }) });
      const data = await res.json();
      if (!res.ok) { setDeskError(data.error || 'Could not create account.'); return; }
      setAddingAccount(false); setNewAccountName(''); setNewAccountNumber('');
      await fetchDeskData(inspectedUser.traderId, data.account.id);
    } catch { setDeskError('Could not create account.'); }
  }

  if (!currentUser || !inspectedUser) {
    return (
      <LoginBoard
        dbMode={dbMode}
        hasUsers={hasUsers}
        hasAdmin={hasAdmin}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#08090c] text-[#f3f1ec] flex flex-col">
      <Navbar
        currentUser={currentUser}
        inspectedUser={inspectedUser}
        activeTab={activeTab}
        onChangeTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'firm' && currentUser.role === 'admin') {
            fetchFirmOverview();
          }
        }}
        onReturnToOwnDesk={handleReturnToOwnDesk}
        onOpenNewTrade={() => {
          setEditingTrade(null);
          setShowOrderModal(true);
        }}
        onExportExcel={handleExportExcel}
        onLogout={handleLogout}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab !== 'firm' && <div className="mb-6 rounded-2xl border border-[#30303b] bg-[#101218] p-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex-1 min-w-[200px] text-xs text-[#a7aab5]">{inspectedUser.traderId} · Trading account
              <select aria-label="Trading account" disabled={loadingDesk || !accounts.length} value={inspectedUser.journalAccountId || inspectedUser.id}
                onChange={e => { setAddingAccount(false); setShowOrderModal(false); setInspectingTrade(null); setEditingTrade(null); fetchDeskData(inspectedUser.traderId, e.target.value); }}
                className="mt-1 block w-full rounded-lg border border-[#343947] bg-[#090b10] px-3 py-2 text-sm text-white">
                {accounts.map(a => <option key={a.id} value={a.id}>{a.accountName}{a.accountNumber ? ` · ${a.accountNumber}` : ''}</option>)}
              </select>
            </label>
            <button type="button" disabled={loadingDesk} onClick={() => setAddingAccount(!addingAccount)} className="rounded-lg bg-[#c8a55b] px-4 py-2 text-sm font-semibold text-black">{addingAccount ? 'Cancel' : '+ Add account'}</button>
          </div>
          <p className="mt-2 text-xs text-[#8d94a5]">Each account has its own trades, starting balance and MT5 sync token. Switch accounts to view their records.</p>
          {addingAccount && <form onSubmit={handleAddAccount} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="text-xs text-[#a7aab5]">Account name<input required maxLength={100} value={newAccountName} onChange={e => setNewAccountName(e.target.value)} placeholder="e.g. Demo, Phase 1, Funded" className="mt-1 block rounded-lg border border-[#343947] bg-[#090b10] px-3 py-2 text-sm text-white" /></label>
            <label className="text-xs text-[#a7aab5]">Starting balance<input required type="number" min="0.01" step="any" value={newAccountCapital} onChange={e => setNewAccountCapital(e.target.value)} className="mt-1 block w-36 rounded-lg border border-[#343947] bg-[#090b10] px-3 py-2 text-sm text-white" /></label>
            <label className="text-xs text-[#a7aab5]">Broker account # (optional)<input value={newAccountNumber} onChange={e => setNewAccountNumber(e.target.value)} className="mt-1 block rounded-lg border border-[#343947] bg-[#090b10] px-3 py-2 text-sm text-white" /></label>
            <button className="rounded-lg bg-[#c8a55b] px-4 py-2 text-sm font-semibold text-black">Create account</button>
          </form>}
        </div>}
        {deskError && <div role="alert" className="mb-4 text-sm text-rose-300">{deskError}</div>}
        {loadingDesk && activeTab !== 'firm' && <p className="text-sm text-[#a7aab5]">Loading account…</p>}
        {!loadingDesk && !deskError && <>
        {activeTab === 'firm' && currentUser.role === 'admin' && (
          <AdminCommandView
            overview={firmOverview}
            loading={loadingFirm}
            onRefresh={fetchFirmOverview}
            onInspectTrader={handleInspectTrader}
            onSelectFirmTrade={(trade, owner) =>
              setInspectingTrade({ trade, ownerCurrency: owner.currency })
            }
          />
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            user={inspectedUser}
            rawTrades={rawTrades}
            onGoToImport={() => setActiveTab('import')}
            onSelectTrade={(t) =>
              setInspectingTrade({ trade: t, ownerCurrency: inspectedUser.currency })
            }
          />
        )}

        {activeTab === 'import' && (
          <AutoImportPanel key={inspectedUser.journalAccountId}
            targetUser={inspectedUser}
            batches={batches}
            onCommitted={refreshAll}
          />
        )}

        {activeTab === 'trades' && (
          <TradeLogView
            user={inspectedUser}
            rawTrades={rawTrades}
            onSelectTrade={(t) =>
              setInspectingTrade({ trade: t, ownerCurrency: inspectedUser.currency })
            }
            onEditTrade={(t) => {
              setEditingTrade(t);
              setShowOrderModal(true);
            }}
            onDeleteTrade={handleDeleteTrade}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView user={inspectedUser} rawTrades={rawTrades} />
        )}

        {activeTab === 'settings' && (
          <SettingsSyncView key={inspectedUser.journalAccountId}
            currentUser={currentUser}
            targetUser={inspectedUser}
            onUpdated={async () => {
              await refreshAll();
              if (inspectedUser.id === currentUser.id) {
                const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
                if (meRes.ok) {
                  const d = await meRes.json();
                  if (d.user) setCurrentUser(d.user);
                }
              }
            }}
          />
        )}
        </>}
      </main>

      {showOrderModal && !loadingDesk && (
        <TradeFormModal
          initialTrade={editingTrade}
          targetUser={inspectedUser}
          onClose={() => {
            setShowOrderModal(false);
            setEditingTrade(null);
          }}
          onSaved={refreshAll}
        />
      )}

      {inspectingTrade && (
        <TradeInspectorDrawer
          trade={inspectingTrade.trade}
          currency={inspectingTrade.ownerCurrency}
          isAdmin={currentUser.role === 'admin'}
          onClose={() => setInspectingTrade(null)}
          onEdit={(t) => {
            setInspectingTrade(null);
            setEditingTrade(t);
            setShowOrderModal(true);
          }}
          onDelete={handleDeleteTrade}
          onRefresh={refreshAll}
        />
      )}
    </div>
  );
}
