import { AcademySession, type AcademyOutcome, type ActivityId, type LiveAcademyOutcome, type prepareAcademy } from './Academy';
import type { Blueprint } from '../garage/Blueprint';

type Setup = ReturnType<typeof prepareAcademy>;
export type ResultOrigin = 'local' | 'imported' | 'example';
export interface AcademyDraft {
  chassis: Blueprint['chassis'];
  fitMotor: Blueprint['motor'];
  fan: 180 | 270 | 360;
  motor: 'balanced' | 'sprint';
  mutationSeed: string;
  evaluationCase: number;
  source: 'recommended' | 'draft' | 'recorded';
  recordedDesign?: Blueprint;
  trialBattery: Blueprint['battery'] | 'selected';
  trialMotor: Blueprint['motor'] | 'selected';
}
const defaults: AcademyDraft = {
  chassis:'compact', fitMotor:'balanced', fan:270, motor:'sprint', mutationSeed:'7', evaluationCase:1,
  source:'recommended', trialBattery:'selected', trialMotor:'selected',
};
function recordedDraft(outcome:AcademyOutcome): AcademyDraft {
  const first = outcome.reports[0].deployment;
  const second = outcome.reports[1]?.deployment;
  const evaluationIndex = first.controller.kind === 'neural' ? first.controller.training?.plan.evaluation
    .findIndex(plan => plan.scenarioId === second?.plan.scenarioId) : undefined;
  return {
    ...defaults, recordedDesign:first.blueprint, source:'recorded', chassis:first.blueprint.chassis, fitMotor:first.blueprint.motor,
    fan:outcome.activity === 'scan' ? second.blueprint.fov as AcademyDraft['fan'] : defaults.fan,
    motor:outcome.activity === 'power' ? second.blueprint.motor as AcademyDraft['motor'] : defaults.motor,
    mutationSeed:String(outcome.mutationSeed ?? 7), evaluationCase:evaluationIndex === undefined || evaluationIndex < 0 ? 1 : evaluationIndex,
  };
}

interface Run {
  session: AcademySession;
  draft: AcademyDraft;
  previous?: AcademyOutcome;
}
export interface Measurement extends Run {
  key: number;
  outcome: LiveAcademyOutcome;
  saveState: 'unsaved' | 'saving' | 'saved';
  saveError: string;
}

/** Bounded, tab-session workbench. Durable evidence still belongs to the personal Garage. */
export class AcademyDesk {
  activity: ActivityId = 'fit';
  archive: {outcome:AcademyOutcome; origin:ResultOrigin; key:number; draft:AcademyDraft; previous?:AcademyOutcome} | null = null;
  measured: Measurement | null = null;
  job: Run | null = null;
  playing = false;
  speed = 1;
  context = 0;
  private drafts = new Map<ActivityId,AcademyDraft>();
  private remainder = 0;
  private revision = 0;
  private listeners = new Set<() => void>();
  readonly snapshot = () => this.revision;
  readonly subscribe = (listener:() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private changed() { this.revision++; this.listeners.forEach(listener => listener()); }
  bindUnload() {
    const warn = (event:BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    let armed = false;
    const sync = () => {
      const needed = !!this.measured && this.measured.saveState !== 'saved';
      if (needed && !armed) window.addEventListener('beforeunload', warn);
      if (!needed && armed) window.removeEventListener('beforeunload', warn);
      armed = needed;
    };
    sync();
    const unsubscribe = this.subscribe(sync);
    return () => { unsubscribe(); window.removeEventListener('beforeunload', warn); };
  }
  get draft() { return this.drafts.get(this.activity) ?? defaults; }
  get locked() { return !!this.job && this.job.session.setup.activity === this.activity && !this.archive; }
  select(activity:ActivityId, outcome:AcademyOutcome | null = null, origin:ResultOrigin = 'local', previous?:AcademyOutcome) {
    this.context++;
    this.playing = false;
    this.activity = activity;
    if (outcome) this.drafts.set(activity, recordedDraft(outcome));
    this.archive = outcome ? {outcome,origin,key:this.context,draft:this.draft,previous} : null;
    this.changed();
  }
  edit(change:Partial<AcademyDraft>) {
    if (this.locked) return;
    this.drafts.set(this.activity, {...this.draft,...change});
    this.context++;
    this.changed();
  }
  setSpeed(speed: number) {
    if (![1,4,8].includes(speed)) throw new Error('Unknown observation speed.');
    this.speed = speed;
    this.changed();
  }
  start(setup:Setup) {
    if (this.job) throw new Error('Finish or cancel the paused run first.');
    if (this.measured && this.measured.saveState !== 'saved') throw new Error('Save or discard the measured result first.');
    if (setup.activity !== this.activity) throw new Error('The selected activity changed.');
    const previous = this.archive?.outcome ?? this.measured?.outcome;
    this.job = { session:new AcademySession(setup),draft:this.draft,previous:previous?.activity === this.activity ? previous : undefined };
    this.context++;
    this.archive = null;
    this.remainder = 0;
    this.playing = true;
    this.changed();
  }
  advance(ticks:number) {
    const run = this.job;
    if (!run || !this.playing) return false;
    const session = run.session;
    const before = session.executedTicks;
    const grant = ticks + this.remainder;
    session.advance(grant, true);
    // Publish the last frame of each case. Account for its unused slice on the next grant.
    this.remainder = grant - (session.executedTicks - before);
    if (session.result) {
      this.measured = {...run,key:this.context,outcome:session.result,saveState:'unsaved',saveError:''};
      this.job = null;
      this.remainder = 0;
      this.playing = false;
    }
    this.changed();
    return this.playing;
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.changed();
  }
  leave() { this.context++; this.pause(); }
  resume() {
    if (this.locked && !this.playing) { this.playing = true; this.changed(); }
  }
  cancel() {
    this.context++;
    this.job?.session.cancel();
    this.job = null;
    this.remainder = 0;
    this.playing = false;
    this.changed();
  }
  discard(measurement:Measurement) {
    if (this.measured !== measurement || measurement.saveState === 'saving') return false;
    this.measured = null;
    this.changed();
    return true;
  }
  async save(measurement:Measurement, write:(value:LiveAcademyOutcome) => Promise<unknown>) {
    if (this.measured !== measurement || measurement.saveState === 'saving') return false;
    if (measurement.saveState === 'saved') return true;
    measurement.saveState = 'saving';
    measurement.saveError = '';
    this.changed();
    try {
      await write(measurement.outcome);
      measurement.saveState = 'saved';
      return true;
    } catch (error) {
      measurement.saveState = 'unsaved';
      measurement.saveError = error instanceof Error ? error.message : 'The Garage save failed. Export your result or retry.';
      return false;
    } finally { this.changed(); }
  }
}
