declare module 'signalsmith-stretch' {
  export type StretchNode = AudioWorkletNode & {
    schedule(options: { active?: boolean; semitones?: number; rate?: number }): Promise<unknown>;
  };
  const create: {
    (context: AudioContext): Promise<StretchNode>;
    moduleUrl?: string;
  };
  export default create;
}
