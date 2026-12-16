import { isNativeIos, NativePracticeSpeech } from './nativePracticeSpeech';
import { useEffect, useRef, useState } from 'react';

type SpeechResult = { isFinal: boolean; 0?: { transcript: string } };
type Speech = {
  lang: string; continuous: boolean; interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; abort(): void;
};

export function usePracticeSpeech(enabled: boolean, command: (text: string) => void) {
  const [armed, setArmed] = useState(false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState('');
  const setNotice = (...notice: [string]) => { if (notice.length) setProblem(''); };
  const [heard, setHeard] = useState('');
  const cleanup = useRef<(() => void) | null>(null);
  const latest = useRef(command);
  useEffect(() => { latest.current = command; }, [command]);
  const host = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
  const Recognition = isNativeIos ? NativePracticeSpeech : (host.SpeechRecognition ?? host.webkitSpeechRecognition);

  useEffect(() => {
    const hidden = () => {
      if (document.hidden && cleanup.current) {
        cleanup.current();
        setNotice('頁面切到背景，語音已關閉。');
      }
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      cleanup.current?.();
    };
  }, []);
  useEffect(() => {
    if (enabled || !cleanup.current) return;
    cleanup.current();
    setNotice('載入新影片、錄音或比較時會先關閉語音。');
  }, [enabled]);

  const toggle = () => {
    if (cleanup.current) {
      cleanup.current();
      setNotice('語音已關閉。');
      return;
    }
    if (!Recognition || !enabled) return;
    let live = true;
    let speech: Speech | null = null;
    let retry: number | undefined;
    let restartsWithoutResult = 0;

    const stop = () => {
      live = false;
      cleanup.current = null;
      clearTimeout(retry);
      if (speech) {
        speech.onstart = null;
        speech.onend = null;
        speech.onresult = null;
        speech.onerror = null;
        speech.abort();
      }
      setListening(false);
      setArmed(false);
    };
    const start = () => {
      if (!live) return;
      const current = new Recognition();
      speech = current;
      current.lang = 'zh-TW';
      current.continuous = true;
      current.interimResults = false;
      current.onstart = () => {
        if (live && speech === current) setListening(true);
      };
      current.onresult = (event) => {
        if (!live || speech !== current) return;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (!result?.isFinal || !result[0]) continue;
          const text = result[0].transcript.trim();
          if (!text) continue;
          restartsWithoutResult = 0;
          setHeard(text);
          latest.current(text);
        }
      };
      current.onerror = ({ error }) => {
        if (!live || speech !== current || error === 'no-speech') return;
        stop();
        if (error === 'not-allowed' || error === 'service-not-allowed') {
          setProblem('Safari 未允許語音。請確認麥克風權限與 Siri，再重新開啟。');
        } else if (error === 'audio-capture') {
          setProblem('無法使用麥克風；若正在通話，請結束通話再試。');
        } else {
          setProblem('語音辨識中斷，請重新開啟；手動按鈕仍可用。');
        }
      };
      current.onend = () => {
        if (!live || speech !== current) return;
        setListening(false);
        speech = null;
        if (++restartsWithoutResult > 3 || document.hidden) {
          stop();
          setProblem('瀏覽器已停止聆聽，可再按一次開啟。');
          return;
        }
        retry = window.setTimeout(start, 450);
      };
      try {
        current.start();
      } catch {
        stop();
        setProblem('Safari 無法啟動或重啟語音，請再按一次開啟。');
      }
    };

    cleanup.current = stop;
    setArmed(true);
    setHeard('');
    setNotice('');
    start();
  };
  return { supported: !!Recognition, armed, listening, problem, heard, toggle, setNotice, setProblem };
}
