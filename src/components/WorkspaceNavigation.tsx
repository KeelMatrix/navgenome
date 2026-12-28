import { useRef, useState, type RefObject } from 'react';
import { Activity, BookOpen, ChevronDown, Cpu, FlaskConical, Wrench, Zap } from 'lucide-react';

export type Workspace = 'discover' | 'garage' | 'missions' | 'academy' | 'training' | 'evolution' | 'transfer';
const primary = [['discover', 'Discover', FlaskConical], ['garage', 'Garage', Wrench], ['academy', 'Academy', BookOpen], ['missions', 'Missions', Activity]] as const;
const research = [['training', 'Mission training', Zap], ['evolution', 'Evolution', Cpu], ['transfer', 'Transfer lab', FlaskConical]] as const;

export function WorkspaceNavigation({ navigation, workspace, open }: {
  navigation: RefObject<HTMLElement | null>; workspace: Workspace; open: (next: Workspace) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const currentResearch = research.some(([key]) => key === workspace);
  return <nav ref={navigation} className="workspace-switch" aria-label="Workspace">
    {primary.map(([key,label,Icon]) => <button key={key} aria-pressed={workspace === key} data-current={workspace === key}
      onClick={() => open(key)}><Icon size={15}/>{label}</button>)}
    <div className="research-nav" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false); }}
      onKeyDown={e => { if (e.key === 'Escape' && expanded) { e.preventDefault(); setExpanded(false); trigger.current?.focus(); } }}>
      <button ref={trigger} type="button" data-current={currentResearch} aria-expanded={expanded} aria-controls="research-workspaces"
        onClick={() => setExpanded(!expanded)}><FlaskConical size={15}/>Research tools<ChevronDown size={12}/></button>
      <div id="research-workspaces" className="research-options" hidden={!expanded}>
        {research.map(([key,label,Icon]) => <button key={key} aria-pressed={workspace === key}
          onClick={() => { setExpanded(false); trigger.current?.focus({preventScroll:true}); open(key); }}><Icon size={15}/>{label}</button>)}
      </div>
    </div>
  </nav>;
}
