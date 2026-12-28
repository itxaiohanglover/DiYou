/* DiYou 分享链接编解码（含花束、花瓶、包装纸、祝福与自创/画中旋律） */
import { clamp } from './config.js';
import { makeHumSong } from './melody.js';

export function humPayload(song) {
  if (!song || song.id !== 'hum') return undefined;
  return {
    k: song.key,
    b: song.bpm,
    n: song.seq.map(([m, b]) => (m ? m - song.key : 'r') + ':' + b).join(','),
  };
}

export function humFromPayload(h) {
  try {
    const seq = String(h.n).split(',').slice(0, 96).map(x => {
      const [o, b] = x.split(':');
      return [o === 'r' ? 0 : clamp(+h.k + (+o), 36, 96), clamp(+b || 0.5, 0.25, 4)];
    });
    if (!seq.length) return null;
    return makeHumSong(clamp(+h.k || 60, 48, 72), clamp(+h.b || 100, 50, 180), seq);
  } catch (e) {
    return null;
  }
}

export function encodeShareUrl(data) {
  return location.origin + location.pathname + '#b=' + btoa(unescape(encodeURIComponent(JSON.stringify(data))));
}

export function decodeShareHash(hash = location.hash) {
  const m = hash.match(/[#&]b=([^&]+)/);
  if (!m) return null;
  try {
    return JSON.parse(decodeURIComponent(escape(atob(m[1]))));
  } catch (e) {
    return null;
  }
}
