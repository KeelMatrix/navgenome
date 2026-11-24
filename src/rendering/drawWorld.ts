import { lidarRayAngle } from '../sensors/LidarSensor';
import type { RobotConfig, RobotSnapshot, Vec2, World } from '../core/types';

export interface Camera { x: number; y: number; scale: number }
export interface FieldMarker extends Vec2 { radius: number; symbol: string; label: string; status: 'complete' | 'active' | 'waiting' }
export interface RenderOptions { markers?: readonly FieldMarker[]; selectedId: string | null; showSensors: boolean; showFootprint?: boolean; showTrails: boolean; showLabels: boolean; robotColors?: Readonly<Record<string, string>>; referenceRoute?: { path: readonly Vec2[]; clearanceRadius: number } }

export function drawWorld(ctx: CanvasRenderingContext2D, width: number, height: number, world: World, robots: RobotSnapshot[], config: RobotConfig, camera: Camera, options: RenderOptions): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0b121a'; ctx.fillRect(0, 0, width, height);
  ctx.save(); ctx.translate(camera.x, camera.y); ctx.scale(camera.scale, camera.scale);
  ctx.fillStyle = '#0e1721'; ctx.fillRect(0, 0, world.width, world.height);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, world.width, world.height); ctx.clip();
  ctx.lineWidth = 1 / camera.scale;
  for (let x = 0; x <= world.width; x += 30) {
    ctx.strokeStyle = x % 120 === 0 ? '#1b2a37' : '#14222e'; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, world.height); ctx.stroke();
  }
  for (let y = 0; y <= world.height; y += 30) {
    ctx.strokeStyle = y % 120 === 0 ? '#1b2a37' : '#14222e'; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(world.width, y); ctx.stroke();
  }
  for (const obstacle of world.obstacles) {
    ctx.save(); ctx.fillStyle = '#263746'; ctx.strokeStyle = '#425567'; ctx.lineWidth = 1.3 / camera.scale;
    ctx.beginPath();
    if (obstacle.kind === 'rect') ctx.rect(obstacle.x, obstacle.y, obstacle.width, obstacle.height);
    else ctx.arc(obstacle.x, obstacle.y, obstacle.radius, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke(); ctx.clip();
    ctx.strokeStyle = '#364856'; ctx.lineWidth = .6 / camera.scale;
    const left = obstacle.kind === 'rect' ? obstacle.x : obstacle.x - obstacle.radius;
    const top = obstacle.kind === 'rect' ? obstacle.y : obstacle.y - obstacle.radius;
    const ow = obstacle.kind === 'rect' ? obstacle.width : obstacle.radius * 2;
    const oh = obstacle.kind === 'rect' ? obstacle.height : obstacle.radius * 2;
    for (let x = left - oh; x < left + ow; x += 9) { ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + oh, top + oh); ctx.stroke(); }
    ctx.restore();
  }
  world.checkpoints.forEach((checkpoint, index) => {
    ctx.setLineDash([4, 6]); ctx.strokeStyle = '#2b4351'; ctx.lineWidth = 1 / camera.scale;
    ctx.beginPath(); ctx.arc(checkpoint.x, checkpoint.y, checkpoint.radius, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#4b6473'; ctx.font = '10px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillText(String(index + 1).padStart(2, '0'), checkpoint.x, checkpoint.y + 4);
  });
  if (options.referenceRoute && options.referenceRoute.path.length > 1) {
    const { path, clearanceRadius } = options.referenceRoute;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); path.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
    // World-space width shows the clearance swept by the robot and safety margin.
    ctx.strokeStyle = '#e8eef4'; ctx.globalAlpha = .09; ctx.lineWidth = clearanceRadius * 2; ctx.stroke();
    ctx.globalAlpha = .8; ctx.lineWidth = 1.8 / camera.scale;
    ctx.setLineDash([6 / camera.scale, 5 / camera.scale]); ctx.stroke(); ctx.restore();
  }
  const goal = world.goal;
  if (options.markers) drawFieldMarkers(ctx, options.markers, camera.scale);
  else drawGoal(ctx, goal, camera.scale);
  ctx.strokeStyle = '#376377'; ctx.setLineDash([3, 5]); ctx.beginPath(); ctx.arc(world.spawn.x, world.spawn.y, 24, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  if (options.showLabels) {
    ctx.font = '10px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#71b2b3'; ctx.fillText('TARGET', goal.x, goal.y - goal.radius - 18);
    ctx.fillStyle = '#567887'; ctx.fillText('SPAWN', world.spawn.x, world.spawn.y + 43);
  }
  if (options.showTrails) {
    for (const robot of robots) {
      if (robot.trail.length < 2) continue;
      const selected = robot.state.id === options.selectedId;
      const policyColor = options.robotColors?.[robot.state.id];
      ctx.save();
      ctx.strokeStyle = policyColor ?? (selected ? '#f5bc628f' : robot.state.goalReached ? '#52d9b977' : '#4dabc329');
      if (policyColor) ctx.globalAlpha = selected ? .85 : .55;
      ctx.lineWidth = (policyColor ? selected ? 2.5 : 1.8 : selected ? 1.9 : 1) / camera.scale;
      ctx.beginPath(); robot.trail.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)); ctx.stroke();
      ctx.restore();
    }
  }
  const selected = robots.find(robot => robot.state.id === options.selectedId);
  if (options.showSensors && selected) {
    selected.observation.lidar.forEach((distance, index, readings) => {
      const angle = lidarRayAngle(selected.state.heading, readings.length, config.lidarFov, index);
      const length = distance * config.lidarRange;
      const x = selected.state.x + Math.cos(angle) * length, y = selected.state.y + Math.sin(angle) * length;
      ctx.strokeStyle = distance < .18 ? '#f8866a7a' : '#e5b9694d'; ctx.lineWidth = .9 / camera.scale;
      ctx.beginPath(); ctx.moveTo(selected.state.x, selected.state.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = distance < .18 ? '#f8866a' : '#e5b969'; ctx.beginPath(); ctx.arc(x, y, 1.8 / camera.scale, 0, Math.PI * 2); ctx.fill();
    });
    if (config.goalSensing) {
      const angle = selected.state.heading + selected.observation.goalBearing * Math.PI;
      const start = config.radius + 9, end = config.radius + 51;
      const x = selected.state.x + Math.cos(angle) * end, y = selected.state.y + Math.sin(angle) * end;
      ctx.strokeStyle = '#8cd2ac'; ctx.lineWidth = 1.2 / camera.scale; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(selected.state.x + Math.cos(angle) * start, selected.state.y + Math.sin(angle) * start); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#8cd2ac'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - Math.cos(angle - .5) * 7, y - Math.sin(angle - .5) * 7); ctx.lineTo(x - Math.cos(angle + .5) * 7, y - Math.sin(angle + .5) * 7); ctx.closePath(); ctx.fill();
    }
  }
  const sorted = selected ? [...robots.filter(robot => robot !== selected), selected] : robots;
  for (const robot of sorted) {
    const active = robot.state.id === options.selectedId;
    const policyColor = options.robotColors?.[robot.state.id];
    const color = policyColor ?? (active ? '#ffc776' : robot.state.goalReached ? '#5fdfb8' : '#79d7e9');
    ctx.save(); ctx.translate(robot.state.x, robot.state.y); ctx.rotate(robot.state.heading);
    if (active && options.showFootprint === undefined) { ctx.strokeStyle = policyColor ?? '#ffc77675'; ctx.lineWidth = 1 / camera.scale; ctx.beginPath(); ctx.arc(0, 0, config.radius + 6, 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalAlpha = active ? 1 : robot.state.done && !robot.state.goalReached ? .4 : .72;
    ctx.fillStyle = '#132a36'; ctx.strokeStyle = color; ctx.lineWidth = (active ? 1.8 : 1.1) / camera.scale;
    ctx.beginPath(); ctx.arc(0, 0, config.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const r = config.radius;
    ctx.fillStyle = color;
    ctx.fillRect(-r * .38, -r * .88, r * .76, r * .2); ctx.fillRect(-r * .38, r * .68, r * .76, r * .2);
    ctx.fillRect(-r * .65, -r * .3, r * .32, r * .6);
    ctx.beginPath(); ctx.arc(0, 0, r * .23, 0, 2 * Math.PI); ctx.fill();
    ctx.beginPath(); ctx.moveTo(r * .85, 0); ctx.lineTo(r * .35, -r * .23); ctx.lineTo(r * .35, r * .23); ctx.closePath(); ctx.fill();
    if (active && options.showFootprint) {
      ctx.strokeStyle = '#fff3b3'; ctx.lineWidth = 2 / camera.scale;
      ctx.setLineDash([3 / camera.scale, 3 / camera.scale]);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI); ctx.stroke();
    }
    ctx.restore();
    if (robot.state.collisions > 0) {
      ctx.fillStyle = '#ed9877'; ctx.strokeStyle = '#17202a'; ctx.lineWidth = 1 / camera.scale;
      ctx.beginPath(); ctx.arc(robot.state.x + config.radius + 2, robot.state.y - config.radius - 2, 3 / camera.scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (active) { ctx.fillStyle = '#cd9c85'; ctx.font = '9px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.fillText(`${robot.state.collisions} collisions (total)`, robot.state.x + config.radius + 13, robot.state.y + 13); }
    }
    if (options.showLabels) { ctx.fillStyle = policyColor ?? (active ? '#f8c983' : '#83a8b3'); ctx.font = `${active ? 10 : 8}px ui-monospace, monospace`; ctx.textAlign = 'left'; ctx.fillText(robot.state.id.toUpperCase(), robot.state.x + config.radius + 13, robot.state.y - 12); }
  }
  ctx.restore();
  ctx.strokeStyle = '#344a59'; ctx.lineWidth = 1 / camera.scale; ctx.strokeRect(0, 0, world.width, world.height);
  ctx.font = `${9 / camera.scale}px ui-monospace, monospace`; ctx.fillStyle = '#496273'; ctx.textAlign = 'center';
  for (let x = 0; x <= world.width; x += 120) ctx.fillText(String(x), x, -8 / camera.scale);
  ctx.textAlign = 'right'; for (let y = 0; y <= world.height; y += 120) ctx.fillText(String(y), -9 / camera.scale, y + 3 / camera.scale);
  ctx.restore();
}

function drawGoal(ctx: CanvasRenderingContext2D, goal: World['goal'], scale: number) {
  const glow = ctx.createRadialGradient(goal.x, goal.y, 0, goal.x, goal.y, goal.radius * 2.5);
  glow.addColorStop(0, '#41d6bf20'); glow.addColorStop(1, '#41d6bf00'); ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(goal.x, goal.y, goal.radius * 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#46d7b612'; ctx.strokeStyle = '#49d8b9'; ctx.lineWidth = 1.6 / scale;
  ctx.beginPath(); ctx.arc(goal.x, goal.y, goal.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.setLineDash([3, 5]); ctx.strokeStyle = '#49d8b94a'; ctx.beginPath(); ctx.arc(goal.x, goal.y, goal.radius + 8, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = '#66ebce'; ctx.beginPath(); ctx.moveTo(goal.x - 7, goal.y); ctx.lineTo(goal.x + 7, goal.y); ctx.moveTo(goal.x, goal.y - 7); ctx.lineTo(goal.x, goal.y + 7); ctx.stroke();
}

function drawFieldMarkers(ctx: CanvasRenderingContext2D, markers: readonly FieldMarker[], scale: number) {
  ctx.save();
  ctx.textAlign = 'center';
  for (const marker of markers) {
    const { x, y, radius, status } = marker;
    const color = status === 'complete' ? '#a3dec0' : status === 'active' ? '#ffcd7f' : '#a8bdcc';
    ctx.strokeStyle = color;
    ctx.fillStyle = color + '18';
    ctx.lineWidth = (status === 'active' ? 2 : 1) / scale;
    ctx.setLineDash(status === 'waiting' ? [3 / scale, 3 / scale] : []);
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = 'bold ' + 14 / scale + 'px system-ui';
    ctx.fillText(status === 'complete' ? '✓' : marker.symbol, x, y + 5 / scale);
    ctx.font = 'bold ' + 10 / scale + 'px system-ui';
    const labelWidth = ctx.measureText(marker.label).width;
    const labelX = Math.max(labelWidth / 2, x);
    ctx.fillStyle = '#101a23e8';
    ctx.fillRect(labelX - labelWidth / 2 - 2 / scale, y - radius - 15 / scale, labelWidth + 4 / scale, 13 / scale);
    ctx.fillStyle = color;
    ctx.fillText(marker.label, labelX, y - radius - 5 / scale);
  }
  ctx.restore();
}
