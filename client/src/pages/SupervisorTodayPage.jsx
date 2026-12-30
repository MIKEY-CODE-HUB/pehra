import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const STATUS_META = {
  AT_RISK: { label: '[!] AT RISK', badgeClass: 'badge-danger' },
  LEAVE_REPORTED: { label: '[!] LEAVE', badgeClass: 'badge-danger' },
  NO_SHOW: { label: '[!] NO SHOW', badgeClass: 'badge-danger' },
  SCHEDULED: { label: '[..] SCHEDULED', badgeClass: 'badge-muted' },
  PROMPTED: { label: '[..] PROMPTED', badgeClass: 'badge-muted' },
  NO_REPLY: { label: '[..] NO REPLY', badgeClass: 'badge-warn' },
  CONFIRMED: { label: '[?] CONFIRMED (WA)', badgeClass: 'badge-warn' },
  ON_SHIFT: { label: '[OK] ON SHIFT', badgeClass: 'badge-ok' },
  CHECKED_OUT: { label: '[OK] CHECKED OUT', badgeClass: 'badge-ok' },
};

const CAN_MARK_PRESENT = new Set([
  'SCHEDULED',
  'PROMPTED',
  'CONFIRMED',
  'NO_REPLY',
  'AT_RISK',
]);

export function SupervisorTodayPage() {
  const [data, setData] = useState(null);
  const [sites, setSites] = useState([]);
  const [siteId, setSiteId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Two-tap confirmation state: tracks assignmentId currently asking Tap 2
  const [confirmingId, setConfirmingId] = useState(null);
  const [pendingRequestId, setPendingRequestId] = useState('');
  const [submittingId, setSubmittingId] = useState(null);
  const [actionError, setActionError] = useState('');

  // Audit viewer per assignment
  const [auditOpenId, setAuditOpenId] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);
  const [auditError, setAuditError] = useState('');

  const fetchToday = useCallback(async () => {
    const query = siteId ? `?siteId=${encodeURIComponent(siteId)}` : '';
    const [todayRes, sitesRes] = await Promise.all([
      apiRequest(`/api/supervisor/today${query}`),
      apiRequest('/api/sites'),
    ]);
    return { todayRes, sitesRes: sitesRes.sites || [] };
  }, [siteId]);

  const loadToday = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetchToday();
      setData(res.todayRes);
      setSites(res.sitesRes);
    } catch (err) {
      setData(null);
      setLoadError(
        err.message ||
          'Could not load shift status — live data unavailable. Do NOT assume 0 At-Risk.'
      );
    } finally {
      setLoading(false);
    }
  }, [fetchToday]);

  useEffect(() => {
    let active = true;
    fetchToday()
      .then((res) => {
        if (!active) return;
        setData(res.todayRes);
        setSites(res.sitesRes);
        setLoadError('');
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setData(null);
        setLoadError(
          err.message ||
            'Could not load shift status — live data unavailable. Do NOT assume 0 At-Risk.'
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchToday]);

  function startMarkPresent(assignmentId) {
    setActionError('');
    setConfirmingId(assignmentId);
    setPendingRequestId(crypto.randomUUID());
  }

  async function submitMarkPresent(assignmentId) {
    const reqId = pendingRequestId || crypto.randomUUID();
    setPendingRequestId(reqId);
    setSubmittingId(assignmentId);
    setActionError('');
    try {
      await apiRequest(`/api/assignments/${assignmentId}/confirm`, {
        method: 'POST',
        headers: { 'X-Request-Id': reqId },
        body: { action: 'PRESENT' },
      });
      setConfirmingId(null);
      setPendingRequestId('');
      await loadToday();
    } catch (err) {
      setActionError(err.message || 'Could not confirm attendance');
    } finally {
      setSubmittingId(null);
    }
  }

  async function toggleAudit(assignmentId) {
    if (auditOpenId === assignmentId) {
      setAuditOpenId(null);
      return;
    }
    setAuditOpenId(assignmentId);
    setAuditEvents([]);
    setAuditError('');
    try {
      const res = await apiRequest(`/api/assignments/${assignmentId}/audit`);
      setAuditEvents(res.events || []);
    } catch (err) {
      setAuditError(err.message || 'Could not load audit trail');
    }
  }

  const counts = data?.counts;
  const slots = data?.slots || [];

  return (
    <div className="stack-lg">
      <section className="card">
        <div className="section-header">
          <div>
            <h2>Today&apos;s Shifts</h2>
            <div className="muted small">
              {data?.date
                ? `IST Date: ${data.date}`
                : 'Asia/Kolkata shift board'}
            </div>
          </div>

          <div className="btn-row">
            <select
              aria-label="Filter by site"
              className="filter-select"
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
            >
              <option value="">All assigned sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.siteCode} — {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadToday}
              disabled={loading}
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="counts-grid" aria-label="Shift status summary">
          <div className="count-pill count-danger">
            <span className="count-label">[!] At-Risk</span>
            <strong>{loadError || !counts ? '--' : counts.atRisk}</strong>
          </div>
          <div className="count-pill count-muted">
            <span className="count-label">[..] Pending</span>
            <strong>{loadError || !counts ? '--' : counts.pending}</strong>
          </div>
          <div className="count-pill count-warn">
            <span className="count-label">[?] Confirmed</span>
            <strong>{loadError || !counts ? '--' : counts.confirmed}</strong>
          </div>
          <div className="count-pill count-ok">
            <span className="count-label">[OK] Present</span>
            <strong>{loadError || !counts ? '--' : counts.present}</strong>
          </div>
        </div>
      </section>

      {actionError && (
        <div className="alert alert-error" role="alert">
          {actionError}
        </div>
      )}

      {loading && (
        <section className="card">
          <p className="muted">Loading today&apos;s shifts...</p>
        </section>
      )}

      {!loading && loadError && (
        <section className="card">
          <div className="alert alert-error" role="alert">
            <p>
              <strong>Live data unavailable:</strong> {loadError}. Do NOT assume
              0 At-Risk.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadToday}
            >
              Retry
            </button>
          </div>
        </section>
      )}

      {!loading && !loadError && slots.length === 0 && (
        <section className="card">
          <p className="muted">
            No shifts scheduled for your assigned sites today.
          </p>
        </section>
      )}

      {!loading && !loadError && slots.length > 0 && (
        <div className="list-stack">
          {slots.map((slot) => {
            const meta = STATUS_META[slot.assignmentStatus] || {
              label: slot.assignmentStatus,
              badgeClass: 'badge-muted',
            };
            const canConfirm = CAN_MARK_PRESENT.has(slot.assignmentStatus);
            const isAtRiskCard = slot.category === 'atRisk';

            return (
              <article
                key={slot.assignmentId}
                className={`card shift-card ${isAtRiskCard ? 'shift-card-risk' : ''}`}
              >
                <div className="shift-card-top">
                  <div>
                    <div className="item-title">
                      <strong>{slot.guard.name}</strong> ({slot.guard.guardCode}
                      )
                    </div>
                    <div className="muted small">
                      {slot.siteCode} — {slot.siteName} ({slot.slotLabel})
                    </div>
                    <div className="muted small">
                      {slot.startTimeIst}–{slot.endTimeIst} IST
                      {slot.crossesMidnight ? ' (Crosses midnight)' : ''}
                    </div>
                  </div>
                  <div className="badge-row">
                    <span className={`badge ${meta.badgeClass}`}>
                      {meta.label}
                    </span>
                    <span className="badge badge-muted">
                      Verification: {slot.verification}
                    </span>
                  </div>
                </div>

                <div className="btn-row">
                  <a
                    className="btn btn-secondary"
                    href={`tel:${slot.guard.phone}`}
                  >
                    Call
                  </a>

                  {canConfirm && confirmingId !== slot.assignmentId && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => startMarkPresent(slot.assignmentId)}
                    >
                      Mark present
                    </button>
                  )}

                  {canConfirm && confirmingId === slot.assignmentId && (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={submittingId === slot.assignmentId}
                        onClick={() => submitMarkPresent(slot.assignmentId)}
                      >
                        {submittingId === slot.assignmentId
                          ? 'Saving...'
                          : 'Confirm Present'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={submittingId === slot.assignmentId}
                        onClick={() => setConfirmingId(null)}
                      >
                        Cancel
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => toggleAudit(slot.assignmentId)}
                  >
                    {auditOpenId === slot.assignmentId ? 'Hide Audit' : 'Audit'}
                  </button>
                </div>

                {auditOpenId === slot.assignmentId && (
                  <div className="audit-box">
                    {auditError && <p className="small">{auditError}</p>}
                    {!auditError && auditEvents.length === 0 && (
                      <p className="muted small">
                        No audit events recorded yet.
                      </p>
                    )}
                    {auditEvents.map((ev) => (
                      <div key={ev.id} className="small">
                        <strong>{ev.event_type}</strong>: {ev.old_state} →{' '}
                        {ev.new_state} ({ev.actor_type}) — {ev.reason}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
