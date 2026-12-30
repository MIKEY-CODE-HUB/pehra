import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const EMPTY_SITE_DRAFT = {
  siteCode: '',
  name: '',
  address: '',
  requiresArmedLicence: false,
};

export function SitesPage({ user }) {
  const isOwner = user.role === 'OWNER';
  const [sites, setSites] = useState([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState(EMPTY_SITE_DRAFT);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  const fetchSites = useCallback(async () => {
    const query = isOwner && includeInactive ? '?includeInactive=true' : '';
    const data = await apiRequest(`/api/sites${query}`);
    return data.sites || [];
  }, [isOwner, includeInactive]);

  const loadSites = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const rows = await fetchSites();
      setSites(rows);
    } catch (err) {
      setLoadError(err.message || 'Could not load sites');
    } finally {
      setLoading(false);
    }
  }, [fetchSites]);

  useEffect(() => {
    let active = true;
    fetchSites()
      .then((rows) => {
        if (!active) return;
        setSites(rows);
        setLoadError('');
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || 'Could not load sites');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchSites]);

  function startEdit(site) {
    setEditingId(site.id);
    setDraft({
      siteCode: site.siteCode,
      name: site.name,
      address: site.address || '',
      requiresArmedLicence: Boolean(site.requiresArmedLicence),
    });
    setSaveError('');
    setSaveSuccess('');
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft(EMPTY_SITE_DRAFT);
    setSaveError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    setSaveSuccess('');
    try {
      if (editingId) {
        await apiRequest(`/api/sites/${editingId}`, {
          method: 'PATCH',
          body: draft,
        });
        setSaveSuccess('Site updated');
      } else {
        await apiRequest('/api/sites', {
          method: 'POST',
          body: draft,
        });
        setSaveSuccess('Site created');
      }
      setEditingId(null);
      setDraft(EMPTY_SITE_DRAFT);
      await loadSites();
    } catch (err) {
      // Keep draft intact on failure so the user does not retype inputs.
      const detailText = err.details?.length
        ? `: ${err.details.map((d) => d.message).join('; ')}`
        : '';
      setSaveError(`${err.message}${detailText}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(siteId) {
    setSaveError('');
    setSaveSuccess('');
    try {
      await apiRequest(`/api/sites/${siteId}/deactivate`, { method: 'POST' });
      setSaveSuccess('Site deactivated (history preserved)');
      await loadSites();
    } catch (err) {
      setSaveError(err.message || 'Could not deactivate site');
    }
  }

  return (
    <div className="stack-lg">
      {isOwner && (
        <section className="card">
          <h2>{editingId ? 'Edit Site' : 'Add Site'}</h2>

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

          <form onSubmit={handleSubmit} className="stack-form">
            <div className="form-grid">
              <label className="field">
                <span>Site Code *</span>
                <input
                  type="text"
                  required
                  value={draft.siteCode}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, siteCode: e.target.value }))
                  }
                  placeholder="SITE-03"
                />
              </label>

              <label className="field">
                <span>Site Name *</span>
                <input
                  type="text"
                  required
                  value={draft.name}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, name: e.target.value }))
                  }
                  placeholder="North Gate Warehouse"
                />
              </label>
            </div>

            <label className="field">
              <span>Address / Locality</span>
              <input
                type="text"
                value={draft.address}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, address: e.target.value }))
                }
                placeholder="Okhla Phase 2"
              />
            </label>

            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={draft.requiresArmedLicence}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    requiresArmedLicence: e.target.checked,
                  }))
                }
              />
              <span>Requires valid armed guard licence</span>
            </label>

            <div className="btn-row">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving}
              >
                {saving
                  ? 'Saving...'
                  : editingId
                    ? 'Save Changes'
                    : 'Create Site'}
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
      )}

      <section className="card">
        <div className="section-header">
          <h2>{isOwner ? 'Agency Sites' : 'My Assigned Sites'}</h2>
          {isOwner && (
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              <span>Show inactive</span>
            </label>
          )}
        </div>

        {loading && <p className="muted">Loading sites...</p>}

        {!loading && loadError && (
          <div className="alert alert-error" role="alert">
            <p>{loadError}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadSites}
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !loadError && sites.length === 0 && (
          <p className="muted">
            {isOwner
              ? 'No sites added yet. Use the form above to add your first site.'
              : 'No sites are currently assigned to your account.'}
          </p>
        )}

        {!loading && !loadError && sites.length > 0 && (
          <div className="list-stack">
            {sites.map((site) => (
              <article key={site.id} className="item-card">
                <div className="item-main">
                  <div className="item-title">
                    <strong>{site.siteCode}</strong> — {site.name}
                  </div>
                  <div className="muted small">
                    {site.address || 'No address saved'}
                  </div>
                  <div className="badge-row">
                    <span
                      className={`badge ${site.isActive ? 'badge-ok' : 'badge-muted'}`}
                    >
                      {site.isActive ? 'Active' : 'Inactive'}
                    </span>
                    {site.requiresArmedLicence && (
                      <span className="badge badge-warn">
                        Armed Licence Req
                      </span>
                    )}
                  </div>
                </div>
                {isOwner && site.isActive && (
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => startEdit(site)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDeactivate(site.id)}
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
