/*
 * Godzilla's theme (Akira Ifukube, the 1954 main title): its tune from the published piano arrangement's first
 * page (Mimi Koike, Musicnotes MN0200756; 150 BPM, its bars of 4/4 and 5/4), in score.js's format:
 * put(instrument, beat, midi note(s), beats, velocity 0..1). 150 BPM, 39 beats: 15.6 s.
 * The three falling notes (C B A, twice), then the long run (C B A G A B C B A) in a bar of five; again; the same
 * a step up over G (D C B); a last two bars running down and back. Heavy brass in octaves on the tune, low
 * strings biting under it, and the stomp: chords on every beat, accented on the first and third (in 5/4 on the
 * first and fourth), the kick and timpani pounding on the accents.
 */
const A1 = [[0, 60], [0.5, 59], [1, 57], [2, 60], [2.5, 59], [3, 57]] // C B A, C B A (each a rest after)
const A2 = [60, 59, 57, 55, 57, 59, 60, 59, 57] // the run, eighths
const up = (ph, k) => ph.map(([b, n]) => [b, n + k])
// The tune, bar by bar: [bar's beats, notes as [beat, midi] (eighths) or a run from beat 0, the chord].
const BARS = [
  [4, A1, 'F'], [5, A2, 'F'], [4, A1, 'F'], [5, A2, 'F'],
  [4, up(A1, 2), 'G'], [5, [62, 60, 59, 57, 59, 60, 62, 60, 59], 'G'], [4, up(A1, 2), 'G'],
  [4, [62, 60, 59, 57, 59, 60, 62, 60], 'G'], [4, [59, 62, 62, 60, 60, 59, 59, 57], 'G'],
]
const CH = { F: [41, [48, 53, 57]], G: [43, [50, 55, 59]] } // bass, chord

export default {
  bpm: 150,
  beats: 39,
  opts: { loop: true, gain: 0.36, wet: 0.28 },
  write(put) {
    let b0 = 0
    for (const [len, tune, name] of BARS) {
      const notes = typeof tune[0] === 'number' ? tune.map((n, i) => [i / 2, n]) : tune
      for (const [o, n] of notes) {
        put('brass', b0 + o, [n, n + 12], 0.42, 1)
        put('strings', b0 + o, [n - 12, n], 0.22, 0.75)
      }
      // the stomp: a chord on every beat, accents on 1 and 3 (in 5/4, on 1 and 4)
      const [bass, ch] = CH[name]
      for (let q = 0; q < len; q++) {
        const acc = q === 0 || q === (len === 5 ? 3 : 2)
        put('strings', b0 + q, acc ? [bass, ...ch] : [bass, bass + 7], 0.3, acc ? 0.8 : 0.5)
        put('bass', b0 + q, bass, 0.5, acc ? 0.9 : 0.6)
        put('kick', b0 + q, 0, 0.4, acc ? 1 : 0.6)
        if (acc) { put('timp', b0 + q, bass, 1, 0.95); put('brass', b0 + q, [bass, bass + 12], 0.45, 0.6) }
        else put('snare', b0 + q, 0, 0.2, 0.4)
      }
      b0 += len
    }
    put('roll', 37, 0, 2, 0.6) // into the top of the loop
    put('hat', 0, 1, 0.5, 0.7)
  },
}
