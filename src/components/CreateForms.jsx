// The forms that create an organization or a project. Used in dialogs (Add project, Add organization on
// Today, My tasks and All Tasks), on Me, on Get started, and (fields only) on organization and project pages.
import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { PROJECT_LABEL_HELP, SHORT_LABEL_HELP, SHORT_LABEL_MAX, orgFullName, shortLabelProblem } from '../lib/model.js';
import { createOrganization } from '../services/orgs.js';
import { createProject } from '../services/projects.js';
import { ErrorNote, InfoTip } from './ui.jsx';

/** The optional short label field shared by organizations and projects (same format, not unique). */
export function ShortLabelField({ value, onChange, idPrefix, example = 'ALNO', help = SHORT_LABEL_HELP }) {
  const problem = shortLabelProblem(value);
  return (
    <div className="lbl">
      <span className="lbl-row">
        <label htmlFor={`${idPrefix}-label`}>Short label <span className="muted-sm">(optional)</span></label>
        <InfoTip label="Short label format" text={`${help} One word, up to ${SHORT_LABEL_MAX} letters or digits.`} />
      </span>
      <input id={`${idPrefix}-label`} className="field field-label-input" maxLength={SHORT_LABEL_MAX} placeholder={`e.g. ${example}`}
        autoCapitalize="characters" autoComplete="off" spellCheck={false}
        aria-describedby={problem ? `${idPrefix}-label-err` : undefined}
        aria-invalid={problem ? 'true' : undefined}
        value={value} onChange={(e) => onChange(e.target.value)} />
      {problem && <span id={`${idPrefix}-label-err`} className="field-error" role="alert">{problem}</span>}
    </div>
  );
}

/** Organization name plus the optional short label. Used here and on the organization page. */
export function OrgFields({ name, setName, label, setLabel, idPrefix }) {
  return (
    <>
      <label className="lbl" htmlFor={`${idPrefix}-name`}>Organization name
        <input id={`${idPrefix}-name`} className="field" required maxLength={80} placeholder="e.g. Alano Club"
          value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <ShortLabelField value={label} onChange={setLabel} idPrefix={idPrefix} />
    </>
  );
}

export function NewOrgForm({ onDone, onCancel }) {
  const { user, card } = useAuth();
  const { setCurrentOrgId } = useData();
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const { busy, error, run } = useAction();
  const bad = Boolean(shortLabelProblem(label));
  return (
    <form className="inline-create" aria-label="New organization" onSubmit={(e) => {
      e.preventDefault();
      if (bad) return;
      run(async () => {
        const orgId = await createOrganization(db, user.uid, card, name, { shortLabel: label });
        setCurrentOrgId(orgId);
        onDone?.(orgId);
      });
    }}>
      <div className="form-title">New organization
        <InfoTip label="About new organizations" text="For a club, association or team. You'll be its owner. Invite administrators to help edit, and viewers to follow along and comment." />
      </div>
      <OrgFields name={name} setName={setName} label={label} setLabel={setLabel} idPrefix="new-org" />
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !name.trim() || bad}>{busy ? 'Creating…' : 'Create organization'}</button>
        {onCancel && <button type="button" className="textlink" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

/**
 * Add project. With one organization (from its row's "+ Project") the organization is fixed and shown as
 * context; with several, chosen here. onCreated(name) instead of opening the new project.
 */
export function NewProjectForm({ orgs, defaultOrgId, onCancel, onCreated }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orgId, setOrgId] = useState(defaultOrgId || orgs[0]?.id || '');
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const { busy, error, run } = useAction();
  const uid = useId();
  const bad = Boolean(shortLabelProblem(label));
  return (
    <form className="inline-create" aria-label="New project" onSubmit={(e) => {
      e.preventDefault();
      if (bad) return;
      run(async () => {
        const id = await createProject(db, user.uid, orgId, { name, shortLabel: label });
        if (onCreated) onCreated(name.trim());
        else navigate(`/projects/${id}`);
      });
    }}>
      {orgs.length === 1 && <p className="where-line">In <span className="ent-org">{orgFullName(orgs[0])}</span></p>}
      {orgs.length > 1 && (
        <div className="lbl">
          <label htmlFor={`${uid}-org`}>Organization</label>
          <select id={`${uid}-org`} className="field select ent-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            {orgs.map((o) => <option key={o.id} value={o.id}>{orgFullName(o)}</option>)}
          </select>
        </div>
      )}
      <div className="lbl">
        <label htmlFor={`${uid}-name`}>Project name</label>
        <input id={`${uid}-name`} className="field" autoFocus required maxLength={120} placeholder="e.g. Spring clean-up" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <ShortLabelField value={label} onChange={setLabel} idPrefix={`${uid}-p`} example="SPRING" help={PROJECT_LABEL_HELP} />
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !name.trim() || !orgId || bad}>{busy ? 'Creating…' : 'Create project'}</button>
        <button type="button" className="textlink" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
