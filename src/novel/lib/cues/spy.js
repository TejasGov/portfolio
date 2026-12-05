/*
 * The James Bond theme (Monty Norman, arranged by John Barry): its tune from Hooktheory's TheoryTab transcription
 * (E minor, 139 BPM), in score.js's format: put(instrument, beat, midi note(s), beats, velocity 0..1). A touch
 * quicker here, 144 BPM, 48 beats: 20 s. The chromatic vamp over E (B, C, C-sharp, C, two beats each) runs
 * under everything; the guitar riff (E F-sharp, E G, twice, the second time falling F-sharp F E into D-sharp D,
 * B A B) on the lead an octave down with a plucked attack; the brass answer (E G D-sharp D, G B F-sharp F,
 * A D B-flat A, E G D-sharp D); the last chord, E minor with a major seventh and a ninth.
 */
const VAMP = [59, 60, 61, 60] // B C C# C, the line over E
// The riff: [beat, midi, beats] from the transcription's beat 17 (its bars at 17 and 33, the ending at 41).
const RIFF = [
  [0, 64, 0.5], [0.5, 66, 0.25], [0.75, 66, 0.25], [1, 66, 0.5], [1.5, 66, 1], [2.5, 64, 0.5], [3, 64, 0.5], [3.5, 64, 0.5],
  [4, 64, 0.5], [4.5, 67, 0.25], [4.75, 67, 0.25], [5, 67, 0.5], [5.5, 67, 1], [6.5, 66, 0.5], [7, 66, 0.5], [7.5, 66, 0.5],
  [8, 64, 0.5], [8.5, 66, 0.25], [8.75, 66, 0.25], [9, 66, 0.5], [9.5, 66, 1], [10.5, 64, 0.5], [11, 64, 0.5], [11.5, 64, 0.5],
  [12, 64, 0.5], [12.5, 67, 0.25], [12.75, 67, 0.25], [13, 67, 0.5], [13.5, 67, 1], [14.5, 66, 0.5], [15, 65, 0.5], [15.5, 64, 0.5],
  [16, 75, 0.5], [16.5, 74, 2.5], [19, 71, 0.5], [19.5, 69, 0.5], [20, 71, 4],
]
// The brass answer, from the transcription's beat 49: four rising pairs of a short note and a longer one.
const BRASS = [
  [0, 52, 0.5], [0.5, 55, 0.75], [1.5, 63, 0.5], [2, 62, 0.75],
  [3, 55, 0.5], [3.5, 59, 0.75], [4.5, 66, 0.5], [5, 65, 0.75],
  [6, 57, 0.5], [6.5, 62, 0.75], [7.5, 70, 0.5], [8, 69, 0.75],
  [9, 64, 0.5], [9.5, 67, 0.75], [10.5, 75, 0.5], [11, 74, 1],
]

export default {
  bpm: 144,
  beats: 48,
  opts: { loop: true, gain: 0.42, wet: 0.25 },
  write(put) {
    // the vamp (0 .. 44): strings hold the chromatic line over E, the bass pulses E
    for (let b = 0; b < 44; b += 2) {
      const n = VAMP[(b / 2) % 4]
      put('strings', b, [52, 55, n], 1.95, b < 8 ? 0.55 : 0.4)
      put('pad', b, [n, n + 12], 2, 0.35)
      put('bass', b, 40, 0.9, 0.75)
      put('bass', b + 1.5, 40, 0.4, 0.55)
    }
    // drums: a ride's swing on the hats, a light backbeat once the riff is in
    for (let b = 0; b < 44; b++) {
      put('hat', b, 0, 0.1, 0.45)
      if (b >= 8) put('hat', b + 2 / 3, 0, 0.1, 0.3)
      if (b >= 8 && b % 2) put('snare', b, 0, 0.2, 0.3)
      if (b % 4 === 0) put('kick', b, 0, 0.4, 0.6)
    }
    put('roll', 7, 0, 1, 0.35)
    // the riff (8 .. 32): the lead an octave down for the twang, a pluck on every note for the pick's attack
    for (const [o, n, d] of RIFF) {
      put('lead', 8 + o, n - 12, d * 0.9, 0.85)
      put('pizz', 8 + o, n - 12, 0.2, 0.8)
    }
    // the brass answer (32 .. 44), the octave above doubling it, a stab on each long note
    for (const [o, n, d] of BRASS) {
      put('brass', 32 + o, [n, n + 12], d - 0.05, d > 0.5 ? 1 : 0.85)
      if (d > 0.5) { put('stab', 32 + o, [n, n + 12], 0.3, 0.7); put('snare', 32 + o, 0, 0.2, 0.5) }
    }
    put('roll', 43, 0, 1, 0.5)
    // the last chord (44 .. 48): E minor, its major seventh and ninth
    put('brass', 44, [52, 55, 59, 63, 66], 3.6, 0.8)
    put('strings', 44, [64, 67, 71, 75, 78], 3.8, 0.6)
    put('bass', 44, 40, 3.5, 0.8)
    put('timp', 44, 40, 1, 0.9)
    put('kick', 44, 0, 0.5, 0.9)
    put('hat', 44, 1, 0.5, 0.8)
    put('pizz', 44, 64, 0.3, 0.7); put('pizz', 44.25, 67, 0.3, 0.6); put('pizz', 44.5, 71, 0.3, 0.6); put('pizz', 44.75, 75, 0.3, 0.6)
  },
}
