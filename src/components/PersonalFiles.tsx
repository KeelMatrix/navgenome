import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { activityDefinition, type AcademyOutcome } from '../academy/Academy';
import { parseAcademyFile } from '../academy/AcademyEvidence';
import { parseMissionReport } from '../missions/Evidence';
import type { MissionReport } from '../missions/MissionRunner';
import { parseTrainingArtifact, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { LIBRARY_LIMITS } from '../personal/LibraryData';
import type { PersonalLibrary } from '../personal/PersonalLibrary';

export function downloadPersonal(raw: string, filename: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type Preview =
  | { kind: 'investigation'; value: AcademyOutcome }
  | { kind: 'collection'; value: ReturnType<PersonalLibrary['previewImport']> }
  | { kind: 'controller'; value: TrainingArtifact }
  | { kind: 'attempt'; value: MissionReport };

export function PersonalFiles({ library }: { library: PersonalLibrary }) {
  const input = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState('');
  const [reading, setReading] = useState(false), [adopting, setAdopting] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  useEffect(() => () => { sequence.current++; }, []);
  async function read(file?: File) {
    if (!file) return;
    const token = ++sequence.current;
    setError(''); setNotice(''); setReading(true);
    try {
      if (file.size > LIBRARY_LIMITS.bytes) throw new Error('Choose a Garage collection of 3 MiB or less.');
      const raw = await file.text();
      if (token !== sequence.current) return;
      const format = JSON.parse(raw)?.format;
      let next: Preview, title = '';
      if (format === 'navgenome-personal-garage') next = { kind:'collection', value:library.previewImport(raw) };
      else if (format === 'navgenome-academy-investigation') next = { kind:'investigation', value:parseAcademyFile(raw) };
      else if (format === 'navgenome-mission-attempt') {
        const report = parseMissionReport(raw);
        next = { kind:'attempt', value:report }; title = report.deployment.plan.title + ' · ' + report.status;
      } else if (format === 'navgenome-mission-controller') {
        const file = parseTrainingArtifact(raw);
        next = { kind:'controller', value:file }; title = file.plan.blueprint.name + ' ' + file.champion.id;
      } else throw new Error('Choose a Garage collection, Academy investigation, mission-trained controller or mission attempt. Open blueprint files in the workshop.');
      setPreview(next); setName(title);
    } catch (cause) { if (token === sequence.current) setError(cause instanceof Error ? cause.message : 'Could not read this file.'); }
    finally { if (token === sequence.current) setReading(false); }
  }
  async function adopt() {
    if (!preview) return;
    setAdopting(true); setError('');
    try {
      if (preview.kind === 'collection') await library.adopt(preview.value,preview.value.conflicts.length ? 'keep-both' : 'reject');
      else if (preview.kind === 'attempt') await library.saveAttempt(name,preview.value,'imported');
      else if (preview.kind === 'investigation') await library.importAcademy(preview.value);
      else await library.saveController(name,preview.value,'imported');
      setPreview(null); setNotice('Saved imported evidence to your Garage. Earned progress stays local to its original workflow.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Import failed. Review the file and retry.'); }
    finally { setAdopting(false); }
  }
  return <section className="personal-files" aria-labelledby="collection-files-title">
    <h3 id="collection-files-title">Portable collection</h3>
    <p>Export the robots, controllers and pinned evidence together. Preview a collection, investigation, controller or flight before adding it.</p>
    <p>Up to 12 robots, 12 revisions per robot, 6 named controllers, 40 pinned flights and 20 saved investigations share 3 MiB. Saved entries stay until you remove them.</p>
    <p>Earlier saved work opens in its original workspace. Use the workshop for blueprint files, Missions for recent flights, Mission training for the retained champion, and Transfer lab for the benchmark notebook.</p>
    <div className="personal-actionbar">
      <button className="button" onClick={() => { try { downloadPersonal(library.export(), 'navgenome-personal-garage.json'); } catch (cause) { setError(String(cause)); } }}><Download size={15}/> Export personal collection</button>
      <button className="button" disabled={adopting} onClick={() => input.current?.click()}><Upload size={15}/> Preview import</button>
      <input ref={input} type="file" hidden accept=".json,application/json" aria-label="Personal Garage JSON" onChange={e=>{ void read(e.target.files?.[0]); e.target.value=''; }}/>
    </div>
    {reading && <p role="status">Validating file…</p>}
    {preview && <section className="personal-import" aria-label="Import preview"><h4>Import preview</h4>
      {preview.kind === 'collection' ? <>
        <p>{preview.value.data.robots.length} robots · {preview.value.data.controllers.length} controllers · {preview.value.data.attempts.length} flights · {preview.value.data.investigations.length} investigations</p>
        {preview.value.conflicts.length > 0 && <><p>Overlapping IDs require separate copies. Existing entries keep their identities.</p><ul>{preview.value.conflicts.map(c => <li key={c}>{c}</li>)}</ul></>}
      </> : preview.kind === 'investigation' ? <p>{activityDefinition(preview.value.activity).title} · {preview.value.reports.length} frozen flights · rules v{preview.value.rulesVersion}</p> : <>
        {preview.kind === 'controller' ? <p>{preview.value.plan.blueprint.name} · {preview.value.plan.architecture.inputs} → {preview.value.plan.architecture.hidden} → 2 · {preview.value.coreEngine}</p>
          : <p>{preview.value.deployment.blueprint.name} · {preview.value.deployment.plan.title} · {preview.value.status} · {preview.value.coreEngine}</p>}
        <label className="garage-field">Imported evidence name<input maxLength={64} value={name} onChange={e => setName(e.target.value)}/></label>
      </>}
      <p>Imported history remains available for inspection. Running a new eligible activity earns local progress.</p>
      <div className="personal-actionbar"><button className="button button-primary" disabled={reading || adopting} onClick={() => void adopt()}>{preview.kind === 'collection' && preview.value.conflicts.length ? 'Keep both and import' : 'Add imported evidence'}</button>
        <button className="button" disabled={adopting} onClick={() => { sequence.current++; setReading(false); setPreview(null); setError(''); }}>Discard preview</button></div>
    </section>}
    {error && <p className="garage-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
