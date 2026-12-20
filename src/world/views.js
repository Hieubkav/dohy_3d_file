// Curated eye-level walkthrough viewpoints grounded in the real hihi1.glb interior footprint:
// Main architectural shell: X ∈ [3.63, 18.28], Y ∈ [0, 2.85..3.0], Z ∈ [-12.24, -5.39]
// Format: [title, floor/zone, x, y, z, yawRad, pitchRad]
// Note: Three.js camera looks down -Z when yaw=0; yaw rotates around +Y (positive = turn left).
export const views = [
  ['Toàn cảnh trung tâm', 'Không gian chính', 13.8, 1.58, -7.2, 0.72, -0.07],
  ['Phòng khách & Sofa', 'Không gian chính', 12.2, 1.58, -10.5, 0.35, -0.05],
  ['Hành lang & Bục nâng', 'Không gian chính', 15.2, 1.72, -10.3, 1.48, -0.07],
  ['Góc bếp & Đảo bếp', 'Nội thất', 11.9, 1.58, -6.8, 0.42, -0.06],
  ['Khu vách kính giữa', 'Nội thất', 9.2, 1.72, -10.7, -0.78, -0.05],
  ['Góc thư giãn phải', 'Nội thất', 15.1, 1.58, -6.8, 0.92, -0.07],
  ['Ban công & Hiên ngoài', 'Ngoài trời', 17.4, 1.58, -8.8, 1.55, -0.04],
  ['Góc nhìn toàn cảnh trên cao', 'Tổng quan', 11.2, 6.2, -1.2, 0.0, -0.55],
].map(([t, floor, x, y, z, yaw, pitch], i) => ({
  t,
  floor,
  p: [x, y, z, yaw, pitch],
  i,
}));

export const INTERIOR_BOUNDS = {
  minX: 3.4,
  maxX: 18.5,
  minZ: -12.4,
  maxZ: -5.2,
  floorY: 0,
  eyeHeight: 1.58,
};
