import { MissionTrainer } from '../missionTraining/Training';
import { validateTrainingPlan } from '../missionTraining/TrainingPlan';
import type { TrainingRequest, TrainingReply } from '../missionTraining/workerProtocol';

let trainer: MissionTrainer | null = null;
let job = 0;

// One response per request. The host grants the next chunk only while playing.
self.onmessage = ({ data }: MessageEvent<TrainingRequest>) => {
  try {
    if (data.command === 'baseline') {
      job = data.job;
      trainer = new MissionTrainer(validateTrainingPlan(data.plan));
      trainer.startBaseline();
    } else {
      if (data.job !== job || !trainer) return;
      if (data.command === 'advance') trainer.advance(1024);
      else if (data.command === 'evolve') trainer.startEvolution();
      else if (data.command === 'evaluate') trainer.startEvaluation();
      else trainer.cancel();
    }
    self.postMessage({ job, type: 'progress', snapshot: trainer.snapshot(), preview: trainer.preview() } satisfies TrainingReply);
  } catch (error) {
    trainer = null;
    self.postMessage({ job: data.job, type: 'error', message: error instanceof Error ? error.message : 'Mission training failed.' } satisfies TrainingReply);
  }
};
