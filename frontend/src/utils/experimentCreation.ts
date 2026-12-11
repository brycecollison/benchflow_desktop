import type {
  Project,
  Paper,
  Experiment,
  ExperimentStatus,
  PriorityLevel,
  WorkflowPhaseKey,
  Protocol,
  CustomPhase,
} from '../types/lab';
import { promptSelectDialog } from '../store/useDialogStore';
import type { PromptSelectField, PromptResult } from '../store/useDialogStore';
import {
  STATUS_LIST,
  PRIORITY_LIST,
  STATUS_COLORS,
  PRIORITY_COLORS,
} from './colors';
import { ALL_WORKFLOW_PHASES, WORKFLOW_PHASES } from '../types/lab';

export interface PromptCreateExperimentParams {
  project: Project;
  papers: Paper[];
  parentExp?: Experiment;
  title?: string;
  message?: string;
  protocols?: Protocol[];
}

export interface CreatedExperimentData {
  name: string;
  paperId: string;
  status: ExperimentStatus;
  priority: PriorityLevel;
  phases: (WorkflowPhaseKey | string)[];
  /** Custom phase definitions from a protocol template, if one was selected. */
  customPhases?: CustomPhase[];
  /** Built-in phase content/duration from a protocol template, keyed by phase key. */
  builtinPhaseContent?: Record<string, { content?: string; duration?: string }>;
}

/** Selected phases from the multi-select chips; empty by default - phases are created by the
 * user (or come from a protocol template), never pre-selected. */
function parsePhasesValue(raw?: string): WorkflowPhaseKey[] {
  if (!raw) return [];
  const selected = raw.split(',').map((key) => key.trim());
  return ALL_WORKFLOW_PHASES.filter((key) => selected.includes(key));
}

/**
 * Prompts the user to create a new experiment with status, priority, paper and an optional
 * protocol template:
 * 1. Status dropdown defaults to 'Planning'; priority defaults to 'Med'.
 * 2. If the project has exactly one assigned paper, the experiment automatically inherits it.
 * 3. If the project has more than one assigned paper, those papers are displayed in a dropdown
 *    select menu with the paper having the most assigned experiments pre-selected by default.
 * 4. A protocol template (if chosen) populates the experiment's phases; otherwise the user
 *    picks phases manually (none by default).
 */
export async function promptCreateExperiment({
  project,
  papers,
  parentExp,
  title = 'New Experiment',
  message,
  protocols = [],
}: PromptCreateExperimentParams): Promise<CreatedExperimentData | null> {
  // Collect assigned papers for this project
  const assignedPaperIds = new Set<string>([
    ...(project.paperIds || []),
    ...project.exps.map((e) => e.paper).filter(Boolean),
  ]);

  const assignedPapers = papers.filter(
    (p) => !p.archived && assignedPaperIds.has(p.id)
  );

  // Common Status field (default: 'Planning')
  const statusField: PromptSelectField = {
    id: 'status',
    label: 'Status',
    options: STATUS_LIST.map((st) => ({
      value: st,
      label: st,
      color: STATUS_COLORS[st],
    })),
    defaultValue: 'Planning',
  };

  // Common Priority field (default: 'Med')
  const priorityField: PromptSelectField = {
    id: 'priority',
    label: 'Priority',
    options: [
      ...PRIORITY_LIST.map((pr) => ({
        value: pr,
        label: pr,
        color: PRIORITY_COLORS[pr],
      })),
      { value: '', label: 'None' },
    ],
    defaultValue: 'Med',
  };

  // Protocol template: its phases replace the manual phase selection when chosen
  const templateField: PromptSelectField = {
    id: 'template',
    label: 'Protocol Template',
    options: [
      { value: '', label: 'No template' },
      ...protocols.map((p) => ({ value: p.id, label: p.name })),
    ],
    defaultValue: '',
  };

  // Phases field: none selected by default; ignored when a template is chosen
  const phasesField: PromptSelectField = {
    id: 'phases',
    label: 'Phases (ignored when a template is selected)',
    multi: true,
    options: ALL_WORKFLOW_PHASES.map((pk) => ({
      value: pk,
      label: WORKFLOW_PHASES[pk].label,
    })),
    defaultValue: '',
  };

  /** Turn the dialog result into experiment data, applying the selected template if any. */
  const finish = (res: PromptResult, paperId: string): CreatedExperimentData => {
    const base = {
      name: res.value.trim(),
      paperId,
      status: (res.fieldValues?.status as ExperimentStatus) || 'Planning',
      priority: (res.fieldValues?.priority as PriorityLevel) ?? 'Med',
    };
    const template = protocols.find((p) => p.id === (res.fieldValues?.template || ''));
    if (template) {
      const phases: (WorkflowPhaseKey | string)[] = [];
      const customPhases: CustomPhase[] = [];
      const builtinPhaseContent: Record<string, { content?: string; duration?: string }> = {};
      for (const ph of template.phases) {
        if (ph.key) {
          phases.push(ph.key);
          builtinPhaseContent[ph.key] = { content: ph.content || undefined, duration: ph.duration || undefined };
        } else if (ph.name) {
          const id = `phase_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          customPhases.push({
            id,
            name: ph.name,
            content: ph.content || '',
            duration: ph.duration || '',
            completed: false,
            startDate: '',
            endDate: '',
          });
          phases.push(id);
        }
      }
      return { ...base, phases, customPhases, builtinPhaseContent };
    }
    return { ...base, phases: parsePhasesValue(res.fieldValues?.phases) };
  };

  const dialogFields = (extra?: PromptSelectField) =>
    extra ? [statusField, priorityField, extra, templateField, phasesField]
          : [statusField, priorityField, templateField, phasesField];

  // Case 1: Exactly 1 paper assigned -> automatically inherit it
  if (assignedPapers.length === 1) {
    const inheritedPaper = assignedPapers[0];
    const res = await promptSelectDialog({
      title,
      message: message || `Add an experiment to "${project.name}" (Paper: ${inheritedPaper.name}):`,
      placeholder: 'e.g., Western Blot Validation',
      confirmLabel: 'Add Experiment',
      inputLabel: 'Experiment Name',
      selectFields: dialogFields(),
    });

    if (!res || !res.value.trim()) return null;
    return finish(res, inheritedPaper.id);
  }

  // Case 2: More than 1 paper assigned -> show paper dropdown alongside status & priority
  if (assignedPapers.length > 1) {
    // Count existing experiments in this project for each assigned paper
    const paperExpCounts: Record<string, number> = {};
    for (const p of assignedPapers) {
      paperExpCounts[p.id] = 0;
    }
    for (const exp of project.exps) {
      if (exp.paper && paperExpCounts[exp.paper] !== undefined) {
        paperExpCounts[exp.paper]++;
      }
    }

    // Determine the paper with the most assigned experiments
    let defaultPaperId = assignedPapers[0].id;
    let maxCount = -1;
    for (const p of assignedPapers) {
      const count = paperExpCounts[p.id] || 0;
      // Prefer strictly higher count, or if tied, prefer parent experiment's paper
      if (
        count > maxCount ||
        (count === maxCount && parentExp?.paper === p.id)
      ) {
        maxCount = count;
        defaultPaperId = p.id;
      }
    }

    const paperField: PromptSelectField = {
      id: 'paper',
      label: 'Paper',
      options: assignedPapers.map((p) => {
        const count = paperExpCounts[p.id] || 0;
        return {
          value: p.id,
          label: `${p.name} (${count} exp${count === 1 ? '' : 's'})`,
          color: p.color,
        };
      }),
      defaultValue: defaultPaperId,
    };

    const res = await promptSelectDialog({
      title,
      message: message || `Add an experiment to "${project.name}":`,
      placeholder: 'e.g., Western Blot Validation',
      confirmLabel: 'Add Experiment',
      inputLabel: 'Experiment Name',
      selectFields: dialogFields(paperField),
    });

    if (!res || !res.value.trim()) return null;
    return finish(res, res.fieldValues?.paper || defaultPaperId);
  }

  // Case 3: No papers assigned to the project
  const res = await promptSelectDialog({
    title,
    message: message || `Add an experiment to "${project.name}":`,
    placeholder: 'e.g., Western Blot Validation',
    confirmLabel: 'Add Experiment',
    inputLabel: 'Experiment Name',
    selectFields: dialogFields(),
  });

  if (!res || !res.value.trim()) return null;
  return finish(res, '');
}