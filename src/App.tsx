import { isNativeIos, waitForNativeSpeech } from './nativePracticeSpeech';
import React, { useState, useRef, useEffect } from 'react';
import { 
  PlayIcon, PauseIcon, LoopIcon, UploadIcon, 
  RecordIcon, StopIcon, SparklesIcon, VolumeIcon, ZoomIcon, ResetIcon,
  ShareIcon, BookOpenIcon, CheckIcon
} from './components/Icons';
// FORCE_DEPLOY_TIMESTAMP: V_CLEAN_REBOOT_01
import { clampPan, stepPlaybackRate, voiceControl, voiceLoopRange, voicePlayback } from './voicePlayback';
import { displayHandView, handCommand, makeHandView, readHandViews, type Hand, type HandViews } from './handViews';
import { PitchPanel } from './PitchPanel';
import { usePracticeSpeech } from './usePracticeSpeech';
import type { LoopRegion, RecordingSession } from './types';
import { getPracticeAdvice } from './services/geminiService';

const App: React.FC = () => {
  // --- State: Media Source ---
  const [mediaSrc, setMediaSrc] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<'video' | 'audio'>('video');
  const [fileName, setFileName] = useState<string>('');
  const [mediaNotice, setMediaNotice] = useState('');
  const [mediaReady, setMediaReady] = useState(false);
  const useNativeControls = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  
  // --- State: Playback Control ---
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  
  // --- State: Zoom & Pan ---
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [handViews, setHandViews] = useState<HandViews>({});
  const [handNotice, setHandNotice] = useState('');
  const [fileKey, setFileKey] = useState('');
  const focusedHand = useRef<Hand | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ id: number, x: number, y: number } | null>(null);
  const playerBoxRef = useRef<HTMLDivElement>(null);

  // --- State: Looping ---
  const [loopRegion, setLoopRegion] = useState<LoopRegion | null>(null);
  const [isLooping, setIsLooping] = useState(false);
  
  // --- State: Recording ---
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSession, setRecordingSession] = useState<RecordingSession | null>(null);
  const [recorderMediaType, setRecorderMediaType] = useState<'video' | 'audio'>('audio');
  
  // --- State: Comparison Mode ---
  const [comparisonMode, setComparisonMode] = useState(false);
  const [comparisonState, setComparisonState] = useState<'idle' | 'playingRef' | 'waiting' | 'playingRec'>('idle');

  // --- State: AI ---
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiResponse, setAiResponse] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // --- State: Settings & Help ---
  const [showVoiceHelp, setShowVoiceHelp] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCopyFeedback, setShowCopyFeedback] = useState(false);

  // --- Refs ---
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement>(null);
  const recordingRef = useRef<HTMLVideoElement | HTMLAudioElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const videoPreviewRef = useRef<HTMLVideoElement>(null); // For camera preview

  const calibrating = useRef(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const voiceEndRef = useRef<number | null>(null);
  const voice = usePracticeSpeech(mediaReady && !isRecording && !comparisonMode && !isCalibrating, (said) => {
    const media = mediaRef.current;
    if (!media || isRecording || comparisonMode || calibrating.current) return;
    const play = () => {
      void media.play().then(() => {
        if (mediaRef.current === media) setIsPlaying(!media.paused);
      }).catch(() => {
        if (mediaRef.current !== media) return;
        voiceEndRef.current = null;
        setIsPlaying(false);
        voice.setProblem('瀏覽器未允許播放，請先手動按一次播放。');
      });
    };
    const hand = handCommand(said);
    if (hand) {
      const problem = showHand(hand.hand, hand.delta);
      if (problem) voice.setProblem(problem);
      else voice.setNotice('');
      return;
    }
    const control = voiceControl(said);
    if (control?.type === 'pause') {
      media.pause();
      setIsPlaying(false);
      voice.setNotice('已暫停。');
      return;
    }
    if (control?.type === 'resume') {
      voice.setNotice('繼續播放。');
      play();
      return;
    }
    if (control?.type === 'replay') {
      const region = loopRegion;
      if (region && region.end <= media.duration) {
        voiceEndRef.current = isLooping ? null : region.end;
        media.currentTime = region.start;
      } else {
        voiceEndRef.current = null;
        media.currentTime = 0;
      }
      setCurrentTime(media.currentTime);
      voice.setNotice('正在重播。');
      play();
      return;
    }
    if (control?.type === 'loop') {
      if (!control.value) {
        setIsLooping(false);
        voice.setNotice('已關閉循環。');
        return;
      }
      if (!loopRegion || loopRegion.end > media.duration) {
        voice.setProblem('先說「從第五秒播到第十二秒」設定片段。');
        return;
      }
      voiceEndRef.current = null;
      setIsLooping(true);
      media.currentTime = loopRegion.start;
      setCurrentTime(loopRegion.start);
      voice.setNotice('正在循環播放。');
      play();
      return;
    }
    if (control?.type === 'rate' || control?.type === 'stepRate') {
      const rate = control.type === 'rate' ? control.value : stepPlaybackRate(media.playbackRate, control.value);
      media.playbackRate = rate;
      setPlaybackRate(rate);
      voice.setNotice('速度設為 ' + rate + ' 倍。');
      return;
    }
    const loop = voiceLoopRange(said, media.duration);
    if (loop) {
      voiceEndRef.current = null;
      setLoopRegion(loop);
      setIsLooping(true);
      media.currentTime = loop.start;
      setCurrentTime(loop.start);
      voice.setNotice('正在循環：' + loop.start + ' 到 ' + loop.end + ' 秒。');
      play();
      return;
    }
    const range = voicePlayback(said, media.currentTime, media.duration);
    if (!range) {
      voice.setProblem('沒執行這句。可試「播放六到二十秒」或「循環播放六到二十秒」，片段須在影片長度內。');
      return;
    }
    voiceEndRef.current = range.end;
    if (range.end !== null) setLoopRegion({ start: range.start, end: range.end });
    setIsLooping(false);
    media.currentTime = range.start;
    setCurrentTime(range.start);
    voice.setNotice(range.end === null ? '已往回播放。' : '播放指定片段，到終點停下。');
    play();
  });

  // --- Effects ---
  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.volume = volume;
    }
  }, [volume]);

  useEffect(() => {
    return () => { if (mediaSrc) URL.revokeObjectURL(mediaSrc); };
  }, [mediaSrc]);

  // Clean up the initial recording on unmount
  useEffect(() => {
    return () => {
      if (recordingSession) URL.revokeObjectURL(recordingSession.url);
    };
  }, []);

  // --- Handlers: File Upload ---
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      event.target.value = '';
      calibrating.current = false;
      setIsCalibrating(false);
      setMediaReady(false);
      setMediaNotice('正在讀取影片或音檔…');
      setDuration(0);
      setCurrentTime(0);
      setIsPlaying(false);
      const url = URL.createObjectURL(file);
      voiceEndRef.current = null;
      setMediaSrc(url);
      setMediaType(file.type.startsWith('audio') || (!file.type && /\.(mp3|m4a|wav|aac|flac|ogg)$/i.test(file.name)) ? 'audio' : 'video');
      setFileName(file.name);
      const key = 'virtuoso-hand-v1:' + JSON.stringify([file.name, file.size, file.lastModified]);
      setFileKey(key);
      setHandViews(readHandViews(key));
      setHandNotice('');
      focusedHand.current = null;
      setLoopRegion(null);
      setIsLooping(false);
      setRecordingSession(null);
      setComparisonMode(false);
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  };

  // --- Handlers: Playback ---
  const handleMediaError = () => {
    const code = mediaRef.current?.error?.code;
    setMediaReady(false);
    setIsPlaying(false);
    if (code === 3 || code === 4) {
      setMediaNotice('Safari 無法解碼這支影片。可以先選另一支短影片測試；若只有這支失敗，請用 MP4（H.264）副本。');
    } else {
      setMediaNotice('檔案讀取中斷。請先確認原片能在「照片」播完，再回來重新選片。');
    }
  };

  const togglePlay = () => {
    const media = mediaRef.current;
    if (!media || calibrating.current) return;
    voiceEndRef.current = null;
    if (!media.paused) {
      media.pause();
      return;
    }
    if (media.error) {
      handleMediaError();
      return;
    }
    void media.play().catch((error: unknown) => {
      if (mediaRef.current !== media) return;
      setIsPlaying(false);
      if (media.error) handleMediaError();
      else if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setMediaNotice('瀏覽器未允許播放。請在 Safari 開啟這頁，用影片上的播放鈕試一次。');
      } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setMediaNotice('影片沒有開始播放，請確認原片已載入，再重選影片。');
      }
    });
  };

  const handleTimeUpdate = () => {
    if (!mediaRef.current) return;
    const curr = mediaRef.current.currentTime;
    if (calibrating.current) { setCurrentTime(curr); return; }
    const end = voiceEndRef.current;
    if (end !== null && curr >= end) {
      voiceEndRef.current = null;
      mediaRef.current.pause();
      mediaRef.current.currentTime = end;
      setCurrentTime(end);
      setIsPlaying(false);
      return;
    }
    setCurrentTime(curr);

    // Loop Logic
    if (isLooping && loopRegion && !comparisonMode) {
      if (curr >= loopRegion.end) {
        mediaRef.current.currentTime = loopRegion.start;
        mediaRef.current.play(); // Ensure it keeps playing
      }
    }

    // Comparison Logic: End of Reference Segment
    if (comparisonMode && comparisonState === 'playingRef' && loopRegion) {
      if (curr >= loopRegion.end) {
        mediaRef.current.pause();
        setIsPlaying(false); // Update UI
        setComparisonState('playingRec');
        
        // Start User Recording Playback
        if (recordingRef.current) {
          recordingRef.current.currentTime = 0;
          recordingRef.current.play();
        }
      }
    }
  };

  const handleLoadedMetadata = () => {
    if (mediaRef.current) {
      setDuration(Number.isFinite(mediaRef.current.duration) ? mediaRef.current.duration : 0);
      setMediaReady(true);
      setMediaNotice('');
      mediaRef.current.volume = volume;
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    voiceEndRef.current = null;
    const time = Number(e.target.value);
    if (mediaRef.current && !calibrating.current) {
      mediaRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  // --- Handlers: Zoom & Pan ---
  const handLabel = (hand: Hand) => hand === 'left' ? '左手' : '右手';

  const showHand = (hand: Hand, delta = 0): string | null => {
    if (mediaType !== 'video') return '手部視角只適用於影片。';
    const view = handViews[hand];
    const box = playerBoxRef.current;
    if (!view || !box) return '先放大並拖曳影片，在「手部視角」儲存' + handLabel(hand) + '。';
    const next = Math.max(1, Math.min(5, (delta && focusedHand.current === hand ? zoom : view.zoom) + delta));
    focusedHand.current = hand;
    setZoom(next);
    setPan(displayHandView(view, next, box.clientWidth, box.clientHeight));
    setHandNotice('');
    return null;
  };

  const saveHand = (hand: Hand) => {
    const box = playerBoxRef.current;
    if (!box?.clientWidth || !box.clientHeight || !fileKey) return;
    const next = { ...handViews, [hand]: makeHandView(zoom, pan.x, pan.y, box.clientWidth, box.clientHeight) };
    setHandViews(next);
    focusedHand.current = hand;
    try {
      localStorage.setItem(fileKey, JSON.stringify(next));
      setHandNotice('已儲存' + handLabel(hand));
    } catch { setHandNotice('已暫存' + handLabel(hand) + '，重新開頁後不會保留。'); }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || !e.isPrimary || e.button !== 0) return;
    focusedHand.current = null;
    dragStartRef.current = { id: e.pointerId, x: e.clientX - pan.x, y: e.clientY - pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start || e.pointerId !== start.id) return;
    const box = e.currentTarget;
    setPan(clampPan(e.clientX - start.x, e.clientY - start.y, zoom, box.clientWidth, box.clientHeight));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current?.id !== e.pointerId) return;
    dragStartRef.current = null;
    setIsDragging(false);
  };

  const handleZoomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    focusedHand.current = null;
    const newZoom = Number(e.target.value);
    setZoom(newZoom);
    const box = playerBoxRef.current;
    if (box) setPan(current => clampPan(current.x, current.y, newZoom, box.clientWidth, box.clientHeight));
  };

  const resetZoom = () => {
    focusedHand.current = null;
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };


  // --- Handlers: Looping ---
  const setLoopStart = () => {
    voiceEndRef.current = null;
    if (!mediaRef.current) return;
    const current = mediaRef.current.currentTime;
    setLoopRegion(prev => ({
      start: current,
      end: prev ? Math.max(prev.end, current + 1) : duration || current + 5
    }));
    setIsLooping(true);
  };

  const setLoopEnd = () => {
    voiceEndRef.current = null;
    if (!mediaRef.current) return;
    const current = mediaRef.current.currentTime;
    setLoopRegion(prev => ({
      start: prev ? Math.min(prev.start, current - 1) : 0,
      end: current
    }));
    setIsLooping(true);
    // Automatically jump to start to test loop
    if (loopRegion) {
        mediaRef.current.currentTime = loopRegion.start; 
    }
  };

  const clearLoop = () => {
    voiceEndRef.current = null;
    setLoopRegion(null);
    setIsLooping(false);
  };

  // --- Handlers: Speed & Volume ---
  const changePlaybackRate = (rate: number) => {
    setPlaybackRate(rate);
    if (mediaRef.current) {
      mediaRef.current.playbackRate = rate;
    }
  };

  // --- Handlers: Recording ---
  const startRecording = async () => {
    if (calibrating.current) return;
    if (voice.armed) voice.toggle();
    await waitForNativeSpeech();
    setComparisonMode(false); // Disable comparison while recording
    try {
      const constraints = recorderMediaType === 'video' 
        ? { video: true, audio: true } 
        : { audio: true };
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      
      if (recorderMediaType === 'video' && videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        videoPreviewRef.current.muted = true; // Avoid feedback loop
        videoPreviewRef.current.play();
      }

      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorderMediaType === 'video' ? 'video/webm' : 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setRecordingSession({ blob, url, timestamp: Date.now() });
        
        // Stop all tracks
        stream.getTracks().forEach(track => track.stop());
        if (videoPreviewRef.current) {
            videoPreviewRef.current.srcObject = null;
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Error accessing media devices:", err);
      alert("Microphone/Camera access denied or unavailable.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  // --- Handlers: Comparison ---
  const startComparison = () => {
    if (calibrating.current) return;
    if (!mediaRef.current || !recordingRef.current || !loopRegion) {
      alert("Please select a loop region and record a take first.");
      return;
    }

    setComparisonMode(true);
    voiceEndRef.current = null;
    setComparisonState('playingRef');
    
    // Setup Reference
    mediaRef.current.currentTime = loopRegion.start;
    mediaRef.current.play();
    setIsPlaying(true);
  };

  const stopComparison = () => {
    setComparisonMode(false);
    setComparisonState('idle');
    if (mediaRef.current) mediaRef.current.pause();
    if (recordingRef.current) recordingRef.current.pause();
    setIsPlaying(false);
  };

  // --- Handlers: AI ---
  const handleAskAI = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiResponse(null);
    const context = `Playing ${fileName}. ${loopRegion ? `Working on a specific section from ${loopRegion.start.toFixed(1)}s to ${loopRegion.end.toFixed(1)}s.` : ''}`;
    const response = await getPracticeAdvice(aiPrompt, context);
    setAiResponse(response);
    setAiLoading(false);
    setAiPrompt('');
  };

  // --- Handlers: Settings & Sharing ---
  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShowCopyFeedback(true);
      setTimeout(() => setShowCopyFeedback(false), 2000);
    } catch (err) {
      console.error('Failed to copy', err);
    }
  };

  // Format time helper
  const formatTime = (time: number) => {
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-virtuoso-900 text-gray-100 flex flex-col font-sans">
      {/* Header */}
      <header className="h-16 border-b border-virtuoso-700 bg-virtuoso-800/50 backdrop-blur-md flex items-center justify-between px-6 sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-gradient-to-br from-virtuoso-accent to-blue-600 rounded-lg flex items-center justify-center shadow-lg shadow-blue-500/20">
            <span className="text-white font-bold text-lg">V</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white hidden sm:block">Virtuoso App</h1>
        </div>
        <div className="flex items-center gap-3">
           {/* File Input */}
           <label className="flex items-center gap-2 cursor-pointer bg-virtuoso-700 hover:bg-virtuoso-600 px-4 py-2 rounded-full transition-all text-sm font-medium shadow-md border border-white/5">
            <UploadIcon className="w-4 h-4" />
            <span className="max-w-[100px] truncate md:max-w-xs">{fileName || "選擇影片或音檔"}</span>
            <input type="file" onChange={handleFileUpload} accept="audio/*,video/*,.mov,.mp4,.m4v" aria-label="選擇影片或音檔" className="sr-only" />
          </label>
          
          <div className="h-6 w-px bg-virtuoso-700 mx-1"></div>

          {/* Share Button */}
          <button 
            onClick={handleShare}
            className="p-2 text-gray-400 hover:text-virtuoso-accent transition-colors relative"
            title="Share this tool"
          >
            {showCopyFeedback ? <CheckIcon className="w-6 h-6 text-green-400" /> : <ShareIcon className="w-6 h-6" />}
            {showCopyFeedback && (
              <div className="absolute top-full right-0 mt-2 bg-green-500 text-white text-xs px-2 py-1 rounded shadow-lg whitespace-nowrap">
                Link Copied!
              </div>
            )}
          </button>

          {/* Guide Button */}
          <button 
            onClick={() => setShowSettings(true)}
            className="p-2 text-gray-400 hover:text-white transition-colors"
            title="User Guide"
          >
            <BookOpenIcon className="w-6 h-6" />
          </button>
        </div>
      </header>

      {showVoiceHelp && (
        <div role="dialog" aria-modal="true" aria-label="口令說明" className="fixed inset-0 z-[70] flex flex-col bg-virtuoso-900 px-3 pb-3">
          <button type="button" onClick={() => setShowVoiceHelp(false)} className="self-end px-3 py-3">關閉口令說明</button>
          <iframe src="/voice-help.html" title="口令說明" className="w-full flex-1 rounded bg-white" />
        </div>
      )}
      {/* Main Content */}
      <main className="flex-1 p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-7xl mx-auto w-full">
        
        {/* Left Column: Reference Player (8/12 cols) */}
        <section className="lg:col-span-8 flex flex-col gap-4">
          
          {/* Main Player Display */}
          <div 
            className="relative aspect-video bg-black rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/10 group select-none"
            ref={playerBoxRef}
            style={{
              touchAction: mediaType === 'video' && zoom > 1 ? 'none' : 'auto',
              cursor: mediaType === 'video' && zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default',
            }}
            onPointerDown={mediaType === 'video' ? handlePointerDown : undefined}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
          >
            {!mediaSrc ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-virtuoso-700 p-6 text-center">
                <UploadIcon className="w-16 h-16 mb-4 opacity-50" />
                <p className="text-lg font-medium text-gray-400">Drag & Drop or Click "Load File"</p>
                <p className="text-sm text-gray-500 mt-2">Supports MP4, MP3, MOV, WAV</p>
              </div>
            ) : (
              mediaType === 'video' ? (
                <div className="w-full h-full overflow-hidden">
                  <video 
                    ref={mediaRef as React.RefObject<HTMLVideoElement>}
                    playsInline
                    controls={useNativeControls && zoom === 1 && !isCalibrating}
                    preload="metadata"
                    key={mediaSrc}
                    src={mediaSrc}
                    className={"w-full h-full object-contain " + (isDragging ? '' : 'transition-transform duration-75')}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                      pointerEvents: zoom > 1 ? 'none' : 'auto'
                    }}
                    onClick={zoom === 1 && !useNativeControls ? togglePlay : undefined}
                    onTimeUpdate={handleTimeUpdate}
                    onLoadedMetadata={handleLoadedMetadata}
                    onPlay={() => { setIsPlaying(true); setMediaNotice(''); }}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => setIsPlaying(false)}
                    onError={handleMediaError}
                  />
                </div>
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-virtuoso-800">
                   <div className="text-6xl animate-pulse text-virtuoso-accent">♫</div>
                   <audio 
                     ref={mediaRef as React.RefObject<HTMLAudioElement>}
                     key={mediaSrc}
                     preload="metadata"
                     src={mediaSrc}
                     onPlay={() => { setIsPlaying(true); setMediaNotice(''); }}
                     onPause={() => setIsPlaying(false)}
                     onEnded={() => setIsPlaying(false)}
                     onError={handleMediaError}
                     onTimeUpdate={handleTimeUpdate}
                     onLoadedMetadata={handleLoadedMetadata}
                   />
                </div>
              )
            )}

            {/* Loop Overlay Indicators */}
            {loopRegion && (
               <div className="absolute top-4 left-4 flex gap-2 pointer-events-none">
                 <div className="bg-virtuoso-gold/90 text-black px-2 py-1 rounded text-xs font-bold uppercase flex items-center gap-1 shadow-lg">
                   {isLooping ? <LoopIcon className="w-3 h-3" /> : <span>單次</span>}
                   {formatTime(loopRegion.start)} - {formatTime(loopRegion.end)}
                 </div>
               </div>
            )}
            
            {/* Zoom Indicator (when zoomed) */}
            {zoom > 1 && (
               <div className="absolute top-4 right-4 bg-black/60 backdrop-blur text-white px-2 py-1 rounded text-xs font-bold pointer-events-none">
                 {zoom.toFixed(1)}x · 拖曳看局部
               </div>
            )}
          </div>

          {/* Timeline & Controls */}
          <div className="bg-virtuoso-800 p-4 rounded-xl border border-virtuoso-700 shadow-lg">
            {/* Scrubber */}
            <div className="relative h-10 flex items-center mb-2">
              <input 
                type="range" 
                min={0} 
                max={duration} 
                step={0.01}
                value={currentTime} 
                onChange={handleSeek}
                className="w-full h-2 bg-virtuoso-700 rounded-lg appearance-none cursor-pointer accent-virtuoso-accent hover:accent-blue-400 transition-all z-10"
              />
              {/* Loop Visual Markers on Timeline */}
              {loopRegion && (
                <>
                  <div 
                    className="absolute h-2 bg-virtuoso-gold/30 pointer-events-none top-4 z-0 rounded-l"
                    style={{ 
                      left: `${(loopRegion.start / duration) * 100}%`,
                      width: `${((loopRegion.end - loopRegion.start) / duration) * 100}%`
                    }}
                  />
                  {/* Start Marker */}
                  <div 
                    className="absolute w-1 h-4 bg-virtuoso-gold top-3 z-0 pointer-events-none"
                    style={{ left: `${(loopRegion.start / duration) * 100}%` }}
                  />
                   {/* End Marker */}
                   <div 
                    className="absolute w-1 h-4 bg-virtuoso-gold top-3 z-0 pointer-events-none"
                    style={{ left: `${(loopRegion.end / duration) * 100}%` }}
                  />
                </>
              )}
            </div>

            {mediaNotice && <p role="status" className="mb-2 text-sm text-gray-200">{mediaNotice}</p>}
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-gray-300">
              {voice.supported ? (
                <>
                  <button type="button" onClick={voice.toggle} aria-pressed={voice.armed}
                    disabled={!voice.armed && (!mediaReady || isRecording || comparisonMode)}
                    className="rounded border border-gray-600 px-2 py-1 hover:bg-gray-700 disabled:opacity-50">
                    {voice.armed ? '停止語音控制' : '開啟語音控制'}
                  </button>
                  {voice.armed && <span role="status">{voice.listening ? '正在聆聽' : '正在連接'}</span>}
                  {voice.problem && (
                    <div role="alert" className="basis-full flex items-start gap-2 rounded border border-amber-600/40 p-2">
                      <span className="flex-1">{voice.problem}{voice.heard && '（聽到：「' + voice.heard + '」）'}</span>
                      <button type="button" aria-label="關閉提醒" onClick={() => voice.setProblem('')}>✕</button>
                    </div>
                  )}
                </>
              ) : <span>此瀏覽器不支援語音控制。</span>}
              {isNativeIos ? (
                <button type="button" onClick={() => setShowVoiceHelp(true)} className="ml-auto underline">口令說明</button>
              ) : (
                <a href="/voice-help.html" target="_blank" rel="noopener noreferrer" className="ml-auto underline">口令說明<span className="sr-only">（新分頁）</span></a>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              
              {/* Left Group: Playback & Volume */}
              <div className="flex items-center gap-6">
                <div className="flex items-center gap-2">
                  <button 
                    onClick={togglePlay} 
                    disabled={!mediaSrc}
                    className="w-10 h-10 bg-virtuoso-accent hover:bg-blue-400 text-virtuoso-900 rounded-full flex items-center justify-center transition-transform hover:scale-105 disabled:opacity-50 disabled:scale-100 shadow-lg shadow-blue-500/20"
                  >
                    {isPlaying ? <PauseIcon className="w-5 h-5" /> : <PlayIcon className="w-5 h-5" />}
                  </button>
                  <div className="text-xs font-mono text-gray-400 w-20">
                    {formatTime(currentTime)} <span className="text-gray-600">/</span> {formatTime(duration)}
                  </div>
                </div>

                {/* Volume Control */}
                <div className="flex items-center gap-2 group">
                  <VolumeIcon className="w-4 h-4 text-gray-400 group-hover:text-virtuoso-accent transition-colors" />
                  <input 
                    type="range" 
                    min={0} 
                    max={1} 
                    step={0.01}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="w-20 h-1 bg-virtuoso-700 rounded-lg appearance-none cursor-pointer accent-gray-400 hover:accent-virtuoso-accent transition-all"
                  />
                </div>
              </div>

              {/* Middle Group: Loop Controls */}
              <div className="flex items-center bg-virtuoso-900/50 rounded-lg p-1 border border-virtuoso-700">
                <button 
                  onClick={setLoopStart} 
                  disabled={!mediaSrc}
                  className="px-3 py-1.5 text-xs font-bold hover:bg-virtuoso-700 rounded text-gray-300 hover:text-white transition-colors"
                >
                  SET A
                </button>
                <button 
                  onClick={setLoopEnd} 
                  disabled={!mediaSrc}
                  className="px-3 py-1.5 text-xs font-bold hover:bg-virtuoso-700 rounded text-gray-300 hover:text-white transition-colors border-l border-virtuoso-700"
                >
                  SET B
                </button>
                <button 
                  onClick={() => setIsLooping(!isLooping)}
                  disabled={!loopRegion}
                  className={`px-3 py-1.5 rounded transition-colors ${isLooping ? 'text-virtuoso-gold bg-virtuoso-700/50' : 'text-gray-500 hover:text-gray-300'}`}
                >
                  <LoopIcon className="w-4 h-4" />
                </button>
                {loopRegion && (
                  <button onClick={clearLoop} className="px-2 text-gray-500 hover:text-red-400 text-xs">✕</button>
                )}
              </div>

              {/* Right Group: Speed & Zoom */}
              <div className="flex items-center gap-4">
                
                {/* Speed */}
                <div className="flex items-center gap-2 bg-virtuoso-900/50 rounded-lg px-2 py-1 border border-virtuoso-700">
                  <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider">Speed</span>
                  <select 
                    value={playbackRate} 
                    onChange={(e) => changePlaybackRate(Number(e.target.value))}
                    className="bg-transparent text-xs font-medium text-virtuoso-accent focus:outline-none cursor-pointer"
                  >
                    <option value="0.25">0.25x</option>
                    <option value="0.5">0.50x</option>
                    <option value="0.75">0.75x</option>
                    <option value="1">1.00x</option>
                    <option value="1.25">1.25x</option>
                    <option value="1.5">1.50x</option>
                    <option value="1.75">1.75x</option>
                    <option value="2">2.00x</option>
                  </select>
                </div>

                {/* Zoom (Video Only) */}
                {mediaType === 'video' && (
                  <div className="flex items-center gap-2 bg-virtuoso-900/50 rounded-lg px-2 py-1 border border-virtuoso-700">
                     <ZoomIcon className="w-3 h-3 text-gray-500" />
                     <input 
                      type="range"
                      min={1}
                      max={5}
                      step={0.1}
                      value={zoom}
                      onChange={handleZoomChange}
                      className="w-16 h-1 bg-virtuoso-700 rounded-lg appearance-none cursor-pointer accent-gray-400 hover:accent-virtuoso-accent"
                     />
                     {zoom > 1 && (
                        <button onClick={resetZoom} className="text-gray-500 hover:text-white" title="Reset Zoom">
                           <ResetIcon className="w-3 h-3" />
                        </button>
                     )}
                  </div>
                )}
              </div>

            </div>
          </div>
          {mediaReady && mediaType === 'video' && (
            <details className="rounded-lg bg-virtuoso-800 px-3 py-2 text-sm text-gray-200">
              <summary className="cursor-pointer select-none">手部視角</summary>
              <div className="mt-2 flex flex-wrap gap-2">
                {(['left', 'right'] as const).map(hand => (
                  <React.Fragment key={hand}>
                    <button type="button" className="rounded bg-virtuoso-700 px-2 py-2" onClick={() => saveHand(hand)}>儲存{handLabel(hand)}</button>
                    <button type="button" className="rounded bg-virtuoso-700 px-2 py-2 disabled:opacity-40" disabled={!handViews[hand]} onClick={() => showHand(hand)}>看{handLabel(hand)}</button>
                  </React.Fragment>
                ))}
              </div>
              {handNotice && <p role="status" className="mt-1 text-gray-400">{handNotice}</p>}
            </details>
          )}
          {mediaSrc && (
            <PitchPanel key={mediaSrc} mediaRef={mediaRef} disabled={!mediaReady || isRecording || comparisonMode}
              begin={() => {
                calibrating.current = true;
                setIsCalibrating(true);
                if (voice.armed) voice.toggle();
              }}
              finish={() => { calibrating.current = false; setIsCalibrating(false); }} />
          )}
        </section>

        {/* Right Column: Recording & Tools (4/12 cols) */}
        <section className="lg:col-span-4 flex flex-col gap-6">
          
          {/* Recorder Card */}
          <div className="bg-virtuoso-800 rounded-xl border border-virtuoso-700 overflow-hidden shadow-lg flex flex-col">
            <div className="bg-virtuoso-700/50 px-4 py-3 border-b border-virtuoso-700 flex justify-between items-center">
              <h2 className="font-semibold text-gray-200 flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${isRecording ? 'bg-red-500 animate-pulse' : 'bg-gray-500'}`}></div>
                My Takes
              </h2>
              <div className="flex gap-2 text-xs bg-virtuoso-900 rounded p-1">
                 <button 
                   onClick={() => setRecorderMediaType('audio')}
                   className={`px-2 py-0.5 rounded ${recorderMediaType === 'audio' ? 'bg-virtuoso-700 text-white' : 'text-gray-500'}`}
                 >Audio</button>
                 <button 
                   onClick={() => setRecorderMediaType('video')}
                   className={`px-2 py-0.5 rounded ${recorderMediaType === 'video' ? 'bg-virtuoso-700 text-white' : 'text-gray-500'}`}
                 >Video</button>
              </div>
            </div>

            <div className="p-4 flex flex-col gap-4">
               {/* Preview Area (for Video Recording) */}
               {recorderMediaType === 'video' && (isRecording || !recordingSession) && (
                 <div className="aspect-video bg-black rounded-lg overflow-hidden relative border border-virtuoso-700">
                    <video ref={videoPreviewRef} className="w-full h-full object-cover" autoPlay playsInline muted />
                    {!isRecording && !videoPreviewRef.current?.srcObject && (
                       <div className="absolute inset-0 flex items-center justify-center text-gray-600 text-xs">Preview</div>
                    )}
                 </div>
               )}

              {/* Record Button */}
              {!isRecording ? (
                <button 
                  onClick={startRecording}
                  className="w-full py-4 rounded-xl border-2 border-dashed border-virtuoso-600 hover:border-red-500 hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-all flex flex-col items-center justify-center gap-2 group"
                >
                  <div className="w-12 h-12 rounded-full bg-red-500/20 flex items-center justify-center group-hover:bg-red-500 transition-colors">
                    <RecordIcon className="w-6 h-6 text-red-500 group-hover:text-white" />
                  </div>
                  <span className="font-medium">Start New Recording</span>
                </button>
              ) : (
                <button 
                  onClick={stopRecording}
                  className="w-full py-4 rounded-xl bg-red-500 hover:bg-red-600 text-white transition-colors flex flex-col items-center justify-center gap-2 shadow-lg shadow-red-500/20"
                >
                   <StopIcon className="w-8 h-8 animate-pulse" />
                   <span className="font-bold">Stop Recording</span>
                </button>
              )}

              {/* Last Recording Playback */}
              {recordingSession && !isRecording && (
                <div className="bg-virtuoso-900 rounded-lg p-3 border border-virtuoso-700 animate-fade-in">
                  <div className="text-xs text-gray-400 mb-2 flex justify-between">
                    <span>Last Take</span>
                    <span>{new Date(recordingSession.timestamp).toLocaleTimeString()}</span>
                  </div>
                  {recorderMediaType === 'video' ? (
                     <video 
                        ref={recordingRef as React.RefObject<HTMLVideoElement>} 
                        src={recordingSession.url} 
                        controls 
                        className="w-full rounded bg-black aspect-video mb-2"
                     />
                  ) : (
                    <audio 
                      ref={recordingRef as React.RefObject<HTMLAudioElement>} 
                      src={recordingSession.url} 
                      controls 
                      className="w-full h-10 mb-2" 
                    />
                  )}
                  
                  {/* Comparison Controls */}
                  {loopRegion && (
                    <button 
                      onClick={comparisonMode ? stopComparison : startComparison}
                      className={`w-full py-2 rounded font-medium text-sm transition-colors flex items-center justify-center gap-2 ${
                        comparisonMode 
                          ? 'bg-red-500/20 text-red-400 border border-red-500/50 hover:bg-red-500/30' 
                          : 'bg-virtuoso-gold/10 text-virtuoso-gold border border-virtuoso-gold/30 hover:bg-virtuoso-gold/20'
                      }`}
                    >
                       {comparisonMode ? (
                         <>Stop Comparison</>
                       ) : (
                         <>Compare with Loop (A-B)</>
                       )}
                    </button>
                  )}
                  {comparisonMode && (
                    <div className="mt-2 text-center text-xs font-mono text-virtuoso-accent animate-pulse">
                      {comparisonState === 'playingRef' ? "Playing Reference..." : "Playing Your Take..."}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* AI Coach Card */}
          <div className="bg-virtuoso-800 rounded-xl border border-virtuoso-700 overflow-hidden shadow-lg flex-1 flex flex-col min-h-[250px]">
            <div className="bg-gradient-to-r from-purple-900 to-virtuoso-800 px-4 py-3 border-b border-virtuoso-700 flex justify-between items-center">
              <h2 className="font-semibold text-gray-100 flex items-center gap-2">
                <SparklesIcon className="w-4 h-4 text-purple-400" />
                AI Practice Coach
              </h2>
            </div>
            
            <div className="p-4 flex-1 flex flex-col gap-3">
              <div className="flex-1 bg-virtuoso-900/50 rounded-lg p-3 text-sm text-gray-300 border border-virtuoso-700 overflow-y-auto max-h-40 scrollbar-thin scrollbar-thumb-virtuoso-700">
                {aiLoading ? (
                  <div className="flex items-center gap-2 text-purple-400">
                    <div className="w-2 h-2 bg-purple-400 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-purple-400 rounded-full animate-bounce delay-100"></div>
                    <div className="w-2 h-2 bg-purple-400 rounded-full animate-bounce delay-200"></div>
                    Thinking...
                  </div>
                ) : aiResponse ? (
                   <p className="leading-relaxed">{aiResponse}</p>
                ) : (
                  <p className="text-gray-500 italic">"How can I improve my staccato?"<br/>"Tips for playing fast scales?"</p>
                )}
              </div>

              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAskAI()}
                  placeholder="Ask for advice..."
                  className="flex-1 bg-virtuoso-900 border border-virtuoso-600 rounded px-3 py-2 text-sm focus:outline-none focus:border-purple-500 transition-colors"
                />
                <button 
                  onClick={handleAskAI}
                  disabled={aiLoading || !aiPrompt}
                  className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white p-2 rounded transition-colors"
                >
                  <SparklesIcon className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>

        </section>
      </main>

      {/* Settings & Guide Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-virtuoso-800 border border-virtuoso-700 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[80vh]">
            
            <div className="flex border-b border-virtuoso-700 p-4 items-center gap-2">
                 <BookOpenIcon className="w-5 h-5 text-gray-200" /> 
                 <h2 className="font-bold text-lg text-white">User Guide</h2>
            </div>
            
            <div className="p-6 overflow-y-auto flex-1">
              
                <div className="space-y-6 text-gray-300">
                  <section>
                    <h3 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
                      <UploadIcon className="w-5 h-5 text-virtuoso-accent" /> 
                      1. Load Your File
                    </h3>
                    <p className="text-sm">Click "Load File" at the top to upload your practice video or backing track. We support most formats (mp4, mp3, mov).</p>
                  </section>
                  
                  <section>
                    <h3 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
                      <LoopIcon className="w-5 h-5 text-virtuoso-gold" /> 
                      2. Master Difficult Sections
                    </h3>
                    <p className="text-sm mb-2">Use the loop controls to isolate parts:</p>
                    <ul className="list-disc list-inside text-sm space-y-1 ml-2 text-gray-400">
                      <li>Hit <b>SET A</b> to mark the start.</li>
                      <li>Hit <b>SET B</b> to mark the end.</li>
                      <li>Adjust playback speed (0.5x, 0.75x) to practice slowly.</li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
                      <RecordIcon className="w-5 h-5 text-red-500" /> 
                      3. Record & Compare
                    </h3>
                    <p className="text-sm">Record yourself playing along. Then use the <b>"Compare with Loop"</b> button to hear the reference track followed immediately by your recording to spot mistakes.</p>
                  </section>
                </div>
            </div>

            <div className="p-4 border-t border-virtuoso-700 bg-virtuoso-800 flex justify-end gap-3">
              <button 
                onClick={() => setShowSettings(false)}
                className="px-4 py-2 rounded bg-virtuoso-700 hover:bg-virtuoso-600 text-white transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;