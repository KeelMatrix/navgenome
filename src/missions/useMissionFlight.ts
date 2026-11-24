import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { wheelCommand } from '../garage/Playground';
import type { CampaignSession } from './CampaignStorage';
import { advanceMissionReplay, diagnoseMissionReplay } from './Evidence';
import { MissionRunner, type FrozenDeployment, type MissionReport } from './MissionRunner';

interface Flight {
  runner: MissionRunner;
  deployment: FrozenDeployment;
  recording: MissionReport | null;
}

export function useMissionFlight(campaign: CampaignSession) {
  const active = useRef<Flight | null>(null);
  const held = useRef(new Set<string>());
  const [flight, setFlight] = useState<Flight | null>(null);
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<MissionReport | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<ReturnType<typeof diagnoseMissionReplay> | null>(null);
  const [error, setError] = useState('');
  const [, refresh] = useReducer(n => n + 1, 0);
  const mounted = useRef(false);

  const finish = useCallback((job: Flight) => {
    if (active.current !== job) return;
    active.current = null;
    held.current.clear();
    const report = job.runner.report();
    if (!job.recording) {
      const id = campaign.record(report);
      if (mounted.current) setAttemptId(id);
      void campaign.flush().then(() => { if (mounted.current) refresh(); });
    }
    if (mounted.current) {
      setPlaying(false);
      setResult(report);
      setDiagnosis(job.recording ? diagnoseMissionReplay(job.recording, report) : null);
    }
  }, [campaign]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const job = active.current;
      if (job) { job.runner.stop('interrupted'); finish(job); }
    };
  }, [finish]);

  const pause = useCallback(() => { held.current.clear(); setPlaying(false); }, []);
  useEffect(() => {
    if (!playing || !flight) return;
    let id = 0, previous = performance.now(), remainder = 0;
    const isPractice = flight.deployment.mode === 'practice' && !flight.recording;
    const animate = (now: number) => {
      if (active.current !== flight) return;
      if (document.hidden) { pause(); return; }
      const elapsed = Math.max(0, Math.min(0.1, (now - previous) / 1000));
      previous = now;
      remainder += elapsed * (isPractice ? 1 : 4) / flight.deployment.robot.fixedDt;
      const ticks = Math.floor(remainder);
      remainder -= ticks;
      try {
        if (ticks > 0) {
          if (flight.recording) advanceMissionReplay(flight.runner, flight.recording, ticks);
          else flight.runner.advance(ticks, isPractice ? wheelCommand(held.current) : undefined);
          refresh();
        }
        if (flight.runner.status !== 'running') finish(flight);
        else id = requestAnimationFrame(animate);
      } catch (e) {
        flight.runner.stop('interrupted');
        finish(flight);
        setError(e instanceof Error ? e.message : 'Flight interrupted.');
      }
    };
    const visibility = () => { if (document.hidden) pause(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', pause);
    id = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(id);
      held.current.clear();
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [flight, playing, pause, finish]);

  function launch(deployment: FrozenDeployment, recording: MissionReport | null = null) {
    if (active.current) return;
    const job = { runner: new MissionRunner(deployment), deployment, recording };
    if (!recording) campaign.begin(deployment);
    active.current = job;
    setFlight(job); setResult(null); setAttemptId(null); setDiagnosis(null); setError(''); setPlaying(true);
  }

  function cancel() {
    const job = active.current;
    if (!job) return;
    if (job.recording) {
      active.current = null;
      held.current.clear(); setPlaying(false); setFlight(null);
      return;
    }
    job.runner.stop('cancelled');
    finish(job);
  }

  function resetView() {
    if (active.current) return;
    setFlight(null); setResult(null); setAttemptId(null); setDiagnosis(null); setError('');
  }
  return { flight, result, attemptId, diagnosis, playing, busy: !!active.current, held, launch, cancel, resetView,
    error, pause, resume: () => { if (active.current) setPlaying(true); } };
}
