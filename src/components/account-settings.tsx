'use client';

import { useEffect, useState } from 'react';
import { Bell, GitBranch, KeyRound, Layers3, LockKeyhole, ShieldAlert, UserRound } from 'lucide-react';
import { api, ApiError, type ApiUser } from '../lib/api';
import './account-settings.css';

type Section = 'Profile' | 'Security' | 'Workspace' | 'Integrations' | 'API keys' | 'Notifications' | 'Danger zone';
const sections: Section[] = ['Profile', 'Security', 'Workspace', 'Integrations', 'API keys', 'Notifications', 'Danger zone'];
const icons = [UserRound, LockKeyhole, Layers3, GitBranch, KeyRound, Bell, ShieldAlert];
type AccountBilling = { plan: { id: string; name: string }; status: string; billingEnabled: boolean; hasStripeCustomer: boolean; nextBillingDate: string | null; cancelAtPeriodEnd: boolean };

export function AccountSettings({ user, initialSection, onSave, onNotice }: { user: ApiUser | null; initialSection: string; onSave: (name: string) => Promise<void>; onNotice: (message: string) => void }) {
  const [section, setSection] = useState<Section>(sections.includes(initialSection as Section) ? initialSection as Section : 'Profile');
  const [name, setName] = useState(user?.name ?? '');
  const [billing, setBilling] = useState<AccountBilling | null>(null);
  const [billingError, setBillingError] = useState('');
  const [billingLoading, setBillingLoading] = useState(true);
  const [billingBusy, setBillingBusy] = useState(false);
  useEffect(() => { setSection(sections.includes(initialSection as Section) ? initialSection as Section : 'Profile'); }, [initialSection]);
  useEffect(() => { setName(user?.name ?? ''); }, [user?.name]);
  useEffect(() => {
    let active = true;
    async function loadBilling() {
      try {
        let result = await api<AccountBilling>('/billing/subscription');
        if (result.billingEnabled && !result.hasStripeCustomer && result.status === 'free-tier') {
          try {
            await api('/billing/sync', { method: 'POST', body: JSON.stringify({}) });
            result = await api<AccountBilling>('/billing/subscription');
          } catch { /* Keep the current plan visible if Stripe has no matching subscription yet. */ }
        }
        if (active) setBilling(result);
      } catch (exception) {
        if (active) setBillingError(exception instanceof ApiError ? exception.message : 'Could not load plan details.');
      } finally { if (active) setBillingLoading(false); }
    }
    void loadBilling();
    return () => { active = false; };
  }, []);
  async function manageBilling() {
    setBillingBusy(true);
    try {
      const result = await api<{ url?: string }>('/billing/portal', { method: 'POST' });
      if (!result.url) throw new Error('Stripe did not return a customer portal URL.');
      window.location.assign(result.url);
    } catch (exception) {
      onNotice(exception instanceof ApiError ? exception.message : exception instanceof Error ? exception.message : 'Could not open Stripe billing.');
      setBillingBusy(false);
    }
  }
  async function refreshBilling() {
    setBillingBusy(true);
    try {
      const result = await api<{ found: boolean }>('/billing/sync', { method: 'POST', body: JSON.stringify({}) });
      const current = await api<AccountBilling>('/billing/subscription');
      setBilling(current);
      onNotice(result.found ? 'Plan and renewal details refreshed from Stripe.' : 'No active paid subscription was found for this account.');
    } catch (exception) {
      onNotice(exception instanceof ApiError ? exception.message : 'Could not refresh the subscription from Stripe.');
    } finally { setBillingBusy(false); }
  }
  const description: Record<Section, string> = { Profile: 'Manage the profile details attached to your sign-in.', Security: 'Authentication options available to this deployment.', Workspace: 'Workspace administration and roles.', Integrations: 'Connect source control and billing providers.', 'API keys': 'Manage programmatic access to CodeSage.', Notifications: 'Notification preferences for this workspace.', 'Danger zone': 'Account deletion and data export controls.' };
  return <div className="settings-layout"><nav className="settings-nav panel" aria-label="Account settings">{sections.map((item, index) => { const Icon = icons[index]; return <button className={section === item ? 'settings-selected' : ''} key={item} onClick={() => setSection(item)} aria-current={section === item ? 'page' : undefined}><Icon size={15}/>{item}</button>; })}</nav>
    <section className="panel settings-main"><div className="panel-heading"><div><h3>{section} settings</h3><p>{description[section]}</p></div></div>
      {section === 'Profile' && <><div className="settings-avatar-row"><div className="avatar big-avatar">{user?.name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase() || 'U'}</div><button className="button button-secondary" disabled title="Avatar storage has not been configured">Change avatar</button><span>Profile image storage is not configured.</span></div><div className="settings-fields"><label>Full name<input value={name} maxLength={100} onChange={event => setName(event.target.value)} /></label><label>Email address<input value={user?.email ?? ''} readOnly /></label><label>Role<input value={user?.role ?? 'Member'} readOnly /></label></div><div className="settings-save"><button className="button button-primary" disabled={!name.trim() || name.trim() === user?.name} onClick={() => void onSave(name.trim())}>Save changes</button></div><section className="profile-billing"><div className="profile-billing-head"><div><span className="settings-caption">SUBSCRIPTION</span><h4>{billingLoading ? 'Loading plan…' : `${billing?.plan.name ?? 'Plan unavailable'} plan`}</h4></div>{billing && <span className={`profile-plan-status ${['active','trialing'].includes(billing.status) ? 'is-active' : ''}`}>{billing.status.replaceAll('-', ' ')}</span>}</div>{billing && <><div className="profile-billing-meta"><div><span>Renewal / expiry</span><b>{billing.nextBillingDate ? `${billing.cancelAtPeriodEnd ? 'Ends' : 'Renews'} ${new Date(billing.nextBillingDate).toLocaleDateString()}` : 'No paid renewal scheduled'}</b></div><div><span>Plan allowance</span><b>{billing.plan.id === 'team' ? '15 repositories' : billing.plan.id === 'pro' ? '7 repositories' : '3 repositories'}</b></div></div>{billing.cancelAtPeriodEnd && <p className="profile-cancel-note">Cancellation is scheduled at the end of this billing period. You’ll keep access until the date shown above.</p>}<button className="button button-secondary" disabled={!billing.billingEnabled || !billing.hasStripeCustomer || billingBusy} onClick={() => void manageBilling()}>{billingBusy ? 'Opening Stripe…' : 'Manage or cancel subscription'}</button><button className="button button-secondary" disabled={!billing.billingEnabled || billingBusy} onClick={() => void refreshBilling()}>{billingBusy ? 'Refreshing…' : 'Refresh plan status'}</button></>}{!billingLoading && !billing && <p className="profile-billing-error">{billingError || 'Plan details could not be loaded. Refresh the workspace and try again.'}</p>}</section></>}
      {section === 'Security' && <div className="settings-unavailable"><LockKeyhole size={18}/><div><b>Password and session management are not configured</b><p>Sign-in uses short-lived JWT access tokens. This API has no password-change, refresh-token, or server-side session-revocation endpoint yet.</p></div></div>}
      {section === 'Workspace' && <div className="settings-unavailable"><Layers3 size={18}/><div><b>{user?.role ?? 'Member'} access</b><p>Workspace membership, workspace renaming, and role administration require a workspace entity and management permissions. Your current profile is scoped to its own account.</p></div></div>}
      {section === 'Integrations' && <div className="settings-fields"><div className="settings-unavailable"><GitBranch size={18}/><div><b>GitHub / GitLab OAuth</b><p>Public HTTPS clone URLs are available. Private provider authorization requires OAuth app credentials and callback URLs.</p><button className="button button-secondary" onClick={() => onNotice('Configure the GitHub or GitLab OAuth client ID, secret, and callback URL on the API host.')}>View required configuration</button></div></div><div className="settings-unavailable"><LockKeyhole size={18}/><div><b>Stripe billing</b><p>Hosted checkout, subscription management, and signed webhook sync are ready. Add API-host keys and recurring plan Price IDs to enable payments.</p><button className="button button-secondary" onClick={() => onNotice('Set Stripe__SecretKey, Stripe__WebhookSecret, and Stripe__PriceIds__Pro/Team on the API host, then restart the API. See backend/CodeSage.Api/stripe-env.example.')}>View setup instructions</button></div></div></div>}
      {section === 'API keys' && <div className="settings-unavailable"><KeyRound size={18}/><div><b>API key management is not enabled</b><p>Personal API keys require hashed credential storage, scopes, rotation, and revocation endpoints.</p><button className="button button-secondary" disabled>Create API key</button></div></div>}
      {section === 'Notifications' && <div className="settings-unavailable"><Bell size={18}/><div><b>Workspace activity notifications are available</b><p>In-app activity is listed from backend events. Per-user delivery preferences are not stored yet.</p><button className="button button-secondary" onClick={() => onNotice('Use the notification bell to read, mark, and dismiss workspace activity.')}>Notification controls</button></div></div>}
      {section === 'Danger zone' && <div className="settings-unavailable settings-danger"><ShieldAlert size={18}/><div><b>Account deletion is not enabled</b><p>There is no deletion flow or data-export recovery process configured. Contact your workspace administrator before removing account data.</p><button className="button button-secondary" disabled>Delete account</button></div></div>}
    </section></div>;
}
