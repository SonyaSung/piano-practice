import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capgo/capacitor-speech-recognition';

export const isNativeIos = Capacitor.getPlatform() === 'ios' && Capacitor.isNativePlatform();
let stopping = Promise.resolve();
export const waitForNativeSpeech = () => stopping;

// Same minimal interface as the browser recognizer, but dispatch final transcripts only.
export class NativePracticeSpeech {
  lang = 'zh-TW';
  continuous = true;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  private active = false;
  private launched = false;
  private generation = 0;

  start() { void this.listen(++this.generation); }

  private async listen(generation: number) {
    this.active = true;
    const isLive = () => this.active && this.generation === generation;
    try {
      await stopping;
      if (!isLive()) return;
      const current = await SpeechRecognition.checkPermissions();
      if (!isLive()) return;
      const permissions = current.speechRecognition === 'granted' ? current : await SpeechRecognition.requestPermissions();
      if (!isLive()) return;
      if (permissions.speechRecognition !== 'granted') {
        this.onerror?.({ error: 'not-allowed' });
        return;
      }
      const available = await SpeechRecognition.available();
      if (!isLive()) return;
      if (!available.available) {
        this.onerror?.({ error: 'service-not-allowed' });
        return;
      }
      this.launched = true;
      const final = SpeechRecognition.start({
        language: this.lang, maxResults: 1, partialResults: false,
        contextualStrings: ['播放', '循環播放', '左手視角', '右手視角', '零點七五倍速', '往回播放前面五秒'],
      });
      this.onstart?.();
      const { matches } = await final;
      this.launched = false;
      const transcript = matches?.[0]?.trim();
      if (isLive() && transcript) this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript } }] });
    } catch (error) {
      this.launched = false;
      if (isLive()) {
        const reason = error instanceof Error ? error.message : String(error);
        this.onerror?.({ error: /no speech|no match|silence|timeout/i.test(reason) ? 'no-speech' : 'audio-capture' });
      }
    } finally {
      if (isLive()) this.onend?.();
      this.active = false;
    }
  }

  abort() {
    this.active = false;
    ++this.generation;
    if (this.launched) {
      this.launched = false;
      stopping = SpeechRecognition.stop().then(() => undefined, () => undefined);
    }
  }
}
