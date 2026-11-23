import { useEffect, useRef } from 'react';
import type { Blueprint } from '../garage/Blueprint';
import { deriveDesign } from '../garage/Blueprint';
import { lidarRayAngles } from '../sensors/LidarSensor';

export const FINISH_COLORS = { amber: '#ffc067', teal: '#74edcb', indigo: '#a8a3ff' } as const;

export function BlueprintPreview({ design, fan = true, footprint = true, miniature = false }: { design: Blueprint; fan?: boolean; footprint?: boolean; miniature?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      const c = el.getContext('2d'); if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { robot } = deriveDesign(design);
      const ink = FINISH_COLORS[design.finish];
      const s = Math.min(w * (miniature ? .45 : .23), h * (miniature ? .43 : .34)) * (.83 + robot.radius / 55);
      const cx = w * (miniature ? .50 : .48), cy = h * (miniature ? .50 : .52);
      const circle = (x: number, y: number, r: number, fill: string, stroke?: string, weight = 1) => {
        c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fillStyle=fill; c.fill();
        if (stroke) { c.strokeStyle=stroke; c.lineWidth=weight; c.stroke(); }
      };
      const rect = (x: number, y: number, width: number, height: number, rad: number, fill: string, stroke?: string) => {
        c.beginPath(); c.roundRect(x,y,width,height,rad); c.fillStyle=fill; c.fill();
        if (stroke) { c.strokeStyle=stroke; c.lineWidth=.013; c.stroke(); }
      };
      const line = (x: number, y: number, ex: number, ey: number, stroke: string, weight: number) => {
        c.beginPath(); c.moveTo(x,y); c.lineTo(ex,ey); c.strokeStyle=stroke; c.lineWidth=weight; c.stroke();
      };
      c.clearRect(0,0,w,h);
      c.translate(cx, cy); c.scale(s,s);
      const heading = -.55;
      if (!miniature && fan) {
        const reach = 1.42 + robot.lidarRange / 180;
        const scan = c.createRadialGradient(0,0,.4,0,0,reach);
        scan.addColorStop(0,ink+'33'); scan.addColorStop(1,ink+'06');
        c.beginPath(); c.moveTo(0,0); c.arc(0,0,reach,heading - robot.lidarFov/2,heading + robot.lidarFov/2); c.closePath(); c.fillStyle=scan; c.fill();
        c.strokeStyle=ink+'35'; c.lineWidth=.009; c.stroke();
        for (const angle of lidarRayAngles(heading, robot.lidarCount, robot.lidarFov)) {
          const x=Math.cos(angle)*reach,y=Math.sin(angle)*reach;
          line(0,0,x,y,ink+'63',.009); circle(x,y,.017,ink+'c9');
        }
      }
      c.rotate(heading);
      circle(0,.07,1.02,'#050a10aa');
      circle(0,0,.994,'#131e24','#617381',.022);
      circle(0,0,.938,'#26333b','#52626b',.018);
      circle(0,0,.838,'#22303a','#151f28',.025);
      const plate = c.createLinearGradient(-.6,-.55,.6,.65);
      plate.addColorStop(0,ink); plate.addColorStop(.58,ink); plate.addColorStop(1,ink+'85');
      c.beginPath(); c.moveTo(-.62,-.49); c.lineTo(-.2,-.71); c.lineTo(.39,-.63); c.lineTo(.71,-.33); c.lineTo(.78,0); c.lineTo(.67,.38); c.lineTo(.34,.64); c.lineTo(-.22,.7); c.lineTo(-.62,.47); c.closePath(); c.fillStyle=plate;c.fill();c.lineWidth=.025;c.strokeStyle=ink;c.stroke();
      const track = Math.min(.795, robot.wheelbase / (2*robot.radius));
      for (const sign of [-1,1]) {
        const y=sign*track;
        rect(-.40,y-.105,.80,.21,.075,'#0d151b','#a0a9a8');
        for(let i=0;i<8;i++) { const x=-.32+i*.09; line(x,y-.075,x-.025,y+.073,'#52616a',.032); }
        rect(-.17,sign*.52-.054,.38,.108,.032,'#1c2a31');
        for (const x of [-.42,.31]) { circle(x,sign*.41,.038,'#25313a','#a89770',.012); line(x-.018,sign*.41,x+.018,sign*.41,'#bbc2b8',.009); }
      }
      const batteryLength = {light:.28,standard:.37,extended:.49}[design.battery];
      rect(-.72,-batteryLength/2,.41,batteryLength,.053,'#252e32','#6c7575');
      for(let x=-.65;x<-.36;x+=.062) line(x,-batteryLength*.34,x,batteryLength*.34,'#657078',.018);
      rect(.52,-.23,.10,.46,.037,'#31404a');
      for (const y of [-.15,0,.15]) circle(.57,y,.024,'#d5f7d0');
      circle(0,0,.33,'#172328','#e1debb',.026);
      circle(0,0,.264,'#47555a','#19272c',.035);
      circle(0,0,.197,'#16282e','#7a9599',.023);
      circle(0,0,.127,'#2e585f','#86c9c5',.017);
      circle(.037,-.033,.038,'#c5f9e5');
      if (footprint && !miniature) { c.setLineDash([.065,.045]); circle(0,0,1,'transparent','#ecf2ed',.018); c.setLineDash([]); }
      if (!miniature && w >= 520) {
        const point = (x: number,y: number) => ({x:cx+s*(x*Math.cos(heading)-y*Math.sin(heading)),y:cy+s*(x*Math.sin(heading)+y*Math.cos(heading))});
        const labels = [
          { target: point(-.54,0), x:20, y:cy-25, title:'Battery pack', value:robot.batteryCapacity+' EU' },
          { target: point(.05,-.04), x:w-23, y:cy-30, title:'Center scanner', value:robot.lidarCount+' rays · '+design.fov+'°' },
        ];
        c.setTransform(dpr,0,0,dpr,0,0);
        labels.forEach(({target,x,y,title,value},i)=>{
          const end = i ? x-98 : x+80;
          c.strokeStyle='#99a9ad'; c.lineWidth=.8;
          c.beginPath(); c.moveTo(target.x,target.y); c.lineTo(end+(i?-15:15),y+8); c.lineTo(end,y+8); c.stroke();
          circle(target.x,target.y,2.6,ink,'#26343b',1);
          c.textAlign = i ? 'right' : 'left'; c.fillStyle='#dce4e4'; c.font='12px Segoe UI, sans-serif'; c.fillText(title,x,y+4);
          c.fillStyle=ink;c.font='11px Consolas, monospace';c.fillText(value,x,y+19);
        });
      }
    };
    draw();
    const observer = new ResizeObserver(draw); observer.observe(el);
    return () => observer.disconnect();
  }, [design, fan, footprint, miniature]);
  return <canvas ref={canvas} className={miniature ? 'garage-miniature' : 'garage-machine'} aria-hidden={miniature || undefined} role={miniature ? undefined : 'img'} aria-label={miniature ? undefined : `Top view of ${design.name}, circular chassis with two treaded wheels, battery and center LiDAR scanner`}/>;
}
