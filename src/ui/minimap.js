import { INTERIOR_BOUNDS } from '../world/views.js';

const PLAN_W = 540;
const PLAN_H = 540;
const PAD = 38;

export function clearPlan(canvas) {
  canvas.width = 0;
  canvas.height = 0;
}

export function createMinimapTransform(bounds = INTERIOR_BOUNDS) {
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
  const scale = Math.min((PLAN_W - PAD * 2) / spanX, (PLAN_H - PAD * 2) / spanZ);
  const ox = (PLAN_W - spanX * scale) * 0.5;
  const oy = (PLAN_H - spanZ * scale) * 0.5;

  return {
    toCanvas(x, z) {
      return [ox + (x - bounds.minX) * scale, oy + (z - bounds.minZ) * scale];
    },
    toWorld(px, py) {
      return [bounds.minX + (px - ox) / scale, bounds.minZ + (py - oy) / scale];
    },
    scale,
  };
}

export function drawPlan(canvas, pos, footprints, views) {
  if (canvas.width !== PLAN_W || canvas.height !== PLAN_H) {
    canvas.width = PLAN_W;
    canvas.height = PLAN_H;
  }
  const c = canvas.getContext('2d');
  c.fillStyle = '#1b1b1a';
  c.fillRect(0, 0, PLAN_W, PLAN_H);

  const tx = createMinimapTransform(INTERIOR_BOUNDS);

  // Main architectural shell outline
  const [sx0, sy0] = tx.toCanvas(INTERIOR_BOUNDS.minX, INTERIOR_BOUNDS.minZ);
  const [sx1, sy1] = tx.toCanvas(INTERIOR_BOUNDS.maxX, INTERIOR_BOUNDS.maxZ);
  c.fillStyle = '#2d2b27';
  c.fillRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
  c.strokeStyle = '#ad9372';
  c.lineWidth = 3;
  c.strokeRect(sx0, sy0, sx1 - sx0, sy1 - sy0);

  // Auto-extracted room/furniture footprints from the GLB scene
  for (const fp of footprints) {
    const [x0, y0] = tx.toCanvas(fp.minX, fp.minZ);
    const [x1, y1] = tx.toCanvas(fp.maxX, fp.maxZ);
    c.fillStyle = fp.wall ? '#c9b394' : fp.platform ? '#4d463c' : '#7f7566';
    c.fillRect(x0, y0, Math.max(2, x1 - x0), Math.max(2, y1 - y0));
  }

  // Viewpoint markers
  for (const v of views) {
    const [vx, vy] = tx.toCanvas(v.p[0], v.p[2]);
    if (vx < 10 || vx > PLAN_W - 10 || vy < 10 || vy > PLAN_H - 10) continue;
    c.fillStyle = '#ffffff44';
    c.beginPath();
    c.arc(vx, vy, 6, 0, Math.PI * 2);
    c.fill();
  }

  // Current camera position + FOV cone (Three.js yaw=0 faces -Z = up on map)
  const [px, py] = tx.toCanvas(pos[0], pos[2]);
  const cx = Math.min(PLAN_W - 18, Math.max(18, px));
  const cy = Math.min(PLAN_H - 18, Math.max(18, py));
  c.save();
  c.translate(cx, cy);
  c.rotate(-pos[3]);
  c.fillStyle = '#ffdba544';
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(-28, -50);
  c.lineTo(28, -50);
  c.closePath();
  c.fill();
  c.fillStyle = '#ffd493';
  c.strokeStyle = '#3d3025';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(0, 0, 11, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.restore();
}
