/** Bars for a label (plan §16.10, P1-31). Code 128: letters and signs one by one, digits two at a time. */
const WIDTHS = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 '
  + '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 '
  + '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232').split(' ');
const STOP = '2331112'; const TO_C = 99; const TO_B = 100; const START_B = 104; const START_C = 105;

/** The symbols, start to check digit. Null when a letter has no bars. */
export function symbols(text: string): number[] | null {
  if (!text || !/^[\x20-\x7e]+$/.test(text)) return null;
  const out: number[] = []; let set: 'B' | 'C' | null = null; let i = 0;
  while (i < text.length) {
    const run = /^\d*/.exec(text.slice(i))![0].length; const ends = i === 0 || i + run === text.length;
    // Two digits a symbol is worth the switch from 4 digits at an end, or 6 in the middle.
    if (set !== 'C' && (run >= (ends ? 4 : 6) || (i === 0 && run === 2 && text.length === 2)) && !(run % 2 && set === null && run < 5 && run < text.length)) {
      if (run % 2) { // an odd one goes first, on its own
        if (set === null) out.push(START_B);
        out.push(text.charCodeAt(i) - 32); i++; out.push(TO_C);
      } else out.push(set === null ? START_C : TO_C);
      set = 'C';
    } else if (set === null) { out.push(START_B); set = 'B'; }
    if (set === 'C') { while (/^\d\d/.test(text.slice(i))) { out.push(Number(text.slice(i, i + 2))); i += 2; } if (i < text.length) { out.push(TO_B); set = 'B'; } }
    else { out.push(text.charCodeAt(i) - 32); i++; }
  }
  out.push(out.reduce((s, v, n) => s + v * Math.max(1, n), 0) % 103);
  return out;
}
export type Bars = { /** [where it starts, how wide], in narrowest-bar widths */ bars: [number, number][]; width: number };
export function code128(text: string): Bars | null {
  const s = symbols(text); if (!s) return null;
  const bars: [number, number][] = []; let x = 0;
  [...s.map((v) => WIDTHS[v]), STOP].forEach((w) => [...w].forEach((d, n) => { if (n % 2 === 0) bars.push([x, Number(d)]); x += Number(d); }));
  return { bars, width: x };
}
