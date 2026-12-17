export const defaultBrightness = 16;
export const brightnessCeiling = (limit?: number | null) => limit ?? 32;

//  按握手上限显示百分比，协议仍使用设备原生档位 / Show percentages against the negotiated cap while keeping native protocol steps
export function brightnessText(value: number, limit?: number | null) {
  const maximum = brightnessCeiling(limit);
  if (maximum <= 0 || value <= 0) return '0%';
  if (value >= maximum) return '100%';
  return Math.max(1, Math.min(99, Math.round(value * 100 / maximum))) + '%';
}
