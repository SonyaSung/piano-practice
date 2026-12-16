import { waitForNativeSpeech } from './nativePracticeSpeech';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import createStretch from 'signalsmith-stretch';
import stretchModule from 'signalsmith-stretch?url';
import { estimatePitch, pitchMatchRejection, semitoneDifference, stablePitch } from './pitchMatch';

createStretch.moduleUrl = stretchModule;
type StretchNode = Awaited<ReturnType<typeof createStretch>>;
type Graph = {
  context: AudioContext;
  raw: AnalyserNode;
  dry: GainNode;
  wet: GainNode;
  stretch?: StretchNode;
};

function timeout<T>(pending: Promise<T>, ms: number, reason: string) {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([pending, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(reason)), ms); })])
    .finally(() => clearTimeout(timer));
}

async function measure(node: AnalyserNode, ms: number, signal: AbortSignal, playing = () => true) {
  const readings: number[] = [];
  const data = new Float32Array(new ArrayBuffer(node.fftSize * 4));
  const start = performance.now();
  while (!signal.aborted && playing() && performance.now() - start < ms) {
    await new Promise(resolve => setTimeout(resolve, 65));
    if (signal.aborted || !playing()) break;
    node.getFloatTimeDomainData(data);
    const hz = estimatePitch(data, node.context.sampleRate);
    if (hz !== null) readings.push(hz);
  }
  return stablePitch(readings);
}

export function PitchPanel({ mediaRef, begin, finish, disabled }: {
  mediaRef: RefObject<HTMLMediaElement | null>;
  begin: () => void; finish: () => void; disabled: boolean;
}) {
  const graph = useRef<Graph | null>(null);
  const operation = useRef<AbortController | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const [working, setWorking] = useState(false);
  const [refHz, setRefHz] = useState<number | null>(null);
  const [targetHz, setTargetHz] = useState<number | null>(null);
  const [applied, setApplied] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const stop = () => {
      operation.current?.abort();
      mic.current?.getTracks().forEach(track => track.stop());
    };
    const onHidden = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      stop();
      void graph.current?.context.close().catch(() => {});
    };
  }, []);

  const getGraph = async (element: HTMLMediaElement) => {
    if (!graph.current) {
      const context = new AudioContext();
      try {
        const raw = context.createAnalyser();
        raw.fftSize = 4096;
        const dry = context.createGain();
        const wet = context.createGain();
        wet.gain.value = 0;
        raw.connect(dry).connect(context.destination);
        wet.connect(context.destination);
        context.createMediaElementSource(element).connect(raw);
        graph.current = { context, raw, dry, wet };
      } catch (e) {
        void context.close().catch(() => {});
        throw e;
      }
    }
    const next = graph.current;
    await timeout(next.context.resume(), 2000, '瀏覽器未開啟音訊，請再按一次。');
    return next;
  };

  const run = async (action: 'reference' | 'mic' | 'apply') => {
    const element = mediaRef.current;
    if (!element || disabled || operation.current) return;
    const abort = new AbortController();
    operation.current = abort;
    const active = () => !abort.signal.aborted && mediaRef.current === element;
    setWorking(true);
    setNotice('');
    begin();
    element.pause();
    const rate = element.playbackRate;
    try {
      if (action === 'reference') {
        setRefHz(null);
        setTargetHz(null);
        const g = await getGraph(element);
        if (!active()) return;
        element.playbackRate = 1;
        await timeout(element.play(), 3000, '影片無法播放，請確認已載入。');
        if (!active()) return;
        const hz = await measure(g.raw, 1000, abort.signal, () => !element.paused && !element.ended);
        if (!active()) return;
        setRefHz(hz);
        if (hz === null) setNotice('沒有量到穩定音高。請移到一聲清楚、沒有伴奏的散音前再試。');
      } else if (action === 'mic') {
        setTargetHz(null);
        // Start in the same gesture that grants access, but never monitor through speakers.
        const g = await getGraph(element);
        if (!active()) return;
        await waitForNativeSpeech();
        if (!active()) return;
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('請在 Safari 開啟並允許使用麥克風。');
        const pending = navigator.mediaDevices.getUserMedia({ audio: {
          echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        } }).then(stream => {
          if (!active()) {
            stream.getTracks().forEach(track => track.stop());
            throw new Error('量測已停止。');
          }
          mic.current = stream;
          return stream;
        });
        const stream = await timeout(pending, 25000, '麥克風尚未授權，請再試一次。');
        const input = g.context.createMediaStreamSource(stream);
        const meter = g.context.createAnalyser();
        const silent = g.context.createGain();
        silent.gain.value = 0;
        meter.fftSize = 4096;
        input.connect(meter).connect(silent).connect(g.context.destination);
        setNotice('現在請彈同一根弦的散音。');
        try {
          const hz = await measure(meter, 2900, abort.signal);
          if (!active()) return;
          setTargetHz(hz);
          setNotice(hz === null ? '沒有量到穩定音高。請在安靜處只彈同一根弦一次。' : '');
        } finally { input.disconnect(); meter.disconnect(); silent.disconnect(); }
      } else if (refHz && targetHz) {
        const semitones = semitoneDifference(refHz, targetHz);
        const rejection = pitchMatchRejection(semitones);
        if (rejection) { setNotice(rejection); return; }
        const g = await getGraph(element);
        if (!active()) return;
        if (Math.abs(semitones) < 0.02) {
          g.dry.gain.value = 1;
          g.wet.gain.value = 0;
        } else {
          if (!g.stretch) {
            const stretch = await timeout(createStretch(g.context), 5000, '瀏覽器沒有啟動變調，仍可播放原音。');
            if (!active()) { stretch.disconnect(); return; }
            stretch.addEventListener('processorerror', () => {
              g.dry.gain.value = 1;
              g.wet.gain.value = 0;
              setApplied(null);
              setNotice('變調中斷，已切回原音。');
            });
            g.raw.connect(stretch).connect(g.wet);
            g.stretch = stretch;
          }
          await timeout(g.stretch.schedule({ active: true, semitones, rate: 1 }), 3000, '無法套用變調，請改用原音再試。');
          if (!active()) return;
          g.dry.gain.value = 0;
          g.wet.gain.value = 1;
        }
        setApplied(semitones);
        setNotice('可再量另一根散音，比較兩次算出的差距。');
      }
    } catch (error) {
      if (active()) setNotice(error instanceof DOMException && /NotAllowed|NotFound/.test(error.name)
        ? '找不到可用的麥克風或播放權限，請檢查 Safari 的網站權限。'
        : error instanceof Error && /[\u3400-\u9fff]/.test(error.message) ? error.message : '這次無法量測或變調，請在 Safari 重新試一次。');
    } finally {
      abort.abort();
      mic.current?.getTracks().forEach(track => track.stop());
      mic.current = null;
      if (mediaRef.current === element) {
        if (action === 'reference') {
          element.pause();
          element.playbackRate = rate;
        }
        setWorking(false);
        finish();
      }
      operation.current = null;
    }
  };

  const difference = refHz && targetHz ? semitoneDifference(refHz, targetHz) : null;
  const rejection = difference === null ? null : pitchMatchRejection(difference);
  const cents = (s: number) => (s > 0 ? '+' : '') + Math.round(s * 100) + ' 音分';

  return (
    <details className="rounded-lg bg-virtuoso-800 px-3 py-2 text-sm text-gray-200">
      <summary className="cursor-pointer select-none">對齊我的琴</summary>
      <p className="my-2 text-gray-400">先把影片移到一聲清楚的散音前，量老師的琴；影片停下後，再量你同一根弦。變調不改播放速度或原檔，聲音只在這台裝置處理。</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded bg-virtuoso-700 px-2 py-2 disabled:opacity-40" disabled={working || disabled} onClick={() => void run('reference')}>量老師的琴</button>
        <button type="button" className="rounded bg-virtuoso-700 px-2 py-2 disabled:opacity-40" disabled={working || disabled || !refHz} onClick={() => void run('mic')}>量我的琴</button>
        <button type="button" className="rounded bg-virtuoso-700 px-2 py-2 disabled:opacity-40" disabled={working || disabled || difference === null || !!rejection} onClick={() => void run('apply')}>套用變調</button>
        {applied !== null && <button type="button" className="rounded bg-virtuoso-700 px-2 py-2" disabled={working} onClick={() => {
          const g = graph.current;
          if (g) { g.wet.gain.value = 0; g.dry.gain.value = 1; }
          setApplied(null);
          setNotice('');
        }}>恢復原音</button>}
        {working && <button type="button" className="rounded bg-virtuoso-700 px-2 py-2" onClick={() => {
          operation.current?.abort();
          mic.current?.getTracks().forEach(track => track.stop());
          mediaRef.current?.pause();
          setNotice('已停止量測。');
        }}>停止</button>}
      </div>
      <div className="mt-2 text-gray-400" aria-live="polite">
        {refHz !== null && <span>老師 {refHz.toFixed(1)} Hz。 </span>}
        {targetHz !== null && <span>我的琴 {targetHz.toFixed(1)} Hz。 </span>}
        {difference !== null && <span>量得 {cents(difference)}。 </span>}
        {applied !== null && <span>已套用 {cents(applied)}。 </span>}
        {applied !== null && difference !== null && Math.abs(applied - difference) >= 0.35 && <span>兩根弦的差距不同，整段變調無法同時對齊。 </span>}
        {rejection ?? notice}
      </div>
    </details>
  );
}
