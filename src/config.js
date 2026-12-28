/* DiYou 配置与音乐/花谱映射常量（无外部依赖） */

export const ASSET_VER = 'styleA8';
export const HUM_MAX = 25; // 最长录制 / 截取秒数

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 8 种核心花与 10 种花色中文映射
export const CN_T = {
  hydrangea: '绣球', sunflower: '向日葵', rose: '玫瑰', tulip: '郁金香',
  lily: '百合', carnation: '康乃馨', daisy: '雏菊', gyps: '满天星',
};
export const CN_C = {
  Red: '红', Pink: '粉', White: '白', Yellow: '黄', Blue: '蓝',
  Purple: '紫', Orange: '橙', Green: '绿', Coral: '珊瑚', Champagne: '香槟',
};
export const CN_SAY = [
  '蓝与紫，点缀一抹淡黄', '粉与紫，温柔相拥', '明亮的黄，点缀一抹蓝',
  '柔粉与淡蓝，浪漫微风', '甜粉与明黄，满怀祝福', '红与奶油，经典浪漫', '白与绿，清雅点缀粉',
];

// 花谱：8 种花 = do re mi fa sol la si 高音do（从大到小、从低到高）
export const NOTE_ORDER = ['hydrangea', 'sunflower', 'rose', 'tulip', 'lily', 'carnation', 'daisy', 'gyps'];
export const NOTE_OF = Object.fromEntries(NOTE_ORDER.map((t, i) => [t, i]));
export const SOLF = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si', 'do’'];
export const DEG_STEP = [0, 2, 4, 5, 7, 9, 11, 12];
export const SEMI2DEG = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];

export function songDeg(m, key) {
  const d = m - key, s = ((d % 12) + 12) % 12, deg = SEMI2DEG[s];
  return deg === 0 && d >= 12 ? 7 : deg;
}

// 乐器采样映射（对应 assets/sounds/*.mp3）
export const SAMPLE_OF = { pluck: 'guitar', musicbox: 'musicbox', marimba: 'marimba', piano: 'piano' };

// 自创花束默认曲目与自动编曲和弦进行
export const CUSTOM_SONG = { id: 'custom', name: '我的花束', mood: '自创', bpm: 108 };
export const PENTA = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86];
export const AUTO_CHORDS_A = [[48, 55], [43, 50], [45, 52], [41, 48]]; // C - G - Am - F
export const AUTO_CHORDS_B = [[41, 48], [43, 50], [40, 47], [45, 52]]; // F - G - Em - Am

// 简谱横滑输入法键位
export const HUM_KEYS = [
  { label: '0', sub: '休止', off: null },
  { label: '5,', sub: '百合', off: -5 }, { label: '6,', sub: '康乃馨', off: -3 }, { label: '7,', sub: '雏菊', off: -1 },
  { label: '1', sub: '绣球', off: 0 }, { label: '2', sub: '向日葵', off: 2 }, { label: '3', sub: '玫瑰', off: 4 },
  { label: '4', sub: '郁金香', off: 5 }, { label: '5', sub: '百合', off: 7 }, { label: '6', sub: '康乃馨', off: 9 }, { label: '7', sub: '雏菊', off: 11 },
  { label: "1'", sub: '满天星', off: 12 }, { label: "2'", sub: '向日葵', off: 14 }, { label: "3'", sub: '玫瑰', off: 16 }, { label: "5'", sub: '百合', off: 19 },
];

// 花色心意表
export const COLOR_MEAN = [
  ['#c4343c', '红', '热烈的爱'], ['#f28aa4', '粉', '温柔与感谢'], ['#fbf2e2', '白', '纯洁真诚'],
  ['#f6d36c', '黄', '友谊与明亮'], ['#e88766', '橙 / 珊瑚', '活力与温暖'], ['#a988d6', '紫', '浪漫与思念'],
  ['#7a9fe0', '蓝', '宁静与希望'], ['#b4cc82', '绿', '自然与新生'], ['#f5d7b0', '香槟', '优雅与感激'],
];

// 品牌寓意三页引导
export const GUIDE_STEPS = [
  { title: 'DiYou', sub: 'DIY your flower is DIY your life.', lines: ['亲手做花，也亲手创造生活。'] },
  { title: '花谱', lines: ['花是琴键，歌是乐谱。', '花开有时，心事成歌。'] },
  { title: '化境', lines: ['在这里，听见的，和看见的，都能变成花。'] },
];
