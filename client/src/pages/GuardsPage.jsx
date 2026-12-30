import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const EMPTY_GUARD_DRAFT = {
  guardCode: '',
  name: '',
  phone: '',
  locality: '',
  armedLicenceNo: '',
  armedLicenceExpiry: '',
};

export function GuardsPage({ user }) {
  const isOwner = user.role === 'OWNER';
  const [guards, setGuards] = useState([]);
  const [sites, setSites] = useState([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState(EMPTY_GUARD_DRAFT);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [warnings, setWarnings] = useState([]);

  const [eligTarget, setEligTarget] = useState(null);
  const [eligForm, setEligForm] = useState({
    siteId: '',
    isEligible: true,
    isBanned: false,
    banReason: '',
  });
  const [eligError, setEligError] = useState('');

  const fetchGuardsAndSites = useCallback(async () => {
    if (!isOwner) return { guards: [], sites: [] };
    const q = includeInactive ? '?includeInactive=true' : '';
    const [gData, sData] = await Promise.all([
      apiRequest(`/api/guards${q}`),
      apiRequest('/api/sites'),
    ]);
    return { guards: gData.guards || [], sites: sData.sites || [] };
  }, [isOwner, includeInactive]);

  const loadData = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetchGuardsAndSites();
      setGuards(res.guards);
      setSites(res.sites);
    } catch (err) {
      setLoadError(err.message || 'Could not load guards');
    } finally {
      setLoading(false);
    }
  }, [isOwner, fetchGuardsAndSites]);

  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    fetchGuardsAndSites()
      .then((res) => {
        if (!active) return;
        setGuards(res.guards);
        setSites(res.sites);
        setLoadError('');
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || 'Could not load guards');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOwner, fetchGuardsAndSites]);

  if (!isOwner) {
    return (
      <section className="card">
        <h2>Guards</h2>
        <div className="alert alert-error" role="alert">
          Only agency owners can manage guards and site eligibility.
        </div>
      </section>
    );
  }

  function startEdit(guard) {
    setEditingId(guard.id);
    setDraft({
      guardCode: guard.guardCode,
      name: guard.name,
      phone: guard.phone,
      locality: guard.locality || '',
      armedLicenceNo: guard.armedLicenceNo || '',
      armedLicenceExpiry: guard.armedLicenceExpiry || '',
    });
    setSaveError('');
    setSaveSuccess('');
    setWarnings([]);
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft(EMPTY_GUARD_DRAFT);
    setSaveError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    setSaveSuccess('');
    setWarnings([]);
    const payload = {
      guardCode: draft.guardCode,
      name: draft.name,
      phone: draft.phone,
      locality: draft.locality,
      armedLicenceNo: draft.armedLicenceNo || null,
      armedLicenceExpiry: draft.armedLicenceExpiry || null,
    };
    try {
      const res = editingId
        ? await apiRequest(`/api/guards/${editingId}`, {
            method: 'PATCH',
            body: payload,
          })
        : await apiRequest('/api/guards', {
            method: 'POST',
            body: payload,
          });
      setSaveSuccess(editingId ? 'Guard updated' : 'Guard added');
      setWarnings(res.warnings || []);
      setEditingId(null);
      setDraft(EMPTY_GUARD_DRAFT);
      await loadData();
    } catch (err) {
      const detailText = err.details?.length
        ? `: ${err.details.map((d) => d.message).join('; ')}`
        : '';
      setSaveError(`${err.message}${detailText}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(guardId) {
    setSaveError('');
    setSaveSuccess('');
    try {
      await apiRequest(`/api/guards/${guardId}/deactivate`, { method: 'POST' });
      setSaveSuccess('Guard deactivated (history retained)');
      await loadData();
    } catch (err) {
      setSaveError(err.message || 'Could not deactivate guard');
    }
  }

  function openEligibility(guard) {
    const defaultSiteId = sites[0]?.id || '';
    const existing = guard.eligibility?.find((e) => e.siteId === defaultSiteId);
    setEligTarget(guard);
    setEligForm({
      siteId: defaultSiteId,
      isEligible: existing ? existing.isEligible : true,
      isBanned: existing ? existing.isBanned : false,
      banReason: existing ? existing.banReason : '',
    });
    setEligError('');
  }

  async function handleSaveEligibility(e) {
    e.preventDefault();
    if (!eligTarget || !eligForm.siteId) return;
    setEligError('');
    try {
      await apiRequest(
        `/api/guards/${eligTarget.id}/eligibility/${eligForm.siteId}`,
        {
          method: 'PUT',
          body: {
            isEligible: eligForm.isEligible,
            isBanned: eligForm.isBanned,
            banReason: eligForm.banReason,
          },
        }
      );
      setEligTarget(null);
      setSaveSuccess('Site eligibility updated');
      await loadData();
    } catch (err) {
      setEligError(err.message || 'Could not save eligibility');
    }
  }

  return (
    <div className="stack-lg">
      <section className="card">
        <h2>{editingId ? 'Edit Guard' : 'Add Guard'}</h2>

        {saveError && (
          <div className="alert alert-error" role="alert">
            {saveError}
          </div>
        )}
        {saveSuccess && (
          <div className="alert alert-ok" role="status">
            {saveSuccess}
          </div>
        )}
        {warnings.length > 0 && (
          <div className="alert alert-warn" role="status">
            {warnings.join(' | ')}
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack-form">
          <div className="form-grid">
            <label className="field">
              <span>Guard Code *</span>
              <input
                type="text"
                required
                value={draft.guardCode}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, guardCode: e.target.value }))
                }
                placeholder="G-105"
              />
            </label>
            <label className="field">
              <span>Full Name *</span>
              <input
                type="text"
                required
                value={draft.name}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, name: e.target.value }))
                }
                placeholder="Arjun Yadav"
              />
            </label>
            <label className="field">
              <span>Indian Mobile (Shared OK) *</span>
              <input
                type="tel"
                required
                value={draft.phone}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, phone: e.target.value }))
                }
                placeholder="9876543210"
              />
            </label>
            <label className="field">
              <span>Locality</span>
              <input
                type="text"
                value={draft.locality}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, locality: e.target.value }))
                }
                placeholder="Kalkaji"
              />
            </label>
            <label className="field">
              <span>Armed Licence No</span>
              <input
                type="text"
                value={draft.armedLicenceNo}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, armedLicenceNo: e.target.value }))
                }
                placeholder="Optional"
              />
            </label>
            <label className="field">
              <span>Armed Licence Expiry</span>
              <input
                type="date"
                value={draft.armedLicenceExpiry}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    armedLicenceExpiry: e.target.value,
                  }))
                }
              />
            </label>
          </div>

          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Guard'}
            </button>
            {editingId && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={cancelEdit}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      {eligTarget && (
        <section className="card">
          <h3>
            Site Eligibility / Ban: {eligTarget.guardCode} ({eligTarget.name})
          </h3>
          {eligError && (
            <div className="alert alert-error" role="alert">
              {eligError}
            </div>
          )}
          <form onSubmit={handleSaveEligibility} className="stack-form">
            <label className="field">
              <span>Site</span>
              <select
                value={eligForm.siteId}
                onChange={(e) => {
                  const sid = e.target.value;
                  const existing = eligTarget.eligibility?.find(
                    (el) => el.siteId === sid
                  );
                  setEligForm({
                    siteId: sid,
                    isEligible: existing ? existing.isEligible : true,
                    isBanned: existing ? existing.isBanned : false,
                    banReason: existing ? existing.banReason : '',
                  });
                }}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.siteCode} — {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={eligForm.isEligible && !eligForm.isBanned}
                disabled={eligForm.isBanned}
                onChange={(e) =>
                  setEligForm((f) => ({ ...f, isEligible: e.target.checked }))
                }
              />
              <span>Eligible for shifts at this site</span>
            </label>

            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={eligForm.isBanned}
                onChange={(e) =>
                  setEligForm((f) => ({
                    ...f,
                    isBanned: e.target.checked,
                    isEligible: e.target.checked ? false : f.isEligible,
                  }))
                }
              />
              <span>Client ban active on this site</span>
            </label>

            {eligForm.isBanned && (
              <label className="field">
                <span>Ban Reason</span>
                <input
                  type="text"
                  value={eligForm.banReason}
                  onChange={(e) =>
                    setEligForm((f) => ({ ...f, banReason: e.target.value }))
                  }
                  placeholder="Optional note for owner"
                />
              </label>
            )}

            <div className="btn-row">
              <button type="submit" className="btn btn-primary">
                Save Eligibility
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEligTarget(null)}
              >
                Close
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="card">
        <div className="section-header">
          <h2>Guard Roster</h2>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
            <span>Show inactive history</span>
          </label>
        </div>

        {loading && <p className="muted">Loading guards...</p>}

        {!loading && loadError && (
          <div className="alert alert-error" role="alert">
            <p>{loadError}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadData}
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !loadError && guards.length === 0 && (
          <p className="muted">No guards found for this filter.</p>
        )}

        {!loading && !loadError && guards.length > 0 && (
          <div className="list-stack">
            {guards.map((g) => (
              <article key={g.id} className="item-card">
                <div className="item-main">
                  <div className="item-title">
                    <strong>{g.guardCode}</strong> — {g.name}
                  </div>
                  <div className="muted small">
                    {g.phone}
                    {g.locality ? ` • ${g.locality}` : ''}
                    {g.armedLicenceExpiry
                      ? ` • Armed exp: ${g.armedLicenceExpiry}`
                      : ''}
                  </div>
                  <div className="badge-row">
                    <span
                      className={`badge ${g.isActive ? 'badge-ok' : 'badge-muted'}`}
                    >
                      {g.isActive ? 'Active' : 'Inactive'}
                    </span>
                    {g.eligibility?.map((el) => (
                      <span
                        key={el.siteId}
                        className={`badge ${
                          el.isBanned
                            ? 'badge-danger'
                            : el.isEligible
                              ? 'badge-ok'
                              : 'badge-muted'
                        }`}
                      >
                        {el.siteCode}:{' '}
                        {el.isBanned
                          ? 'Banned'
                          : el.isEligible
                            ? 'Eligible'
                            : 'Ineligible'}
                      </span>
                    ))}
                  </div>
                </div>
                {g.isActive && (
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => startEdit(g)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => openEligibility(g)}
                      disabled={sites.length === 0}
                    >
                      Eligibility / Ban
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDeactivate(g.id)}
                    >
                      Deactivate
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
