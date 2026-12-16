import { clampPan } from './voicePlayback.ts';

export type Hand = 'left' | 'right';
export type HandView = { zoom: number; x: number; y: number };
export type HandViews = Partial<Record<Hand, HandView>>;

export function handCommand(text: string): { hand: Hand; delta: number } | null {
  const s = text.normalize('NFKC').replace(/[\s，。！？、,!?；;：:.]/g, '').replace(/^[請请]/, '');
  const zoom = /^(放大|縮小|缩小)(左|右)手(?:畫面|画面|視角|视角)?$/.exec(s);
  if (zoom) return { hand: zoom[2] === '左' ? 'left' : 'right', delta: zoom[1] === '放大' ? 0.5 : -0.5 };
  const view = /^(?:看|切(?:到)?)(左|右)(?:手|邊|边)$/.exec(s) ?? /^(左|右)手(?:視角|视角)$/.exec(s);
  return view ? { hand: view[1] === '左' ? 'left' : 'right', delta: 0 } : null;
}

export function makeHandView(zoom: number, x: number, y: number, w: number, h: number): HandView {
  return { zoom, x: x / (w * zoom), y: y / (h * zoom) };
}
export function displayHandView(view: HandView, zoom: number, w: number, h: number) {
  if (zoom <= 1) return { x: 0, y: 0 };
  return clampPan(view.x * w * zoom, view.y * h * zoom, zoom, w, h);
}
export function readHandViews(key: string): HandViews {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    const views: HandViews = {};
    for (const hand of ['left', 'right'] as const) {
      const v = saved?.[hand];
      if (v && Number.isFinite(v.zoom) && v.zoom >= 1 && v.zoom <= 5 &&
          Number.isFinite(v.x) && Math.abs(v.x) <= 0.5 && Number.isFinite(v.y) && Math.abs(v.y) <= 0.5) {
        views[hand] = v;
      }
    }
    return views;
  } catch { return {}; }
}
