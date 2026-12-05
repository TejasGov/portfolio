/*
 * The Jurassic Park theme (John Williams): its tune from Hooktheory's TheoryTab transcription (written in D in
 * doubled note values, 91 BPM), checked note for note against the score excerpt in Film Music Notes' analysis
 * (in B-flat), and its harmony from that excerpt: I and IV, the flat-seventh chord (A-flat) under the E-flat,
 * a close on F. In score.js's format: put(instrument, beat, midi note(s), beats, velocity 0..1).
 * B-flat major, 108 BPM, 36 beats: 20 s. A T. rex's footfalls and a snare roll swelling over a low F build to
 * the theme (4 .. 35): horns and trumpets in octaves on the tune, strings and a pad on the chords, the low
 * strings on the bass, timpani on each change of chord, a cymbal on the two high points.
 */
// The tune: [beat, midi, beats]. B-flat A B-flat; again; up to C and E-flat; down through D B-flat C A F; D B-flat C;
// F B-flat E-flat; D D C C.
const THEME = [
  [4, 70, 3], [7, 70, 0.5], [7.5, 69, 0.5], [8, 70, 3], [11, 70, 0.5], [11.5, 69, 0.5],
  [12, 70, 1.5], [13.5, 72, 0.5], [14, 72, 1.5], [15.5, 75, 0.5], [16, 75, 3], [19, 74, 0.5], [19.5, 70, 0.5],
  [20, 72, 1.5], [21.5, 69, 0.5], [22, 65, 1], [23, 74, 0.5], [23.5, 70, 0.5], [24, 72, 3], [27, 77, 0.5], [27.5, 70, 0.5],
  [28, 75, 1.5], [29.5, 74, 0.5], [30, 74, 1.5], [31.5, 72, 0.5], [32, 72, 3],
]
// The chords under it: [beat, bass, chord, beats].
const HARM = [
  [4, 34, [58, 62, 65], 4], // B-flat
  [8, 39, [55, 58, 63], 4], // E-flat over its root
  [12, 34, [58, 62, 65], 2], // B-flat
  [14, 41, [58, 62, 65], 2], // B-flat over F
  [16, 34, [56, 60, 63], 2], // A-flat over B-flat
  [18, 34, [58, 62, 65], 2], // B-flat
  [20, 41, [57, 60, 65], 2], // F
  [22, 41, [58, 62, 65], 2], // B-flat over F
  [24, 41, [57, 60, 65], 4], // F
  [28, 43, [55, 58, 63], 2], // E-flat over G
  [30, 41, [58, 62, 65], 2], // B-flat over F
  [32, 40, [58, 60, 64], 2], // C7 over E
  [34, 41, [57, 60, 65], 2], // F
]

export default {
  bpm: 108,
  beats: 36,
  opts: { loop: true, gain: 0.45, wet: 0.3 },
  write(put) {
    // ---- the build (0 .. 4): two footfalls, then a roll and a tremble of low strings on F swelling into the theme
    for (const [b, v] of [[0, 0.75], [1.5, 0.9]]) { put('timp', b, 41, 1, v); put('kick', b, 0, 0.5, v) }
    put('roll', 2, 0, 2, 0.7)
    for (let b = 2; b < 4; b += 0.25) put('strings', b, [41, 53], 0.2, 0.3 + 0.4 * ((b - 2) / 2))
    put('brass', 2, [41, 53], 2, 0.5)
    put('hat', 3.75, 1, 0.3, 0.6)
    // ---- the theme (4 .. 35)
    for (const [b, n, d] of THEME) {
      put('brass', b, [n, n - 12], d - 0.06, d >= 1.5 ? 1 : 0.9)
      if (b >= 20) put('strings', b, n + 12, d - 0.06, 0.45) // the violins join for the second half
    }
    for (const [b, bass, ch, d] of HARM) {
      put('strings', b, [bass, bass + 12], d, 0.55)
      put('strings', b, ch, d, 0.4)
      put('pad', b, ch.map(n => n + 12), d, 0.45)
      put('timp', b, bass < 38 ? bass + 12 : bass, 1, b === 4 ? 1 : 0.6)
    }
    put('kick', 4, 0, 0.5, 0.9)
    for (const b of [16, 28]) { put('hat', b, 1, 0.5, 0.7); put('roll', b - 1, 0, 1, 0.4) }
    // ---- the close (34 .. 36): the F chord held, a last footfall far off
    put('timp', 35, 41, 1, 0.45)
  },
}
