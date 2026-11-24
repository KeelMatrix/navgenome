import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Blueprint } from '../garage/Blueprint';
import type { MissionPlan } from '../missions/Plan';
import { TrainingShelf } from '../missionTraining/TrainingStorage';
import { PersonalLibrary } from './PersonalLibrary';

/** Shared owners survive workspace changes. The workshop draft remains editable while storage opens. */
export function usePersonalGarage(initialDraft: Blueprint) {
  const [library] = useState(() => new PersonalLibrary());
  const [shelf] = useState(() => new TrainingShelf());
  const [draft, updateDraft] = useState(initialDraft);
  const touched = useRef(false);
  const setDraft = useCallback((next: Blueprint) => { touched.current = true; updateDraft(next); }, []);
  const preserveDraft = useCallback(() => { touched.current = true; }, []);
  const state = useSyncExternalStore(library.subscribe, library.snapshot);
  const restored = useRef(false);
  useEffect(() => { void library.load(); }, [library]);
  useEffect(() => {
    if (!state.ready || restored.current) return;
    restored.current = true;
    const selected = state.data.robots.find(r => r.id === state.data.selectedRobotId && !r.archived);
    if (!touched.current && selected) updateDraft(selected.blueprint);
  }, [state.ready, state.data]);
  const inspectTasks = useCallback((plans: readonly MissionPlan[]) => { void shelf.markTasksInspected(plans); }, [shelf]);
  // Adoption preserves exposure independently from item names, removal, or import provenance.
  const exposed = useRef(new WeakSet<object>());
  useEffect(() => {
    const tasks: MissionPlan[] = [];
    for (const row of state.data.controllers) {
      if (exposed.current.has(row.artifact)) continue;
      exposed.current.add(row.artifact);
      tasks.push(...row.artifact.plan.training, ...row.artifact.plan.evaluation.slice(0, row.artifact.evaluation.length));
    }
    for (const row of state.data.attempts) {
      if (exposed.current.has(row.report)) continue;
      exposed.current.add(row.report);
      tasks.push(row.report.deployment.plan);
    }
    if (tasks.length) inspectTasks(tasks);
  }, [state.data, inspectTasks]);
  return { library, shelf, draft, setDraft, preserveDraft, inspectTasks, data: state.data };
}
