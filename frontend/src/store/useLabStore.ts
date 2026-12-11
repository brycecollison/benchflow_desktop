import { create } from 'zustand';
import type {
  LabState,
  Project,
  Paper,
  Experiment,
  ExperimentStatus,
  PriorityLevel,
  ViewState,
  FilterState,
  FilterKey,
  ELNBlock,
  SyncConflict,
  WorkflowPhaseKey,
  CustomPhase,
  CalendarEventItem,
  NodePosition,
  Protocol,
  ProtocolPhase,
} from '../types/lab';
import {
  getExperimentPhases,
  getExperimentPhaseData,
} from '../types/lab';
import { PAPER_COLORS } from '../utils/colors';
import { withDeviation, withExperimentUpdates, withPhaseUpdate } from '../utils/experimentUpdates';
import { foldChanges, markSent, normalizeExperimentPhases, pendingEdits, startFrom, sync } from '../utils/labSync';
import type { RemoteChanges } from '../utils/labSync';
import { alertDialog } from './useDialogStore';

export const DEFAULT_FILTERS: FilterState = {
  status: [],
  paper: [],
  priority: [],
  deviations: [],
  statusNot: false,
  paperNot: false,
  priorityNot: false,
  deviationsNot: false,
};

const uid = () => Math.random().toString(36).slice(2, 9);

interface LabStore extends LabState {
  view: ViewState;
  filters: FilterState;
  activeModalExpId: string | null;
  activeModalPhaseKey: string | null;
  /** Protocol templates (Protocols page), loaded from /api/protocols. Not notebook sync content. */
  protocols: Protocol[];
  isDarkMode: boolean;
  isLoading: boolean;
  isSaving: boolean;
  lastSavedAt: Date | null;
  loadError: string | null;
  conflicts: SyncConflict[];
  loadConflicts: () => Promise<void>;
  resolveConflict: (id: string, choice: 'keep' | 'other') => Promise<void>;

  // Actions
  fetchInitialState: () => Promise<void>;
  saveState: () => Promise<void>;
  setView: (view: ViewState) => void;
  setFilter: (key: keyof FilterState, value: any) => void;
  toggleFilterValue: (key: FilterKey, value: string) => void;
  setFilterValues: (key: FilterKey, values: string[]) => void;
  toggleFilterNot: (key: FilterKey) => void;
  setFilterNot: (key: FilterKey, isNot: boolean) => void;
  clearFilter: (key: FilterKey) => void;
  resetFilters: () => void;
  openModal: (expId: string, phaseKey?: string) => void;
  closeModal: () => void;
  toggleDarkMode: () => void;
  snapToGrid: boolean;
  showGrid: boolean;
  gridSize: number;
  toggleSnapToGrid: () => void;
  toggleShowGrid: () => void;
  isSidebarOpen: boolean;
  sidebarWidth: number;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (width: number) => void;

  // Project Actions
  addProject: (name: string, initialPaperIds?: string[]) => void;
  renameProject: (projectId: string, name: string) => void;
  deleteProject: (projectId: string) => void;
  archiveProject: (projectId: string) => void;
  unarchiveProject: (projectId: string) => void;
  resetProjectLayout: (projectId: string) => void;
  resetAllProjectLayouts: () => void;
  assignPaperToProject: (projectId: string, paperId: string) => void;
  unassignPaperFromProject: (projectId: string, paperId: string) => void;
  toggleProjectPaper: (projectId: string, paperId: string) => void;
  setProjectPapers: (projectId: string, paperIds: string[]) => void;

  // Paper Actions
  addPaper: (name: string, color?: string) => void;
  renamePaper: (paperId: string, name: string) => void;
  deletePaper: (paperId: string) => void;
  archivePaper: (paperId: string) => void;
  unarchivePaper: (paperId: string) => void;
  showArchived: boolean;
  toggleShowArchived: () => void;

  addExperiment: (
    projectId: string,
    name: string,
    deps?: string[],
    paperId?: string,
    status?: ExperimentStatus,
    priority?: PriorityLevel,
    phases?: (WorkflowPhaseKey | string)[],
    insertDownstream?: boolean,
    customPhases?: CustomPhase[],
    builtinPhaseContent?: Record<string, { content?: string; duration?: string }>
  ) => string;
  addCustomPhase: (
    projectId: string,
    expId: string,
    name: string
  ) => string;
  updatePhase: (
    projectId: string,
    expId: string,
    phaseKey: WorkflowPhaseKey,
    data: {
      startDate?: string;
      endDate?: string;
      duration?: string;
      completed?: boolean;
      content?: string;
      name?: string;
    }
  ) => void;
  updateExperiment: (
    projectId: string,
    expId: string,
    updates: Partial<Experiment>
  ) => void;
  logDeviation: (projectId: string, expId: string, phaseKey: string, text: string) => void;
  updatePhaseSchedule: (
    projectId: string,
    expId: string,
    phaseKey: WorkflowPhaseKey,
    startDate?: string,
    endDate?: string
  ) => void;
  getCalendarEvents: () => CalendarEventItem[];
  deleteExperiment: (projectId: string, expId: string) => void;
  updateNodePositions: (
    projectId: string,
    moves: Record<string, NodePosition>
  ) => void;
  addDependency: (
    projectId: string,
    sourceId: string,
    targetId: string
  ) => boolean;
  removeDependency: (
    projectId: string,
    sourceId: string,
    targetId: string
  ) => void;

  // Protocol Actions
  loadProtocols: () => Promise<void>;
  fetchProtocol: (id: string) => Promise<Protocol | null>;
  createProtocol: (name: string, description: string, phases: ProtocolPhase[]) => Promise<Protocol | null>;
  updateProtocol: (
    id: string,
    updates: { name?: string; description?: string; phases?: ProtocolPhase[]; note?: string }
  ) => Promise<Protocol | null>;
  deleteProtocol: (id: string) => Promise<void>;

  // Block Actions
  addBlock: (projectId: string, expId: string, block: ELNBlock) => void;
  removeBlock: (projectId: string, expId: string, blockIndex: number) => void;
  updateBlockText: (
    projectId: string,
    expId: string,
    blockIndex: number,
    text: string
  ) => void;
  uploadMediaFile: (file: File) => Promise<{
    url: string;
    filename: string;
    content_type: string;
    size: number;
    preview_url?: string;
    raw_url?: string;
    format?: string;
    metadata?: Record<string, any>;
  }>;
}

let saveTimeout: ReturnType<typeof setTimeout> | null = null;

let pollTimer: ReturnType<typeof setInterval> | null = null;
const POLL_MS = 3000; // how soon a phone edit shows up in an open window

function normalizeProjects(projects: Project[]): Project[] {
  return (projects || []).map((p) => {
    const expPapers = (p.exps || []).map((e) => e.paper).filter(Boolean);
    const merged = Array.from(new Set([...(p.paperIds || []), ...expPapers]));
    const normalizedExps = (p.exps || []).map((e) => {
      if (!e.phases) return e;
      return {
        ...e,
        phases: normalizeExperimentPhases(e.phases),
      };
    });
    return {
      ...p,
      paperIds: merged,
      exps: normalizedExps,
    };
  });
}

export const useLabStore = create<LabStore>((set, get) => ({
  projects: [],
  papers: [],
  view: { type: 'calendar' },
  filters: { ...DEFAULT_FILTERS },
  activeModalExpId: null,
  activeModalPhaseKey: null,
  protocols: [],
  isDarkMode:
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  isLoading: true,
  isSaving: false,
  lastSavedAt: null,
  loadError: null,
  conflicts: [],
  loadConflicts: async () => {
    try {
      const res = await fetch('/api/sync/conflicts');
      if (res.ok) set({ conflicts: await res.json() });
    } catch {
      // the next poll tries again
    }
  },
  resolveConflict: async (id, choice) => {
    await fetch(`/api/sync/conflicts/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choice }),
    });
    await get().loadConflicts();
  },
  snapToGrid:
    typeof window !== 'undefined'
      ? localStorage.getItem('lab_snap_grid') !== 'false'
      : true,
  showGrid:
    typeof window !== 'undefined'
      ? localStorage.getItem('lab_show_grid') !== 'false'
      : true,
  gridSize: 20,
  showArchived: false,
  toggleShowArchived: () => set((state) => ({ showArchived: !state.showArchived })),
  isSidebarOpen:
    typeof window !== 'undefined'
      ? localStorage.getItem('lab_sidebar_open') !== 'false'
      : true,
  sidebarWidth:
    typeof window !== 'undefined'
      ? (() => {
          const saved = localStorage.getItem('lab_sidebar_width');
          const val = saved ? parseInt(saved, 10) : 250;
          return isNaN(val) ? 250 : Math.min(Math.max(val, 180), 480);
        })()
      : 250,
  toggleSidebar: () => {
    set((state) => {
      const next = !state.isSidebarOpen;
      try {
        localStorage.setItem('lab_sidebar_open', String(next));
      } catch (_) {}
      return { isSidebarOpen: next };
    });
  },
  setSidebarOpen: (open: boolean) => {
    try {
      localStorage.setItem('lab_sidebar_open', String(open));
    } catch (_) {}
    set({ isSidebarOpen: open });
  },
  setSidebarWidth: (width: number) => {
    try {
      localStorage.setItem('lab_sidebar_width', String(width));
    } catch (_) {}
    set({ sidebarWidth: width });
  },

  fetchInitialState: async () => {
    try {
      const res = await fetch('/api/lab/state');
      if (res.ok) {
        const data: LabState & { rev?: number } = await res.json();
        const normalizedProjects = normalizeProjects(data.projects);
        startFrom(normalizedProjects, data.rev);
        void get().loadConflicts();
        void get().loadProtocols();
        if (sync.rev !== null && !pollTimer) {
          pollTimer = setInterval(async () => {
            if (sync.rev === null || get().isSaving) return;
            try {
              const poll = await fetch(`/api/lab/changes?since=${sync.rev}`);
              if (!poll.ok) return;
              const changes: RemoteChanges = await poll.json();
              if (changes.experiments.length || changes.deleted.length || changes.projects.length) {
                set((s) => ({ projects: foldChanges(s.projects, changes) }));
                void get().loadConflicts();
              } else {
                sync.rev = Math.max(sync.rev ?? 0, changes.rev);
              }
            } catch {
              // backend restarting or gone: the next tick tries again
            }
          }, POLL_MS);
        }
        set({
          projects: normalizedProjects,
          papers: data.papers,
          view: { type: 'calendar' },
          isLoading: false,
          loadError: null,
        });
        return;
      }
      set({ isLoading: false, loadError: `Backend returned HTTP ${res.status} for /api/lab/state.` });
    } catch (e) {
      // shortcut: no offline data source. localStorage used to be one, but POST /api/lab/state
      // replaces the whole database, so an empty or stale local copy would delete real
      // projects/experiments. Show the failure instead of pretending the lab is empty.
      console.warn('Backend not available', e);
      set({
        isLoading: false,
        loadError: 'Backend is not reachable at /api/lab/state - start it with start-dev, then reload this page.',
      });
    }
  },

  saveState: async () => {
    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = setTimeout(async () => {
      // one save at a time: a second one would send bases older than the first just wrote
      if (get().isSaving) {
        get().saveState();
        return;
      }
      const state = {
        projects: get().projects,
        papers: get().papers,
      };

      try {
        localStorage.setItem('lab', JSON.stringify(state));
      } catch (e) {
        console.error('LocalStorage save error', e);
      }

      const { sent, bases } = pendingEdits(state.projects);

      set({ isSaving: true });
      try {
        const res = await fetch('/api/lab/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sync.rev === null ? state : { ...state, since: sync.rev, bases }),
        });
        if (res.ok) {
          markSent(sent);
          const data: { changes?: RemoteChanges } = await res.json();
          if (data.changes) {
            const changes = data.changes;
            set((s) => ({ projects: foldChanges(s.projects, changes) }));
          }
        }
      } catch (e) {
        console.warn('Could not sync to backend API', e);
      } finally {
        set({ isSaving: false, lastSavedAt: new Date() });
      }
    }, 300);
  },

  setView: (view) => set({ view, filters: { ...DEFAULT_FILTERS } }),

  setFilter: (key, value) =>
    set((state) => {
      if (key === 'status' || key === 'paper' || key === 'priority' || key === 'deviations') {
        const newValues = Array.isArray(value)
          ? value
          : value === ''
          ? []
          : [value];
        return {
          filters: { ...state.filters, [key]: newValues },
        };
      }
      return {
        filters: { ...state.filters, [key]: value },
      };
    }),

  toggleFilterValue: (key, value) =>
    set((state) => {
      const current = state.filters[key] || [];
      const updated = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      return {
        filters: { ...state.filters, [key]: updated },
      };
    }),

  setFilterValues: (key, values) =>
    set((state) => ({
      filters: { ...state.filters, [key]: values },
    })),

  toggleFilterNot: (key) =>
    set((state) => {
      const notKey = `${key}Not` as `${FilterKey}Not`;
      return {
        filters: { ...state.filters, [notKey]: !state.filters[notKey] },
      };
    }),

  setFilterNot: (key, isNot) =>
    set((state) => {
      const notKey = `${key}Not` as `${FilterKey}Not`;
      return {
        filters: { ...state.filters, [notKey]: isNot },
      };
    }),

  clearFilter: (key) =>
    set((state) => {
      const notKey = `${key}Not` as `${FilterKey}Not`;
      return {
        filters: {
          ...state.filters,
          [key]: [],
          [notKey]: false,
        },
      };
    }),

  resetFilters: () =>
    set({ filters: { ...DEFAULT_FILTERS } }),

  openModal: (expId, phaseKey) =>
    set({ activeModalExpId: expId, activeModalPhaseKey: phaseKey ?? null }),

  closeModal: () => set({ activeModalExpId: null, activeModalPhaseKey: null }),

  toggleDarkMode: () => {
    set((state) => {
      const nextDark = !state.isDarkMode;
      if (nextDark) {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.classList.remove('dark');
      }
      return { isDarkMode: nextDark };
    });
  },

  toggleSnapToGrid: () => {
    set((state) => {
      const next = !state.snapToGrid;
      try {
        localStorage.setItem('lab_snap_grid', String(next));
      } catch (_) {}
      return { snapToGrid: next };
    });
  },

  toggleShowGrid: () => {
    set((state) => {
      const next = !state.showGrid;
      try {
        localStorage.setItem('lab_show_grid', String(next));
      } catch (_) {}
      return { showGrid: next };
    });
  },

  addProject: (name: string, initialPaperIds?: string[]) => {
    const newProject: Project = {
      id: uid(),
      name,
      paperIds: initialPaperIds || [],
      exps: [],
    };
    set((state) => ({
      projects: [...state.projects, newProject],
      view: { type: 'p', id: newProject.id },
    }));
    get().saveState();
  },

  renameProject: (projectId: string, name: string) => {
    set((state) => ({
      projects: state.projects.map((p) =>
        p.id === projectId ? { ...p, name } : p
      ),
    }));
    get().saveState();
  },

  deleteProject: (projectId: string) => {
    set((state) => {
      const nextProjects = state.projects.filter((p) => p.id !== projectId);
      let nextView = state.view;
      if (state.view.type === 'p' && state.view.id === projectId) {
        const firstActive = nextProjects.find((p) => !p.archived);
        nextView = firstActive ? { type: 'p', id: firstActive.id } : { type: 'all' };
      }
      return {
        projects: nextProjects,
        view: nextView,
      };
    });
    get().saveState();
  },

  archiveProject: (projectId: string) => {
    set((state) => {
      const nextProjects = state.projects.map((p) =>
        p.id === projectId ? { ...p, archived: true } : p
      );
      let nextView = state.view;
      if (state.view.type === 'p' && state.view.id === projectId) {
        const firstActive = nextProjects.find((p) => !p.archived);
        nextView = firstActive ? { type: 'p', id: firstActive.id } : { type: 'all' };
      }
      return {
        projects: nextProjects,
        view: nextView,
      };
    });
    get().saveState();
  },

  unarchiveProject: (projectId: string) => {
    set((state) => ({
      projects: state.projects.map((p) =>
        p.id === projectId ? { ...p, archived: false } : p
      ),
    }));
    get().saveState();
  },

  resetProjectLayout: (projectId: string) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          exps: p.exps.map((e) => {
            const copy = { ...e };
            delete copy.px;
            delete copy.py;
            return copy;
          }),
        };
      }),
    }));
    get().saveState();
  },

  resetAllProjectLayouts: () => {
    let changed = false;
    set((state) => {
      const updatedProjects = state.projects.map((p) => {
        const hasPositions = p.exps.some((e) => e.px !== undefined || e.py !== undefined);
        if (!hasPositions) return p;
        changed = true;
        return {
          ...p,
          exps: p.exps.map((e) => {
            if (e.px === undefined && e.py === undefined) return e;
            const copy = { ...e };
            delete copy.px;
            delete copy.py;
            return copy;
          }),
        };
      });
      if (!changed) return state;
      return { projects: updatedProjects };
    });
    if (changed) {
      get().saveState();
    }
  },

  assignPaperToProject: (projectId: string, paperId: string) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        const current = p.paperIds || [];
        if (current.includes(paperId)) return p;
        return { ...p, paperIds: [...current, paperId] };
      }),
    }));
    get().saveState();
  },

  unassignPaperFromProject: (projectId: string, paperId: string) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        const current = p.paperIds || [];
        return {
          ...p,
          paperIds: current.filter((id) => id !== paperId),
        };
      }),
    }));
    get().saveState();
  },

  toggleProjectPaper: (projectId: string, paperId: string) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        const current = p.paperIds || [];
        const hasIt = current.includes(paperId);
        return {
          ...p,
          paperIds: hasIt
            ? current.filter((id) => id !== paperId)
            : [...current, paperId],
        };
      }),
    }));
    get().saveState();
  },

  setProjectPapers: (projectId: string, paperIds: string[]) => {
    set((state) => ({
      projects: state.projects.map((p) =>
        p.id === projectId ? { ...p, paperIds } : p
      ),
    }));
    get().saveState();
  },

  addPaper: (name: string, color?: string) => {
    const papers = get().papers;
    const assignedColor =
      color || PAPER_COLORS[papers.length % PAPER_COLORS.length];
    const newPaper: Paper = {
      id: uid(),
      name,
      color: assignedColor,
    };
    set((state) => ({ papers: [...state.papers, newPaper] }));
    get().saveState();
  },

  renamePaper: (paperId: string, name: string) => {
    set((state) => ({
      papers: state.papers.map((p) =>
        p.id === paperId ? { ...p, name } : p
      ),
    }));
    get().saveState();
  },

  deletePaper: (paperId: string) => {
    set((state) => {
      let nextView = state.view;
      if (state.view.type === 'pp' && state.view.id === paperId) {
        nextView = { type: 'pp' };
      }
      return {
        papers: state.papers.filter((p) => p.id !== paperId),
        view: nextView,
        filters: {
          ...state.filters,
          paper: state.filters.paper.filter((id) => id !== paperId),
        },
        projects: state.projects.map((proj) => ({
          ...proj,
          paperIds: (proj.paperIds || []).filter((id) => id !== paperId),
          exps: proj.exps.map((e) =>
            e.paper === paperId ? { ...e, paper: '' } : e
          ),
        })),
      };
    });
    get().saveState();
  },

  archivePaper: (paperId: string) => {
    set((state) => {
      let nextView = state.view;
      if (state.view.type === 'pp' && state.view.id === paperId) {
        nextView = { type: 'pp' };
      }
      return {
        papers: state.papers.map((p) =>
          p.id === paperId ? { ...p, archived: true } : p
        ),
        view: nextView,
        filters: {
          ...state.filters,
          paper: state.filters.paper.filter((id) => id !== paperId),
        },
      };
    });
    get().saveState();
  },

  unarchivePaper: (paperId: string) => {
    set((state) => ({
      papers: state.papers.map((p) =>
        p.id === paperId ? { ...p, archived: false } : p
      ),
    }));
    get().saveState();
  },

  loadProtocols: async () => {
    try {
      const res = await fetch('/api/protocols');
      if (res.ok) set({ protocols: await res.json() });
    } catch {
      // the Protocols page retries when it opens
    }
  },

  fetchProtocol: async (id) => {
    try {
      const res = await fetch(`/api/protocols/${encodeURIComponent(id)}`);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  },

  createProtocol: async (name, description, phases) => {
    try {
      const res = await fetch('/api/protocols', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description, phases }),
      });
      if (!res.ok) return null;
      const created = await res.json();
      await get().loadProtocols();
      return created;
    } catch {
      return null;
    }
  },

  updateProtocol: async (id, updates) => {
    try {
      const res = await fetch(`/api/protocols/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) return null;
      const updated = await res.json();
      await get().loadProtocols();
      return updated;
    } catch {
      return null;
    }
  },

  deleteProtocol: async (id) => {
    try {
      await fetch(`/api/protocols/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // fall through: refresh regardless
    }
    set((state) => ({ protocols: state.protocols.filter((p) => p.id !== id) }));
  },

  addExperiment: (
    projectId: string,
    name: string,
    deps: string[] = [],
    paperId: string = '',
    status: ExperimentStatus = 'Planning',
    priority: PriorityLevel = 'Med',
    phases?: (WorkflowPhaseKey | string)[],
    insertDownstream = false,
    customPhases?: CustomPhase[],
    builtinPhaseContent?: Record<string, { content?: string; duration?: string }>
  ) => {
    const state = get();
    const proj = state.projects.find((p) => p.id === projectId);
    let assignedPaper = paperId;
    if (!assignedPaper && proj) {
      const assignedPaperIds = new Set<string>([
        ...(proj.paperIds || []),
        ...proj.exps.map((e) => e.paper).filter(Boolean),
      ]);
      const validPapers = state.papers.filter(
        (p) => !p.archived && assignedPaperIds.has(p.id)
      );
      if (validPapers.length === 1) {
        assignedPaper = validPapers[0].id;
      }
    }

    const newExpId = uid();
    const newExp: Experiment = {
      id: newExpId,
      name,
      status: status || 'Planning',
      priority: priority ?? 'Med',
      paper: assignedPaper,
      deps,
      purpose: '',
      expectedResults: '',
      experimentalDesign: '',
      experimentalProtocol: '',
      experimentalProtocolDuration: '',
      experimentalProtocolCompleted: false,
      dataAcquisition: '',
      dataAcquisitionDuration: '',
      dataAcquisitionCompleted: false,
      dataAnalysis: '',
      dataAnalysisDuration: '',
      dataAnalysisCompleted: false,
      results: '',
      figures: '',
      futureDirections: '',
      notes: '',
      blocks: [],
      ...(phases !== undefined ? { phases } : {}),
      ...(customPhases && customPhases.length > 0 ? { customPhases } : {}),
    };
    if (builtinPhaseContent) {
      for (const [key, val] of Object.entries(builtinPhaseContent)) {
        if (!['experimentalProtocol', 'dataAcquisition', 'dataAnalysis'].includes(key)) continue;
        if (val.content) (newExp as any)[key] = val.content;
        if (val.duration) (newExp as any)[`${key}Duration`] = val.duration;
      }
    }
    set((s) => ({
      projects: s.projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              exps: [
                ...p.exps.map((e) =>
                  insertDownstream && e.deps.some((dep) => deps.includes(dep))
                    ? { ...e, deps: [...new Set(e.deps.map((dep) => deps.includes(dep) ? newExpId : dep))] }
                    : e
                ),
                newExp,
              ],
            }
          : p
      ),
      activeModalExpId: newExpId,
    }));
    get().saveState();
    return newExpId;
  },

  updateExperiment: (projectId, expId, updates) => {
    set((state) => ({
      projects: state.projects.map((p) =>
        p.id !== projectId ? p : { ...p, exps: p.exps.map((e) => (e.id === expId ? withExperimentUpdates(e, updates) : e)) }
      ),
    }));
    get().saveState();
  },

  addCustomPhase: (projectId, expId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return '';
    const id = `phase_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newPhase: CustomPhase = {
      id,
      name: trimmed,
      content: '',
      duration: '',
      completed: false,
      startDate: '',
      endDate: '',
    };
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          exps: p.exps.map((e) => {
            if (e.id !== expId) return e;
            const currentPhases = getExperimentPhases(e);
            const currentCustom = e.customPhases || [];
            const nextPhases = currentPhases.includes(id) ? currentPhases : [...currentPhases, id];
            const nextCustom = currentCustom.some((cp) => cp.id === id)
              ? currentCustom
              : [...currentCustom, newPhase];
            return {
              ...e,
              phases: nextPhases,
              customPhases: nextCustom,
            };
          }),
        };
      }),
    }));
    get().saveState();
    return id;
  },

  updatePhase: (projectId, expId, phaseKey, data) => {
    set((state) => ({
      projects: state.projects.map((p) =>
        p.id !== projectId ? p : { ...p, exps: p.exps.map((e) => (e.id === expId ? withPhaseUpdate(e, phaseKey, data) : e)) }
      ),
    }));
    get().saveState();
  },

  logDeviation: (projectId, expId, phaseKey, text) => {
    const exp = get().projects.find((p) => p.id === projectId)?.exps.find((e) => e.id === expId);
    if (!text.trim() || !exp) return;
    get().updateExperiment(projectId, expId, withDeviation(exp, phaseKey, text, 'desktop'));
  },

  updatePhaseSchedule: (projectId, expId, phaseKey, startDate, endDate) => {
    const startVal = startDate ? startDate.trim() : '';
    const endVal = endDate !== undefined ? (endDate ? endDate.trim() : '') : startVal;
    get().updatePhase(projectId, expId, phaseKey, { startDate: startVal, endDate: endVal });
  },

  getCalendarEvents: () => {
    const { projects, papers } = get();
    const paperColorMap = new Map(papers.map((p) => [p.id, p.color]));
    const events: CalendarEventItem[] = [];

    for (const proj of projects) {
      if (proj.archived) continue;
      for (const exp of proj.exps) {
        for (const phaseKey of getExperimentPhases(exp)) {
          const pData = getExperimentPhaseData(exp, phaseKey);
          const start = pData.startDate;
          if (start && start.trim()) {
            events.push({
              id: `${exp.id}_${phaseKey}`,
              projectId: proj.id,
              projectName: proj.name,
              experimentId: exp.id,
              experimentName: exp.name,
              phaseKey,
              startDate: start.trim(),
              endDate: pData.endDate?.trim() || start.trim(),
              duration: pData.duration,
              completed: pData.completed,
              paperColor: exp.paper ? paperColorMap.get(exp.paper) : undefined,
              status: exp.status,
            });
          }
        }
      }
    }
    return events;
  },

  deleteExperiment: (projectId, expId) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        const survivingIds = new Set(p.exps.filter((e) => e.id !== expId).map((e) => e.id));
        const inheritedDeps = (p.exps.find((e) => e.id === expId)?.deps ?? [])
          .filter((dep) => survivingIds.has(dep));
        return {
          ...p,
          exps: p.exps
            .filter((e) => e.id !== expId)
            .map((e) => e.deps.includes(expId)
              ? {
                  ...e,
                  deps: [...new Set(e.deps.flatMap((dep) => dep === expId ? inheritedDeps : [dep]))],
                }
              : e),
        };
      }),
      activeModalExpId:
        state.activeModalExpId === expId ? null : state.activeModalExpId,
    }));
    get().saveState();
  },

  updateNodePositions: (projectId, moves) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          exps: p.exps.map((e) => (moves[e.id] ? { ...e, px: moves[e.id].x, py: moves[e.id].y } : e)),
        };
      }),
    }));
    get().saveState();
  },

  addDependency: (projectId, sourceId, targetId) => {
    if (sourceId === targetId) return false;
    let success = false;
    set((state) => {
      const proj = state.projects.find((p) => p.id === projectId);
      if (!proj) return state;
      const targetExp = proj.exps.find((e) => e.id === targetId);
      if (!targetExp || targetExp.deps.includes(sourceId)) return state;

      // Cycle detection: check if target is an ancestor of source
      const getDesc = (id: string, s = new Set<string>()): Set<string> => {
        proj.exps
          .filter((x) => x.deps.includes(id))
          .forEach((x) => {
            if (!s.has(x.id)) {
              s.add(x.id);
              getDesc(x.id, s);
            }
          });
        return s;
      };

      if (getDesc(targetId).has(sourceId)) {
        alertDialog({
          title: 'Circular Dependency',
          message: 'Connecting these experiments would create a dependency cycle.',
          variant: 'warning',
        });
        return state;
      }

      success = true;
      return {
        projects: state.projects.map((p) => {
          if (p.id !== projectId) return p;
          return {
            ...p,
            exps: p.exps.map((e) =>
              e.id === targetId ? { ...e, deps: [...e.deps, sourceId] } : e
            ),
          };
        }),
      };
    });

    if (success) get().saveState();
    return success;
  },

  removeDependency: (projectId, sourceId, targetId) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          exps: p.exps.map((e) =>
            e.id === targetId
              ? { ...e, deps: e.deps.filter((d) => d !== sourceId) }
              : e
          ),
        };
      }),
    }));
    get().saveState();
  },

  addBlock: (projectId, expId, block) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          exps: p.exps.map((e) =>
            e.id === expId ? { ...e, blocks: [...e.blocks, { ...block, id: block.id || crypto.randomUUID() }] } : e
          ),
        };
      }),
    }));
    get().saveState();
  },

  removeBlock: (projectId, expId, blockIndex) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          exps: p.exps.map((e) => {
            if (e.id !== expId) return e;
            const updated = [...e.blocks];
            updated.splice(blockIndex, 1);
            return { ...e, blocks: updated };
          }),
        };
      }),
    }));
    get().saveState();
  },

  updateBlockText: (projectId, expId, blockIndex, text) => {
    set((state) => ({
      projects: state.projects.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          exps: p.exps.map((e) => {
            if (e.id !== expId) return e;
            const updated = [...e.blocks];
            const target = updated[blockIndex];
            if (target && target.type === 'txt') {
              updated[blockIndex] = { ...target, text };
            }
            return { ...e, blocks: updated };
          }),
        };
      }),
    }));
    get().saveState();
  },

  uploadMediaFile: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/lab/upload', {
      method: 'POST',
      body: formData,
    });
    if ([502, 503, 504].includes(res.status)) {
      throw new Error(`Upload service unavailable (${res.status}). Make sure the backend is running on port 8000; start both services with bash start-dev.sh.`);
    }
    if (!res.ok) throw new Error(`Upload failed (${res.status}). Please try again.`);
    const data = await res.json();
    if (!data.url) throw new Error('The server did not return an uploaded file URL.');
    const ext = file.name.toLowerCase();
    const defaultFormat = ext.endsWith('.nd2')
      ? 'Nikon ND2'
      : ext.match(/\.tiff?$/i) ? 'TIFF' : undefined;
    return {
      url: data.url,
      filename: data.filename || file.name,
      content_type: data.content_type || file.type || 'application/octet-stream',
      size: data.size ?? file.size,
      preview_url: data.preview_url,
      raw_url: data.raw_url || data.url,
      format: data.metadata?.format || defaultFormat,
      metadata: data.metadata,
    };
  },
}));
