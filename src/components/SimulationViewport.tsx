import { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, Minus, Plus } from 'lucide-react';
import type { RobotConfig, RobotSnapshot, World } from '../core/types';
import { drawWorld, type Camera, type RenderOptions } from '../rendering/drawWorld';

interface Props { markers?: RenderOptions['markers']; world: World; robots: RobotSnapshot[]; robotConfig: RobotConfig; selectedId: string | null; onSelect: (id: string) => void; showSensors: boolean; showFootprint?: boolean; showTrails: boolean; showLabels: boolean; robotColors?: Readonly<Record<string, string>>; referenceRoute?: RenderOptions['referenceRoute'] }
export function SimulationViewport({ world, robots, robotConfig, selectedId, onSelect, showSensors, showFootprint, showTrails, showLabels, robotColors, referenceRoute, markers }: Props) {
  const container = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 800, height: 500 });
  const [camera, setCamera] = useState<Camera>({ x: 30, y: 30, scale: .7 });
  const pointer = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const fit = useCallback(() => {
    const width = size.width - Math.min(64, size.width / 2);
    const height = size.height - Math.min(62, size.height / 2);
    const scale = Math.min(width / world.width, height / world.height);
    setCamera({ scale, x: (size.width - world.width * scale) / 2, y: (size.height - world.height * scale) / 2 });
  }, [size, world.width, world.height]);
  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const rect = entry?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) setSize({ width: rect.width, height: rect.height });
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(fit, [fit, world.id]);
  useEffect(() => { const element = canvas.current; if (!element) return; const ratio = window.devicePixelRatio || 1; element.width = Math.round(size.width * ratio); element.height = Math.round(size.height * ratio); const ctx = element.getContext('2d'); if (!ctx) return; ctx.setTransform(ratio, 0, 0, ratio, 0, 0); drawWorld(ctx, size.width, size.height, world, robots, robotConfig, camera, { selectedId, showSensors, showFootprint, showTrails, showLabels, robotColors, referenceRoute, markers }); }, [size, world, robots, robotConfig, camera, selectedId, showSensors, showFootprint, showTrails, showLabels, robotColors, referenceRoute, markers]);
  const zoom = useCallback((factor: number, x = size.width / 2, y = size.height / 2) => setCamera(previous => { const scale = Math.min(4, Math.max(.15, previous.scale * factor)); const ratio = scale / previous.scale; return { scale, x: x - (x - previous.x) * ratio, y: y - (y - previous.y) * ratio }; }), [size]);
  useEffect(() => { const element = canvas.current; if (!element) return; const wheel = (event: WheelEvent) => { event.preventDefault(); const bounds = element.getBoundingClientRect(); zoom(event.deltaY > 0 ? .9 : 1.1, event.clientX - bounds.left, event.clientY - bounds.top); }; element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel); }, [zoom]);
  return <div className="viewport" ref={container}>
    <canvas ref={canvas} aria-label={`${world.name} robotics simulation. Drag to pan, scroll to zoom. Select a robot to inspect its sensors.`} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pointer.current = { x: event.clientX, y: event.clientY, moved: false }; }} onPointerMove={event => { if (!pointer.current) return; const dx = event.clientX - pointer.current.x, dy = event.clientY - pointer.current.y; if (Math.abs(dx) + Math.abs(dy) > 2) pointer.current.moved = true; setCamera(previous => ({ ...previous, x: previous.x + dx, y: previous.y + dy })); pointer.current.x = event.clientX; pointer.current.y = event.clientY; }} onPointerUp={event => { if (pointer.current && !pointer.current.moved) { const bounds = event.currentTarget.getBoundingClientRect(); const x = (event.clientX - bounds.left - camera.x) / camera.scale, y = (event.clientY - bounds.top - camera.y) / camera.scale; const nearest = robots.reduce<RobotSnapshot | null>((best, robot) => !best || Math.hypot(robot.state.x - x, robot.state.y - y) < Math.hypot(best.state.x - x, best.state.y - y) ? robot : best, null); if (nearest && Math.hypot(nearest.state.x - x, nearest.state.y - y) < robotConfig.radius + 18 / camera.scale) onSelect(nearest.state.id); } pointer.current = null; }} onPointerCancel={() => { pointer.current = null; }} />
    <div className="viewport-caption"><span className="live-dot" /><span>2D PHYSICS WORLD</span><span className="viewport-coordinate">{world.width} × {world.height}</span></div>
    {!robotColors && <div className="viewport-legend"><span><i className="legend-agent" />Population</span><span><i className="legend-selected" />Selected</span><span><i className="legend-goal" />Target</span></div>}
    <div className="viewport-controls"><button className="button-icon" onClick={() => zoom(.8)} title="Zoom out" aria-label="Zoom out"><Minus size={15} /></button><span>{Math.round(camera.scale * 100)}%</span><button className="button-icon" onClick={() => zoom(1.25)} title="Zoom in" aria-label="Zoom in"><Plus size={15} /></button><span className="control-divider" /><button className="button-icon" onClick={fit} title="Fit world" aria-label="Fit world"><Crosshair size={16} /></button></div>
  </div>;
}
