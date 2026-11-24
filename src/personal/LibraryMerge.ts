import { validateBlueprint } from '../garage/Blueprint';
import { checkCounts, same, type LibraryData, type RobotCard } from './LibraryData';

export function editableCopy(data: LibraryData): LibraryData {
  return {...data, robots:[...data.robots],controllers:[...data.controllers],attempts:[...data.attempts],investigations:[...data.investigations]};
}
function renamedRobot(row: RobotCard, id: string): RobotCard {
  if (row.id === id) return row;
  const aliases = [...new Set([...row.aliases,row.id])].filter(old => old !== id);
  if (aliases.length > 12) throw new Error('This design has reached its imported identity limit.');
  return {...row,id,aliases,blueprint:validateBlueprint({...row.blueprint,id}),
    revisions:row.revisions.map(b => validateBlueprint({...b,id}))};
}

/** Merge into fresh row arrays. Old rows and exact evidence inside incoming deployments are never rewritten. */
export function mergeLibrary(base: LibraryData, incoming: LibraryData) {
  const data = editableCopy(base);
  const conflicts: string[] = [];
  function insert<T extends {id:string}>(rows:T[], item:T, kind:string, rekey:(id:string)=>T): string {
    for (let suffix = 0; suffix <= rows.length + 1; suffix++) {
      const id = suffix === 0 ? item.id : item.id.slice(0,48) + '-import-' + suffix;
      const candidate = rekey(id);
      const existing = rows.find(row => row.id === id);
      if (!existing) { rows.push(candidate); return id; }
      if (same(existing,candidate)) return id;
      if (suffix === 0) conflicts.push(kind + ' ' + item.id);
    }
    throw new Error('Could not allocate an imported identity.');
  }
  const robotIds = new Map(incoming.robots.map(row =>
    [row.id,insert(data.robots,row,'Robot',id => renamedRobot(row,id))]));
  for (const row of incoming.controllers) {
    insert(data.controllers,row,'Controller',id => ({...row,id,robotId:robotIds.get(row.robotId)!,origin:'imported'}));
  }
  const attemptIds = new Map(incoming.attempts.map(row => [row.id,insert(data.attempts,row,'Attempt',id => ({
    ...row,id,robotId:robotIds.get(row.robotId)!,origin:'imported',
  }))]));
  for (const row of incoming.investigations) {
    insert(data.investigations,row,'Investigation',id => ({...row,id,origin:'imported',earned:false,
      attemptIds:row.attemptIds.map(old => attemptIds.get(old)!)}));
  }
  if (!data.selectedRobotId && incoming.selectedRobotId) data.selectedRobotId = robotIds.get(incoming.selectedRobotId)!;
  checkCounts(data);
  return {data,conflicts};
}
