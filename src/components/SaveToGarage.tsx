import { useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';

export function SaveToGarage({ label, field, initialName, save, success, disabled = false }: {
  label: string; field: string; initialName: string; save: (name: string) => Promise<unknown>; success: string; disabled?: boolean;
}) {
  const [name, setName] = useState(initialName.slice(0, 48));
  const [state, setState] = useState<'ready' | 'writing' | 'saved' | 'error'>('ready');
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === 'writing' || disabled) return;
    setState('writing');
    try { await save(name.trim()); setState('saved'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save this item. Export it before leaving.'); setState('error'); }
  }
  return <form className="mission-actions garage-save-form" onSubmit={e => void submit(e)}>
    <label>{field}<input required maxLength={48} value={name} disabled={state === 'writing'} onChange={e => { setName(e.target.value); setState('ready'); }}/></label>
    <button className="button" type="submit" disabled={!name.trim() || disabled || state === 'writing' || state === 'saved'}><Save size={14}/>{state === 'writing' ? 'Saving…' : label}</button>
    {state === 'saved' && <p role="status">{success}</p>}
    {state === 'error' && <p className="mission-warning" role="alert">{error}</p>}
  </form>;
}
