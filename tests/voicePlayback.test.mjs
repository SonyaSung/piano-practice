import test from 'node:test';
import assert from 'node:assert/strict';
import { voicePlayback as p, voiceControl as c } from '../src/voicePlayback.ts';
const cases = [
  ['absolute range', p('請從第五秒播到第十二秒。',20,60), {start:5,end:12}],
  ['start/end labels', p('起點第５秒，終點第１２秒',20,60), {start:5,end:12}],
  ['relative start with explicit end', p('起點前五秒，終點第十八秒',20,60), {start:15,end:18}],
  ['relative start after end', p('往回五秒播到第十二秒',20,60), null],
  ['relative range', p('往回五秒播到這裡',20,60), {start:15,end:20}],
  ['clamp at zero', p('請回到前五秒播放',3,60), {start:0,end:null}],
  ['reversed range', p('從第十二秒播到第五秒',20,60), null],
  ['beyond duration', p('從第五秒播到第九十秒',20,60), null],
  ['irrelevant sentence', p('今天彈五秒',20,60), null],
  ['pause', c('暂停'), {type:'pause'}],
  ['resume', c('繼續播放'), {type:'resume'}],
  ['replay', c('重播'), {type:'replay'}],
  ['loop on', c('開啟循環'), {type:'loop',value:true}],
  ['loop off', c('關閉循環'), {type:'loop',value:false}],
  ['fractional rate', c('用0.75倍速'), {type:'rate',value:0.75}],
  ['half speed', c('半速'), {type:'rate',value:0.5}],
  ['original speed', c('原速'), {type:'rate',value:1}],
  ['reject negation', c('我沒有說暫停'), null],
];
for (const [name, actual, expected] of cases) test(name, () => assert.deepEqual(actual, expected));
