'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Check, CreditCard, LoaderCircle, Sparkles } from 'lucide-react';
import { api, ApiError } from '../lib/api';

type Plan = { id: string; name: string; price: number | null; currency: string; interval: string; repositoryLimit: number | null; aiQueryLimit: number | null; seatLimit: number | null; features: string[]; customPricing: boolean; checkoutAvailable: boolean };
type Subscription = { plan: Plan; status: string; billingEnabled: boolean; hasStripeCustomer: boolean; nextBillingDate: string | null; cancelAtPeriodEnd: boolean; paymentMethod: string | null; invoices: unknown[]; message: string };
const currency = (amount: number | null, code: string) => amount == null ? 'Custom' : new Intl.NumberFormat(undefined, { style: 'currency', currency: code || 'USD', maximumFractionDigits: 0 }).format(amount);

export function BillingView() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let active = true;
    const billingResult = new URLSearchParams(window.location.search).get('billing');
    if (billingResult === 'success') setNotice('Checkout completed. Stripe is confirming your subscription; refresh billing status in a few seconds if your plan has not updated yet.');
    if (billingResult === 'canceled') setNotice('Checkout was canceled. No subscription was started.');
    async function loadBilling() {
      try {
        const sessionId = new URLSearchParams(window.location.search).get('session_id');
        if (billingResult === 'success') {
          setBusy('sync');
          const synced = await api<{ found: boolean }>('/billing/sync', { method: 'POST', body: JSON.stringify({ sessionId }) });
          if (active) setNotice(synced.found ? 'Your Stripe subscription is active and synced to this workspace.' : 'No completed subscription was found for this account yet. Use Refresh plan status to check again.');
        }
        const [available, current] = await Promise.all([api<Plan[]>('/billing/plans'), api<Subscription>('/billing/subscription')]);
        if (active) { setPlans(available); setSubscription(current); }
      } catch (exception) {
        if (active) setError(exception instanceof ApiError ? exception.message : 'Could not load billing information.');
        try {
          const [available, current] = await Promise.all([api<Plan[]>('/billing/plans'), api<Subscription>('/billing/subscription')]);
          if (active) { setPlans(available); setSubscription(current); }
        } catch { /* Keep the primary load error visible. */ }
      } finally { if (active) { setLoading(false); setBusy(''); } }
    }
    void loadBilling();
    return () => { active = false; };
  }, [reloadKey]);

  async function checkout(plan: Plan) {
    setError(''); setBusy(plan.id);
    try {
      const result = await api<{ checkoutUrl?: string; url?: string }>('/billing/checkout', { method: 'POST', body: JSON.stringify({ planId: plan.id }) });
      const destination = result.checkoutUrl ?? result.url;
      if (!destination) throw new Error('The billing provider did not return a checkout URL. No payment was started.');
      window.location.assign(destination);
    } catch (exception) { setError(exception instanceof Error ? exception.message : 'Checkout is unavailable. No payment was started.'); }
    finally { setBusy(''); }
  }
  async function openPortal() {
    setError(''); setBusy('portal');
    try {
      const result = await api<{ url?: string }>('/billing/portal', { method: 'POST' });
      if (!result.url) throw new Error('The billing provider did not return a portal URL.');
      window.location.assign(result.url);
    } catch (exception) { setError(exception instanceof Error ? exception.message : 'The billing portal is unavailable.'); }
    finally { setBusy(''); }
  }
  async function refreshFromStripe() {
    setError(''); setBusy('sync');
    try {
      const result = await api<{ found: boolean }>('/billing/sync', { method: 'POST', body: JSON.stringify({}) });
      setNotice(result.found ? 'Plan and renewal details refreshed from Stripe.' : 'No completed paid subscription is linked to this account.');
      setLoading(true); setReloadKey(value => value + 1);
    } catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not refresh subscription status.'); }
    finally { setBusy(''); }
  }

  if (loading) return <div className="panel billing-load" role="status"><LoaderCircle className="workspace-spin" size={17}/> Loading subscription and plan information…</div>;
  if (!subscription) return <div className="panel billing-load"><p className="inline-error" role="alert">{error || 'Billing information is unavailable.'}</p></div>;
  const currentPlanId = subscription.plan.id.toLowerCase();
  return <>
    {notice && <div className="billing-config-note" role="status"><CreditCard size={15}/><span>{notice}</span><button className="button button-secondary" onClick={() => { setLoading(true); setError(''); setReloadKey(value => value + 1); }}>Refresh status</button></div>}
    <section className="billing-current panel"><div className="plan-badge">CURRENT PLAN</div><div><h3>{subscription.plan.name} plan <span className="current-tag">{subscription.status}</span></h3><p>{subscription.message}</p><p>{subscription.cancelAtPeriodEnd ? 'Access ends:' : 'Renews:'} {subscription.nextBillingDate ? new Date(subscription.nextBillingDate).toLocaleDateString() : 'No paid renewal scheduled'}</p></div><div className="billing-spend"><b>{currency(subscription.plan.price, subscription.plan.currency)}</b><span>{subscription.plan.price == null ? 'custom pricing' : `/ ${subscription.plan.interval}`}</span></div><button className="button button-secondary" disabled={!subscription.billingEnabled || !subscription.hasStripeCustomer || busy === 'portal'} onClick={openPortal}>{busy === 'portal' ? 'Opening…' : 'Manage billing'}</button><button className="button button-secondary" disabled={!subscription.billingEnabled || busy === 'sync'} onClick={() => void refreshFromStripe()}>{busy === 'sync' ? 'Refreshing…' : 'Refresh plan status'}</button></section>
    {!subscription.billingEnabled && <div className="billing-config-note" role="status"><CreditCard size={15}/><span>Stripe keys and webhook signing secret are not configured. Plan details remain available, but checkout, invoices, payment methods, renewal, and cancellation are unavailable. No paid plan or payment is simulated.</span></div>}
    {error && <div className="inline-error billing-error" role="alert">{error}</div>}
    <div className="pricing-grid">{plans.map(plan => {
      const current = plan.id.toLowerCase() === currentPlanId;
      return <article className={`panel price-card ${plan.id.toLowerCase() === 'pro' ? 'price-featured' : ''}`} key={plan.id}>
        {plan.id.toLowerCase() === 'pro' && <div className="popular-label"><Sparkles size={11}/> POPULAR</div>}
        <div className="price-name">{plan.name}</div><div className="price-amount">{currency(plan.price, plan.currency)}<small>{plan.price != null ? `/ ${plan.interval}` : ''}</small></div>
        <p>{plan.customPricing ? 'Custom limits and integrations for your organization.' : `${plan.repositoryLimit == null ? 'Unlimited' : plan.repositoryLimit} repositories · ${plan.aiQueryLimit == null ? 'Custom' : plan.aiQueryLimit.toLocaleString()} AI queries / month`}</p>
        <button className={current ? 'button button-secondary' : 'button button-primary'} disabled={current || !subscription.billingEnabled || !plan.checkoutAvailable || busy === plan.id} onClick={() => void checkout(plan)}>{current ? 'Current plan' : !subscription.billingEnabled || !plan.checkoutAvailable ? 'Configure Stripe price to continue' : busy === plan.id ? 'Preparing checkout…' : 'Continue to checkout'} {!current && subscription.billingEnabled && plan.checkoutAvailable && <ArrowRight size={14}/>}</button>
        <div className="price-features">{plan.features.map(feature => <span key={feature}><i><Check size={9}/></i>{feature}</span>)}</div>
      </article>;
    })}</div>
    <section className="billing-history panel"><div className="panel-heading"><div><h3>Billing history</h3><p>Invoices are available after Stripe billing is configured.</p></div></div>{subscription.invoices.length ? <div className="empty-state">Invoice records are not yet available.</div> : <div className="empty-state">No invoices for this subscription.</div>}</section>
  </>;
}
