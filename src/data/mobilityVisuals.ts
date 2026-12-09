// GIF: ExerciseDB (bootstrapping-lab/exercisedb-api), хранятся локально в public/mobility для офлайна.
export const MOBILITY_GIFS: Record<string, string> = {
  // Разминка
  'wu-jog': 'oLrKqDH.gif',
  'wu-rope': 'e1e76I2.gif',
  'wu-cardio-machine': 'rjtuP6X.gif',
  'wu-arm-hug': '3uj0Ozg.gif',
  'wu-wrist-circles': '2zNKRUB.gif',
  'wu-worlds-greatest': 'DFGXwZr.gif',
  'wu-deep-squat': '75Bgtjy.gif',
  'wu-walking-lunge': 'IZVHb27.gif',
  'wu-ankle-circles': 'uL9CsKm.gif',
  'wu-side-bend': '1jXLYEw.gif',
  'wu-calf-raise': 'bJYHBIN.gif',
  'wu-glute-bridge': 'u0cNiij.gif',
  'wu-side-plank': 'RKjH6Lt.gif',
  'wu-dead-bug': 'iny3m5y.gif',
  'wu-scap-pushup': 'jV65tKx.gif',
  'wu-scap-pull': 'uTBt1HV.gif',
  'wu-pushup-light': 'I4hDWkc.gif',

  // Растяжка
  'st-cross-body': 'xifhB5W.gif',
  'st-triceps-overhead': 'Z5YStHW.gif',
  'st-neck-side': 'x2chWLO.gif',
  'st-lat-side': '1jXLYEw.gif',
  'st-spinal-twist': '6sYyrRX.gif',
  'st-cobra': 'DIVyqrU.gif',
  'st-hamstring-lying': 'sU5BrfP.gif',
  'st-butterfly': 'bWlZvXh.gif',
  'st-calf-wall': 'm0tCHqc.gif',
  'st-deep-squat-hold': '75Bgtjy.gif'
};

export function getMobilityGifUrl(id: string): string | undefined {
  const file = MOBILITY_GIFS[id];
  return file ? `${import.meta.env.BASE_URL}mobility/${file}` : undefined;
}
