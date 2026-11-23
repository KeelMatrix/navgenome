import { lidarRayAngle } from '../sensors/LidarSensor';
import { Bot, CircleDot, Navigation, Radio, Waves } from 'lucide-react';
import type { RobotConfig, RobotSnapshot } from '../core/types';
interface Props { robot: RobotSnapshot | undefined; robotConfig: RobotConfig; controllerType: string }
function WheelMeter({ value, max, label }: { value: number; max: number; label: string }) { const ratio = Math.min(1, Math.abs(value) / max); return <div className="wheel-meter"><div><span>{label}</span><strong>{value.toFixed(1)}<small> u/s</small></strong></div><div className="wheel-track"><i style={{ width: `${ratio * 50}%`, left: value < 0 ? `${50 - ratio * 50}%` : '50%' }}/></div></div>; }
function LidarFan({ readings, config }: { readings: number[]; config: RobotConfig }) {
  const surround = config.lidarFov > Math.PI, centerY = surround ? 57 : 100, radius = surround ? 47 : 88;
  return <svg className="sensor-fan" viewBox="0 0 220 114" role="img" aria-label="Live lidar distances relative to the robot's heading">
    <defs><radialGradient id="sensor-glow"><stop stopColor="#e8bc6a" stopOpacity=".09"/><stop offset="1" stopColor="#e8bc6a" stopOpacity="0"/></radialGradient></defs>
    {surround ? <circle cx="110" cy={centerY} r={radius} fill="url(#sensor-glow)"/> : <path d="M22 100A88 88 0 0 1 198 100Z" fill="url(#sensor-glow)"/>}
    {[1 / 3, 2 / 3, 1].map(part => surround ? <circle key={part} cx="110" cy={centerY} r={radius * part} fill="none" stroke="#293642" strokeDasharray="2 4"/> : <path key={part} d={`M${110 - radius * part} ${centerY} A${radius * part} ${radius * part} 0 0 1 ${110 + radius * part} ${centerY}`} fill="none" stroke="#293642" strokeDasharray="2 4"/>)}
    <path d={`M${110 - radius - 7} ${centerY}H${110 + radius + 7}M110 ${centerY - radius - 6}V${centerY + (surround ? radius + 6 : 5)}`} stroke="#26323d" strokeDasharray="2 5"/>
    {readings.map((value, index) => {
      const angle = lidarRayAngle(-Math.PI / 2, readings.length, config.lidarFov, index);
      const x = 110 + Math.cos(angle) * radius * value, y = centerY + Math.sin(angle) * radius * value;
      return <g key={index}><line x1="110" y1={centerY} x2={x} y2={y} stroke={value < .2 ? '#ed8b69' : '#d9ac62'} strokeOpacity=".6"/><circle cx={x} cy={y} r="2" fill={value < .2 ? '#ed8b69' : '#efc17a'}/></g>;
    })}
    <circle cx="110" cy={centerY} r="7" fill="#26333d" stroke="#eab46b"/><path d={`M110 ${centerY - 7}L107 ${centerY - 1}H113Z`} fill="#f0bd78"/>
  </svg>;
}
export function RobotInspector({ robot, robotConfig, controllerType }: Props) {
  const state = robot?.state;
  return <aside className="inspector-panel panel"><div className="panel-heading"><span><Bot size={16}/> Robot inspector</span><span className="micro-tag gold">LIVE</span></div>
    <div className="robot-identity"><div className="robot-avatar"><Bot size={23}/></div><div><strong>{state?.id ?? 'Select a robot'}</strong><span>{controllerType}</span></div><span className={`robot-state ${state?.goalReached ? 'reached' : ''}`}>{state?.goalReached ? 'GOAL' : state?.terminationReason === 'battery' ? 'EMPTY' : state?.terminationReason === 'step-budget' ? 'STEP LIMIT' : state ? 'ACTIVE' : 'IDLE'}</span></div>
    <div className="inspector-section"><div className="section-label"><span><Radio size={13}/> SENSOR ARRAY</span><span>{robotConfig.lidarCount} RAYS</span></div>
      <LidarFan readings={robot?.observation.lidar ?? []} config={robotConfig}/>
      <div className="sensor-readings">{(robot?.observation.lidar ?? []).map((reading, index) => <div key={index} title={`Ray ${index + 1}: ${(reading * robotConfig.lidarRange).toFixed(1)} units`}><i style={{ height: `${Math.max(3, reading * 28)}px`, background: reading < .2 ? '#e88e6c' : undefined }}/><span>{index + 1}</span></div>)}</div>
      <div className="sensor-scale"><span>0 u</span><span>{robotConfig.lidarRange} u max range</span></div>
    </div>
    <div className="inspector-section"><div className="section-label"><span><Waves size={13}/> DIFFERENTIAL DRIVE</span></div><WheelMeter value={(state?.leftWheel ?? 0) * robotConfig.maxWheelSpeed} max={robotConfig.maxWheelSpeed} label="Left wheel"/><WheelMeter value={(state?.rightWheel ?? 0) * robotConfig.maxWheelSpeed} max={robotConfig.maxWheelSpeed} label="Right wheel"/></div>
    <div className="inspector-section telemetry"><div className="section-label"><span><Navigation size={13}/> TELEMETRY</span></div><dl><div><dt>Heading</dt><dd>{state ? (((state.heading * 180 / Math.PI) % 360 + 360) % 360).toFixed(1) : '—'}<small>°</small></dd></div><div><dt>Linear velocity</dt><dd>{state?.linearVelocity.toFixed(1) ?? '—'}<small> u/s</small></dd></div><div><dt>Angular velocity</dt><dd>{state?.angularVelocity.toFixed(2) ?? '—'}<small> rad/s</small></dd></div><div><dt>Target distance</dt><dd>{state?.goalDistance.toFixed(1) ?? '—'}<small> u</small></dd></div><div><dt>Distance traveled</dt><dd>{state?.distanceTraveled.toFixed(1) ?? '—'}<small> u</small></dd></div><div><dt>Collisions (total)</dt><dd className={state?.collisions ? 'text-orange' : ''}>{state?.collisions ?? '—'}</dd></div><div><dt>Battery remaining</dt><dd>{state?.energyRemaining.toFixed(1) ?? '—'}<small> / {robotConfig.batteryCapacity} EU</small></dd></div><div><dt>Episode step</dt><dd>{state?.steps ?? '—'}<small> / {robotConfig.maxSteps}</small></dd></div></dl></div>
    <div className="robot-fitness"><span><CircleDot size={14}/> Current fitness</span><strong>{robot?.fitness.toFixed(1) ?? '—'}</strong></div>
  </aside>;
}
