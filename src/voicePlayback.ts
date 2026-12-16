const numeral = '[0-9０-９零〇一二兩两三四五六七八九十百千萬万]+';
const time = '(?:' + numeral + '分(?:鐘|钟)?)?' + numeral + '(?:[.．][0-9０-９]+)?秒';
const at = (value: string) => {
  const s = value.normalize('NFKC');
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const digits: Record<string, number> = {零:0,〇:0,一:1,二:2,兩:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
  const units: Record<string, number> = {十:10,百:100,千:1000,萬:10000,万:10000};
  let total = 0, group = 0, n = 0;
  for (const char of s) {
    if (char in digits) n = n * 10 + digits[char];
    else if (units[char] === 10000) { total += (group + n || 1) * 10000; group = n = 0; }
    else if (char in units) { group += (n || 1) * units[char]; n = 0; }
    else return NaN;
  }
  return total + group + n;
};
const secondsAt = (s: string) => {
  const m = /^(?:(.+?)分(?:鐘|钟)?)?(.+?)秒$/.exec(s);
  if (!m) return NaN;
  return (m[1] ? at(m[1]) * 60 : 0) + at(m[2]);
};
export function voicePlayback(text: string, now: number, duration: number) {
  if (!Number.isFinite(now) || !(duration > 0)) return null;
  const s = text.normalize('NFKC').replace(/[\s，。！？、,!?；;：:]/g, '').replace(/\.$/, '').replace(/^[請请]/,'');
  const endpoints = '(?:到|至|終點(?:到)?|终点(?:到)?|結束(?:在)?|结束(?:在)?)第?';
  const range = new RegExp('^(?:播放|播|放)?(?:從|从|起點|起点|起始)?第?(' + time + '|' + numeral + ')(?:播放|播|放)?' + endpoints + '(' + time + ')(?:開始播放|开始播放|播放|播|放)?$').exec(s);
  if (range) {
    const start = range[1].endsWith('秒') ? secondsAt(range[1]) : at(range[1]);
    const end = secondsAt(range[2]);
    return Number.isFinite(start) && Number.isFinite(end) && start < end && end <= duration ? { start, end } : null;
  }
  const spokenRewind = new RegExp('^(?:往回|退回|倒退)(?:播放|播|放)(?:前面|前)(' + time + ')$').exec(s);
  if (spokenRewind) {
    const seconds = secondsAt(spokenRewind[1]);
    return seconds > 0 ? { start: Math.max(0, now - seconds), end: null } : null;
  }
  const relative = '^(?:回到前|往回|向後|向后|倒退|退回|起點前|起点前)(' + time + ')';
  const mixed = new RegExp(relative + '(?:播放|播|放)?' + endpoints + '(' + time + ')(?:播放|播|放)?$').exec(s);
  if (mixed) {
    const seconds = secondsAt(mixed[1]), end = secondsAt(mixed[2]);
    const start = Math.max(0, now - seconds);
    return seconds > 0 && Number.isFinite(end) && start < end && end <= duration ? { start, end } : null;
  }
  const back = new RegExp(relative + '(?:繼續|继续|再)?(?:播放|播|放)?(到這裡|到这里|到現在|到现在|終點是現在|终点是现在)?$').exec(s);
  if (!back) return null;
  const seconds = secondsAt(back[1]);
  if (!(seconds > 0)) return null;
  const start = Math.max(0, now - seconds);
  return back[2] ? (now > start ? { start, end: now } : null) : { start, end: null };
}
export function voiceLoopRange(text: string, duration: number) {
  const spoken = text.normalize('NFKC').replace(/[\s，。！？、,!?；;：:]/g, '').replace(/\.$/, '').replace(/^[請请]/,'');
  const match = /^(?:一直|重複|重复|循環|循环)(?:播放|播|放)?(.+)$/.exec(spoken)
    ?? /^(.+?)(?:的)?(?:循環|循环|重複|重复)(?:播放|播|放)?$/.exec(spoken);
  if (!match) return null;
  const range = voicePlayback(match[1], 0, duration);
  return range && range.end !== null ? { start: range.start, end: range.end } : null;
}

export function voiceControl(text: string) {
  const s = text.normalize('NFKC').replace(/[\s，。！？、,!?；;：:]/g, '').replace(/\.$/,'').replace(/^[請请]/, '');
  if (/^(?:暫停|暂停|暫停播放|暂停播放|停止播放)$/.test(s)) return { type: 'pause' } as const;
  if (/^(?:播放|繼續|继续|繼續播放|继续播放|恢復播放|恢复播放)$/.test(s)) return { type: 'resume' } as const;
  if (/^(?:重播|重新播放|從頭播放|从头播放|再播一遍|再播一次)$/.test(s)) return { type: 'replay' } as const;
  if (/^(?:(?:開啟|开启|打開|打开|開始|开始)(?:循環|循环)(?:播放)?|(?:循環|循环|重複|重复)播放)$/.test(s)) return { type: 'loop', value: true } as const;
  if (/^(?:關閉|关闭|停止|取消)(?:循環|循环)(?:播放)?$/.test(s)) return { type: 'loop', value: false } as const;
  if (/^(?:正常速度|原速|一倍速|1倍速)(?:播放)?$/.test(s)) return { type: 'rate', value: 1 } as const;
  if (/^(?:加速|快一點|快一点|再快一點|再快一点)(?:播放)?$/.test(s)) return { type: 'stepRate', value: 0.25 } as const;
  if (/^(?:減速|减速|慢一點|慢一点|再慢一點|再慢一点)(?:播放)?$/.test(s)) return { type: 'stepRate', value: -0.25 } as const;
  if (/^(?:慢放|半速)(?:播放)?$/.test(s)) return { type: 'rate', value: 0.5 } as const;
  const spokenDigits: Record<string,string> = {零:'0',〇:'0',一:'1',二:'2',兩:'2',两:'2',四:'4',五:'5',七:'7',點:'.',点:'.'};
  const normalizedRate = s.replace(/[零〇一二兩两四五七點点]/g, digit => spokenDigits[digit]);
  const speed = /^(?:(?:改用|速度|速度調到|速度调到|用))?(0\.(?:25|5|75)|1(?:\.(?:25|5|75))?|2)倍(?:速)?(?:播放)?$/.exec(normalizedRate);
  return speed ? { type: 'rate', value: Number(speed[1]) } as const : null;
}
export function stepPlaybackRate(current: number, delta: number) {
  return Math.max(0.25, Math.min(2, Math.round((current + delta) * 4) / 4));
}
export function clampPan(x: number, y: number, zoom: number, width: number, height: number) {
  const scale = Math.max(0, (zoom - 1) / 2);
  const maxX = width * scale, maxY = height * scale;
  return { x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) };
}
