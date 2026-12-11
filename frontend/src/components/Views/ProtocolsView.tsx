import React, { useState } from 'react';
import { useLabStore } from '../../store/useLabStore';
import type { Protocol, ProtocolPhase, ProtocolVersion } from '../../types/lab';
import { WORKFLOW_PHASES, ALL_WORKFLOW_PHASES } from '../../types/lab';
import { Plus, Trash2, Pencil, History, RotateCcw, X, FileText } from 'lucide-react';
import { confirmDialog, promptDialog, alertDialog } from '../../store/useDialogStore';

interface EditorState {
  id?: string; // undefined = creating a new protocol
  name: string;
  description: string;
  phases: ProtocolPhase[];
  note: string;
}

const phaseLabel = (phase: ProtocolPhase) =>
  phase.key ? WORKFLOW_PHASES[phase.key as keyof typeof WORKFLOW_PHASES]?.label || phase.key : phase.name;

export const ProtocolsView: React.FC = () => {
  const { protocols, loadProtocols, fetchProtocol, createProtocol, updateProtocol, deleteProtocol } = useLabStore();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<Record<string, ProtocolVersion[]>>({});
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [viewingVersion, setViewingVersion] = useState<ProtocolVersion | null>(null);

  const startNew = () => setEditor({ name: '', description: '', phases: [], note: '' });

  const startEdit = (protocol: Protocol) =>
    setEditor({
      id: protocol.id,
      name: protocol.name,
      description: protocol.description,
      phases: protocol.phases.map((p) => ({ ...p })),
      note: '',
    });

  const restoreVersion = (protocol: Protocol, version: ProtocolVersion) =>
    setEditor({
      id: protocol.id,
      name: version.name,
      description: version.description,
      phases: version.phases.map((p) => ({ ...p })),
      note: `Restored v${version.version}`,
    });

  const toggleHistory = async (protocol: Protocol) => {
    if (openHistory === protocol.id) {
      setOpenHistory(null);
      return;
    }
    setOpenHistory(protocol.id);
    setViewingVersion(null);
    if (!versions[protocol.id]) {
      const full = await fetchProtocol(protocol.id);
      setVersions((prev) => ({ ...prev, [protocol.id]: full?.versions || [] }));
    }
  };

  const addPhaseRow = async () => {
    if (!editor) return;
    const key = await promptDialog({
      title: 'Add Phase',
      message: `Type a built-in phase (${ALL_WORKFLOW_PHASES.map((k) => WORKFLOW_PHASES[k].label).join(', ')}) or any other name for a custom phase.`,
      inputLabel: 'Phase',
      placeholder: 'e.g., Data Analysis or Tissue Staining',
      confirmLabel: 'Add Phase',
      required: true,
    });
    const trimmed = (key || '').trim();
    if (!trimmed) return;
    const builtin = ALL_WORKFLOW_PHASES.find((k) => k === trimmed || WORKFLOW_PHASES[k as keyof typeof WORKFLOW_PHASES].label.toLowerCase() === trimmed.toLowerCase());
    setEditor({
      ...editor,
      phases: builtin
        ? [...editor.phases, { key: builtin, name: WORKFLOW_PHASES[builtin as keyof typeof WORKFLOW_PHASES].label, content: '', duration: '' }]
        : [...editor.phases, { key: '', name: trimmed, content: '', duration: '' }],
    });
  };

  const updatePhaseRow = (index: number, patch: Partial<ProtocolPhase>) => {
    if (!editor) return;
    const phases = editor.phases.map((p, i) => (i === index ? { ...p, ...patch } : p));
    setEditor({ ...editor, phases });
  };

  const removePhaseRow = (index: number) => {
    if (!editor) return;
    setEditor({ ...editor, phases: editor.phases.filter((_, i) => i !== index) });
  };

  const save = async () => {
    if (!editor) return;
    if (!editor.name.trim()) {
      alertDialog({ title: 'Protocol name required', message: 'Give the protocol a name before saving.', variant: 'warning' });
      return;
    }
    setSaving(true);
    const result = editor.id
      ? await updateProtocol(editor.id, {
          name: editor.name.trim(),
          description: editor.description.trim(),
          phases: editor.phases,
          note: editor.note.trim(),
        })
      : await createProtocol(editor.name.trim(), editor.description.trim(), editor.phases);
    setSaving(false);
    if (!result) {
      alertDialog({ title: 'Save failed', message: 'The protocol could not be saved. Is the backend running?', variant: 'danger' });
      return;
    }
    // Refresh the cached version history when it is open, so the new version shows up.
    const editedId = editor.id;
    if (editedId && openHistory === editedId) {
      const full = await fetchProtocol(editedId);
      setVersions((prev) => ({ ...prev, [editedId]: full?.versions || [] }));
    }
    setEditor(null);
  };

  const handleDelete = async (protocol: Protocol) => {
    const ok = await confirmDialog({
      title: 'Delete Protocol',
      message: `Delete protocol "${protocol.name}" and its entire version history? Experiments already created from it keep their phases.`,
      confirmLabel: 'Delete Protocol',
      variant: 'danger',
    });
    if (ok) void deleteProtocol(protocol.id);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="m-0 text-lg font-semibold text-[var(--ink)]">Protocols</h1>
            <p className="m-0 text-xs text-[var(--mut)] mt-0.5">
              Reusable phase templates. Every edit is saved as a new version; pick a template when creating an experiment to auto-populate its phases.
            </p>
          </div>
          <button type="button" onClick={startNew} className="text-xs px-3 py-1.5 flex items-center gap-1.5">
            <Plus size={13} />
            <span>New Protocol</span>
          </button>
        </div>

        {editor && (
          <div className="border border-[var(--acc)]/50 rounded-xl bg-[var(--card)] p-4 mb-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-sm font-semibold">{editor.id ? `Edit protocol (saves as v${(protocols.find((p) => p.id === editor.id)?.current_version || 0) + 1})` : 'New protocol'}</h2>
              <button type="button" onClick={() => setEditor(null)} title="Close editor"><X size={15} /></button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-xs font-medium text-[var(--mut)]">
                Name
                <input
                  type="text"
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  placeholder="e.g., Western Blot Standard Protocol"
                  className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)]"
                />
              </label>
              <label className="block text-xs font-medium text-[var(--mut)]">
                Description
                <input
                  type="text"
                  value={editor.description}
                  onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                  placeholder="When to use this protocol…"
                  className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)]"
                />
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-[var(--mut)]">Phases ({editor.phases.length})</span>
                <button type="button" onClick={addPhaseRow} className="text-xs px-2 py-1 flex items-center gap-1">
                  <Plus size={12} />
                  <span>Add phase</span>
                </button>
              </div>
              {editor.phases.length === 0 && (
                <p className="text-[11px] text-[var(--mut)]">No phases yet. A protocol with no phases only pre-fills the experiment name fields.</p>
              )}
              <div className="space-y-2">
                {editor.phases.map((phase, index) => (
                  <div key={index} className="border border-[var(--line)] rounded-lg p-2.5 bg-[var(--bg)]">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-[var(--ink)] flex-1 truncate">{phaseLabel(phase)}</span>
                      {!phase.key && (
                        <input
                          type="text"
                          value={phase.name}
                          onChange={(e) => updatePhaseRow(index, { name: e.target.value })}
                          className="px-2 py-1 text-xs rounded border border-[var(--line)] bg-[var(--card)] text-[var(--ink)]"
                          aria-label="Custom phase name"
                        />
                      )}
                      <input
                        type="text"
                        value={phase.duration}
                        onChange={(e) => updatePhaseRow(index, { duration: e.target.value })}
                        placeholder="Duration"
                        className="w-24 px-2 py-1 text-xs rounded border border-[var(--line)] bg-[var(--card)] text-[var(--ink)]"
                        aria-label="Phase duration"
                      />
                      <button type="button" onClick={() => removePhaseRow(index)} title="Remove phase" className="p-1 text-[var(--mut)] hover:text-red-500">
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <textarea
                      value={phase.content}
                      onChange={(e) => updatePhaseRow(index, { content: e.target.value })}
                      placeholder={`Steps, reagents and notes for ${phaseLabel(phase)}…`}
                      className="w-full px-2 py-1.5 text-xs rounded border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] min-h-[60px] font-sans"
                      aria-label={`Content for ${phaseLabel(phase)}`}
                    />
                  </div>
                ))}
              </div>
            </div>

            {editor.id && (
              <label className="block text-xs font-medium text-[var(--mut)]">
                Change note (optional, recorded in version history)
                <input
                  type="text"
                  value={editor.note}
                  onChange={(e) => setEditor({ ...editor, note: e.target.value })}
                  placeholder="e.g., Added fixation step"
                  className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)]"
                />
              </label>
            )}

            <div className="flex items-center gap-2">
              <button type="button" onClick={save} disabled={saving} className="text-xs px-3 py-1.5">
                {saving ? 'Saving…' : editor.id ? 'Save new version' : 'Create protocol'}
              </button>
              <button type="button" onClick={() => setEditor(null)} className="text-xs px-3 py-1.5">Cancel</button>
            </div>
          </div>
        )}

        {protocols.length === 0 && !editor && (
          <div className="border border-dashed border-[var(--line)] rounded-xl p-8 text-center text-[var(--mut)]">
            <FileText size={22} className="mx-auto mb-2" />
            <p className="m-0 text-sm">No protocols yet.</p>
            <p className="m-0 text-xs mt-1">Create one to reuse its phases across experiments.</p>
          </div>
        )}

        <div className="space-y-3">
          {protocols.map((protocol) => (
            <div key={protocol.id} className="border border-[var(--line)] rounded-xl bg-[var(--card)] p-3.5">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="m-0 text-sm font-semibold text-[var(--ink)]">{protocol.name}</h2>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--sel)] text-[var(--mut)] font-mono">v{protocol.current_version}</span>
                    <span className="text-[10px] text-[var(--mut)]">updated {new Date(protocol.updated_at).toLocaleDateString()}</span>
                  </div>
                  {protocol.description && <p className="m-0 text-xs text-[var(--mut)] mt-1">{protocol.description}</p>}
                  <div className="flex items-center gap-1.5 flex-wrap mt-2">
                    {protocol.phases.map((phase, i) => (
                      <span key={i} className="text-[10px] px-2 py-0.5 rounded-md border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)]">
                        {phaseLabel(phase)}
                      </span>
                    ))}
                    {protocol.phases.length === 0 && <span className="text-[10px] text-[var(--mut)]">No phases</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button type="button" onClick={() => startEdit(protocol)} title="Edit protocol" className="p-1.5 text-[var(--mut)] hover:text-[var(--acc)]">
                    <Pencil size={14} />
                  </button>
                  <button type="button" onClick={() => void toggleHistory(protocol)} title="Version history" aria-expanded={openHistory === protocol.id} className="p-1.5 text-[var(--mut)] hover:text-[var(--acc)]">
                    <History size={14} />
                  </button>
                  <button type="button" onClick={() => void handleDelete(protocol)} title="Delete protocol" className="p-1.5 text-[var(--mut)] hover:text-red-500">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {openHistory === protocol.id && (
                <div className="mt-3 border-t border-[var(--line)] pt-2.5">
                  <h3 className="m-0 mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--mut)]">Version history</h3>
                  {(versions[protocol.id] || []).length === 0 && (
                    <p className="m-0 text-[11px] text-[var(--mut)]">Loading…</p>
                  )}
                  <ul className="m-0 list-none p-0 space-y-1">
                    {(versions[protocol.id] || []).map((version) => (
                      <li key={version.id} className="flex items-center gap-2 text-xs">
                        <span className="font-mono text-[var(--ink)] w-8">v{version.version}</span>
                        <span className="text-[var(--mut)]">{new Date(version.created_at).toLocaleString()}</span>
                        {version.note && <span className="text-[var(--mut)] italic truncate">— {version.note}</span>}
                        <span className="ml-auto flex items-center gap-1">
                          <button type="button" onClick={() => setViewingVersion(viewingVersion?.id === version.id ? null : version)} className="px-1.5 py-0.5 text-[10px]">
                            {viewingVersion?.id === version.id ? 'Hide' : 'View'}
                          </button>
                          <button type="button" onClick={() => restoreVersion(protocol, version)} title="Load this version into the editor" className="px-1.5 py-0.5 text-[10px] flex items-center gap-1">
                            <RotateCcw size={10} />
                            <span>Restore</span>
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {viewingVersion && (
                    <div className="mt-2 border border-[var(--line)] rounded-lg bg-[var(--bg)] p-2.5">
                      <p className="m-0 text-[11px] font-semibold text-[var(--ink)]">v{viewingVersion.version} — {viewingVersion.name}</p>
                      {viewingVersion.phases.length === 0 && <p className="m-0 text-[11px] text-[var(--mut)] mt-1">No phases in this version.</p>}
                      {viewingVersion.phases.map((phase, i) => (
                        <div key={i} className="mt-1.5">
                          <p className="m-0 text-[11px] font-medium text-[var(--ink)]">{phaseLabel(phase)}{phase.duration ? ` · ${phase.duration}` : ''}</p>
                          {phase.content && <p className="m-0 text-[11px] text-[var(--mut)] whitespace-pre-wrap">{phase.content}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Retry loading the list if the first fetch failed (backend was down at app start). */}
        {protocols.length === 0 && (
          <button type="button" onClick={() => void loadProtocols()} className="mt-3 text-xs px-3 py-1.5">
            Reload protocols
          </button>
        )}
      </div>
    </div>
  );
};