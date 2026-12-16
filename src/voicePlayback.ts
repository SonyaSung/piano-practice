const numeral = '[0-9０-９零〇一二兩两三四五六七八九十]+';
const at = (s: string) => {
  s = s.normalize('NFKC');
  if (/^\d+$/.test(s)) return Number(s);
  const digits: Record<string, number> = {零:0,〇:0,一:1,二:2,兩:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
  if (s in digits) return digits[s];
  const m = /^([一二兩两三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(s);
  return m ? (m[1] ? digits[m[1]] : 1) * 10 + (m[2] ? digits[m[2]] : 0) : NaN;
};
export function voicePlayback(text: string, now: number, duration: number) {
  if (!Number.isFinite(now) || !(duration > 0)) return null;
  const s = text.replace(/[\s，。！？、,.!?；;：:]/g, '').replace(/^請|^请/g,'');
  const range = new RegExp('^(?:從|从|起點|起点|起始)第?(' + numeral + ')秒(?:播放|播)?(?:到|至|終點(?:到)?|终点(?:到)?|結束(?:在)?|结束(?:在)?)第?(' + numeral + ')秒(?:開始播放|开始播放|播放|播)?$').exec(s);
  if (range) {
    const start = at(range[1]), end = at(range[2]);
    return Number.isFinite(start) && Number.isFinite(end) && start < end && end <= duration ? { start, end } : null;
  }
  const mixed = new RegExp('^(?:回到前|往回|向後|向后|倒退|退回|起點前|起点前)(' + numeral + ')秒(?:播放|播)?(?:到|至|終點(?:到)?|终点(?:到)?)第?(' + numeral + ')秒(?:播放|播)?$').exec(s);
  if (mixed) {
    const seconds = at(mixed[1]), end = at(mixed[2]);
    const start = Math.max(0, now - seconds);
    return seconds > 0 && Number.isFinite(end) && start < end && end <= duration ? { start, end } : null;
  }
  const back = new RegExp('^(?:回到前|往回|向後|向后|倒退|退回|起點前|起点前)(' + numeral + ')秒(?:繼續|继续|再)?(?:播放|播)?(到這裡|到这里|到現在|到现在|終點是現在|终点是现在)?$').exec(s);
  if (!back) return null;
  const seconds = at(back[1]);
  if (!(seconds > 0)) return null;
  const start = Math.max(0, now - seconds);
  return back[2] ? (now > start ? { start, end: now } : null) : { start, end: null };
}
export function voiceControl(text: string) {
  const s = text.normalize('NFKC').replace(/[\s，。！？、,!?；;：:]/g, '').replace(/\.$/,'').replace(/^[請请]/, '');
  if (/^(?:暫停|暂停|暫停播放|暂停播放|停止播放)$/.test(s)) return { type: 'pause' } as const;
  if (/^(?:播放|繼續|继续|繼續播放|继续播放|恢復播放|恢复播放)$/.test(s)) return { type: 'resume' } as const;
  if (/^(?:重播|重新播放|從頭播放|从头播放|再播一遍|再播一次)$/.test(s)) return { type: 'replay' } as const;
  if (/^(?:開啟|开启|打開|打开|開始|开始)(?:循環|循环)(?:播放)?$/.test(s)) return { type: 'loop', value: true } as const;
  if (/^(?:關閉|关闭|停止|取消)(?:循環|循环)(?:播放)?$/.test(s)) return { type: 'loop', value: false } as const;
  if (/^(?:正常速度|原速|一倍速|1倍速)(?:播放)?$/.test(s)) return { type: 'rate', value: 1 } as const;
  if (/^(?:慢放|半速)(?:播放)?$/.test(s)) return { type: 'rate', value: 0.5 } as const;
  const speed = /^(?:(?:改用|速度|速度調到|速度调到|用))?(0\.(?:25|5|75)|1(?:\.(?:25|5|75))?|2)倍(?:速)?(?:播放)?$/.exec(s);
  return speed ? { type: 'rate', value: Number(speed[1]) } as const : null;
}