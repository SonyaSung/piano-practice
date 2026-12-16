import { useEffect, useRef, useState } from 'react';

type SpeechResult = { isFinal: boolean; 0?: { transcript: string } };
type Speech = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; abort(): void;
};

export function usePracticeSpeech(enabled: boolean, command: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState('');
  const active = useRef<Speech | null>(null);
  const latest = useRef(command);
  useEffect(() => { latest.current = command; }, [command]);
  const host = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
  const Recognition = host.SpeechRecognition ?? host.webkitSpeechRecognition;

  useEffect(() => {
    const stop = () => {
      const speech = active.current;
      active.current = null;
      if (speech) {
        speech.onend = null;
      speech.onresult = null;
      speech.onerror = null;
        speech.abort();
      }
    };
    const hidden = () => {
      if (!document.hidden || !active.current) return;
      stop();
      setListening(false);
      setNotice('頁面切到背景，語音已關閉。');
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      stop();
    };
  }, []);
  useEffect(() => {
    if (enabled || !active.current) return;
    const speech = active.current;
    active.current = null;
    speech.onend = null;
      speech.onresult = null;
      speech.onerror = null;
    speech.abort();
    setListening(false);
  }, [enabled]);

  const toggle = () => {
    if (active.current) {
      const speech = active.current;
      active.current = null;
      speech.onend = null;
      speech.onresult = null;
      speech.onerror = null;
      speech.abort();
      setListening(false);
      setNotice('語音已關閉。');
      return;
    }
    if (!Recognition || !enabled) return;
    const speech = new Recognition();
    speech.lang = 'zh-TW';
    speech.continuous = true;
    speech.interimResults = false;
    speech.onresult = (e) => {
      if (active.current !== speech) return;
      const last = e.results[e.results.length - 1];
      if (e.results.length > e.resultIndex && last?.isFinal && last[0]) latest.current(last[0].transcript);
    };
    speech.onerror = ({ error }) => {
      if (active.current !== speech || error === 'no-speech') return;
      setNotice(error === 'not-allowed' ? '請在瀏覽器允許麥克風後重試。' : '語音辨識暫不可用，仍可用播放器按鈕。');
    };
    speech.onend = () => {
      if (active.current !== speech) return;
      active.current = null;
      setListening(false);
      setNotice(previous => previous || '瀏覽器已停止聆聽，可重新開啟語音。');
    };
    try {
      active.current = speech;
      speech.start();
      setNotice('');
      setListening(true);
    } catch {
      active.current = null;
      setNotice('無法啟動語音辨識，仍可用播放器按鈕。');
    }
  };
  return { supported: !!Recognition, listening, notice, toggle, setNotice };
}