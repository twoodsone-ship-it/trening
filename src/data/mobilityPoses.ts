import type { Pose, PoseAnimation } from '../utils/poseKinematics';

const STAND: Pose = {
  root: [100, 106],
  torso: 180,
  head: 0,
  armNear: [0, 0],
  armFar: [0, 0],
  legNear: [0, 0],
  legFar: [0, 0]
};

export const MOBILITY_POSE_ANIMATIONS: Record<string, PoseAnimation> = {
  // ── Разминка: Общий разогрев ──
  'wu-march': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [110, 145],
          armFar: [-35, 25],
          legNear: [5, -10],
          legFar: [95, 5]
        },
        ms: 550,
        hold: 100
      },
      {
        pose: {
          ...STAND,
          armNear: [-35, 25],
          armFar: [110, 145],
          legNear: [95, 5],
          legFar: [5, -10]
        },
        ms: 550,
        hold: 100
      }
    ]
  },

  'wu-jacks': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [6, 4],
          armFar: [-6, -4],
          legNear: [4, 0],
          legFar: [-4, 0]
        },
        ms: 520,
        hold: 100
      },
      {
        pose: {
          ...STAND,
          root: [100, 102],
          armNear: [152, 168],
          armFar: [-152, -168],
          legNear: [28, 22],
          legFar: [-28, -22]
        },
        ms: 520,
        hold: 100
      }
    ]
  },

  'wu-sidestep': {
    frames: [
      {
        pose: {
          ...STAND,
          root: [86, 106],
          armNear: [-12, -10],
          armFar: [12, 10],
          legNear: [6, -4],
          legFar: [-6, 4]
        },
        ms: 650,
        hold: 150
      },
      {
        pose: {
          ...STAND,
          root: [114, 110],
          armNear: [125, 130],
          armFar: [-125, -130],
          legNear: [28, 12],
          legFar: [-28, -12]
        },
        ms: 650,
        hold: 150
      }
    ]
  },

  // ── Разминка: Мобилизация ──
  'wu-neck': {
    frames: [
      { pose: { ...STAND, head: -35 }, ms: 800, hold: 250 },
      { pose: { ...STAND, head: 0 }, ms: 700, hold: 150 },
      { pose: { ...STAND, head: 35 }, ms: 800, hold: 250 },
      { pose: { ...STAND, head: 0 }, ms: 700, hold: 150 }
    ]
  },

  'wu-shrug-roll': {
    frames: [
      { pose: { ...STAND, armNear: [-22, -8], armFar: [-18, -5] }, ms: 600, hold: 120 },
      { pose: { ...STAND, armNear: [155, 15], armFar: [150, 15] }, ms: 600, hold: 150 },
      { pose: { ...STAND, armNear: [28, 8], armFar: [24, 5] }, ms: 600, hold: 120 },
      { pose: { ...STAND, armNear: [-5, 0], armFar: [0, 0] }, ms: 600, hold: 150 }
    ]
  },

  'wu-arm-circles': {
    frames: [
      { pose: { ...STAND, armNear: [10, 10], armFar: [-10, -10] }, ms: 600, hold: 100 },
      { pose: { ...STAND, armNear: [95, 95], armFar: [85, 85] }, ms: 600, hold: 100 },
      { pose: { ...STAND, armNear: [180, 180], armFar: [172, 172] }, ms: 600, hold: 150 },
      { pose: { ...STAND, armNear: [95, 95], armFar: [85, 85] }, ms: 600, hold: 100 }
    ]
  },

  'wu-band-pass': {
    props: [{ kind: 'band', from: 'handNear', to: 'handFar' }],
    frames: [
      { pose: { ...STAND, armNear: [42, 42], armFar: [20, 20] }, ms: 800, hold: 200 },
      { pose: { ...STAND, armNear: [176, 176], armFar: [162, 162] }, ms: 800, hold: 150 },
      { pose: { ...STAND, armNear: [-42, -42], armFar: [-62, -62] }, ms: 800, hold: 250 },
      { pose: { ...STAND, armNear: [176, 176], armFar: [162, 162] }, ms: 800, hold: 150 }
    ]
  },

  'wu-cat-cow': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        // Прогиб (корова)
        pose: {
          root: [64, 142],
          torso: 100,
          head: 44,
          armNear: [32, 18],
          armFar: [24, 14],
          legNear: [0, -90],
          legFar: [-6, -90]
        },
        ms: 950,
        hold: 300
      },
      {
        // Округление (кошка)
        pose: {
          root: [64, 138],
          torso: 105,
          head: -48,
          armNear: [12, -4],
          armFar: [6, -8],
          legNear: [0, -90],
          legFar: [-6, -90]
        },
        ms: 950,
        hold: 300
      }
    ]
  },

  'wu-thread-needle': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        // Рука ныряет под корпус
        pose: {
          root: [68, 138],
          torso: 102,
          head: -25,
          armNear: [-65, -75],
          armFar: [22, 0],
          legNear: [0, -90],
          legFar: [-8, -90]
        },
        ms: 950,
        hold: 350
      },
      {
        // Раскрытие вверх
        pose: {
          root: [68, 138],
          torso: 105,
          head: 25,
          armNear: [172, 175],
          armFar: [20, 0],
          legNear: [0, -90],
          legFar: [-8, -90]
        },
        ms: 950,
        hold: 350
      }
    ]
  },

  'wu-hip-circles': {
    frames: [
      {
        pose: {
          root: [86, 108],
          torso: 172,
          head: 0,
          armNear: [40, -55],
          armFar: [-40, 55],
          legNear: [18, -8],
          legFar: [-10, 6]
        },
        ms: 700,
        hold: 100
      },
      {
        pose: {
          root: [114, 108],
          torso: 188,
          head: 0,
          armNear: [40, -55],
          armFar: [-40, 55],
          legNear: [10, -6],
          legFar: [-18, 8]
        },
        ms: 700,
        hold: 100
      }
    ]
  },

  'wu-leg-swing-fb': {
    props: [{ kind: 'wall', x: 52 }],
    frames: [
      {
        pose: {
          ...STAND,
          root: [90, 106],
          armNear: [15, 25],
          armFar: [-75, -80],
          legNear: [75, 75],
          legFar: [0, 0]
        },
        ms: 700,
        hold: 150
      },
      {
        pose: {
          ...STAND,
          root: [90, 106],
          armNear: [-15, 10],
          armFar: [-75, -80],
          legNear: [-55, -55],
          legFar: [0, 0]
        },
        ms: 700,
        hold: 150
      }
    ]
  },

  'wu-leg-swing-side': {
    frames: [
      {
        pose: {
          ...STAND,
          root: [96, 106],
          armNear: [70, 75],
          armFar: [-70, -75],
          legNear: [-32, -28],
          legFar: [0, 0]
        },
        ms: 700,
        hold: 150
      },
      {
        pose: {
          ...STAND,
          root: [96, 106],
          armNear: [70, 75],
          armFar: [-70, -75],
          legNear: [68, 68],
          legFar: [0, 0]
        },
        ms: 700,
        hold: 150
      }
    ]
  },

  'wu-hydrant': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [68, 140],
          torso: 100,
          head: -10,
          armNear: [20, 0],
          armFar: [14, -4],
          legNear: [4, -90],
          legFar: [0, -90]
        },
        ms: 750,
        hold: 150
      },
      {
        pose: {
          root: [68, 140],
          torso: 100,
          head: -10,
          armNear: [20, 0],
          armFar: [14, -4],
          legNear: [75, -20],
          legFar: [0, -90]
        },
        ms: 750,
        hold: 200
      },
      {
        pose: {
          root: [68, 140],
          torso: 100,
          head: -10,
          armNear: [20, 0],
          armFar: [14, -4],
          legNear: [-42, -108],
          legFar: [0, -90]
        },
        ms: 750,
        hold: 150
      }
    ]
  },

  'wu-inchworm': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        // Стоя
        pose: { ...STAND, root: [60, 106] },
        ms: 800,
        hold: 200
      },
      {
        // Наклон руками к полу
        pose: {
          root: [64, 108],
          torso: 75,
          head: -10,
          armNear: [16, 8],
          armFar: [10, 4],
          legNear: [4, -4],
          legFar: [-4, 0]
        },
        ms: 850,
        hold: 180
      },
      {
        // Упор лёжа (планка на прямых руках)
        pose: {
          root: [82, 146],
          torso: 106,
          head: -10,
          armNear: [18, 0],
          armFar: [12, -4],
          legNear: [-64, -64],
          legFar: [-68, -68]
        },
        ms: 950,
        hold: 350
      }
    ]
  },

  'wu-knee-to-wall': {
    props: [{ kind: 'wall', x: 148 }],
    frames: [
      {
        pose: {
          root: [92, 110],
          torso: 168,
          head: 0,
          armNear: [85, 90],
          armFar: [95, 100],
          legNear: [40, -5],
          legFar: [-24, -22]
        },
        ms: 800,
        hold: 200
      },
      {
        pose: {
          root: [100, 114],
          torso: 162,
          head: 0,
          armNear: [85, 65],
          armFar: [95, 70],
          legNear: [68, -14],
          legFar: [-28, -24]
        },
        ms: 800,
        hold: 300
      }
    ]
  },

  'wu-trunk-rotation': {
    frames: [
      {
        pose: {
          ...STAND,
          torso: 175,
          head: -15,
          armNear: [85, 125],
          armFar: [-65, -25],
          legNear: [12, -5],
          legFar: [-12, 5]
        },
        ms: 750,
        hold: 150
      },
      {
        pose: {
          ...STAND,
          torso: 185,
          head: 15,
          armNear: [-65, -25],
          armFar: [85, 125],
          legNear: [12, -5],
          legFar: [-12, 5]
        },
        ms: 750,
        hold: 150
      }
    ]
  },

  // ── Разминка: Активация ──
  'wu-bird-dog': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [80, 138],
          torso: 102,
          head: -10,
          armNear: [20, 0],
          armFar: [14, -4],
          legNear: [0, -90],
          legFar: [-4, -90]
        },
        ms: 850,
        hold: 250
      },
      {
        pose: {
          root: [80, 138],
          torso: 102,
          head: -10,
          armNear: [95, 95],
          armFar: [18, 0],
          legNear: [0, -90],
          legFar: [-90, -90]
        },
        ms: 850,
        hold: 500
      }
    ]
  },

  'wu-plank': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [78, 152],
          torso: 100,
          head: -15,
          armNear: [8, 86],
          armFar: [14, 86],
          legNear: [-80, -80],
          legFar: [-82, -82]
        },
        ms: 1000,
        hold: 800
      },
      {
        pose: {
          root: [78, 149],
          torso: 102,
          head: -15,
          armNear: [10, 86],
          armFar: [16, 86],
          legNear: [-78, -78],
          legFar: [-80, -80]
        },
        ms: 1000,
        hold: 800
      }
    ]
  },

  'wu-band-walk': {
    props: [{ kind: 'band', from: 'kneeNear', to: 'kneeFar' }],
    frames: [
      {
        pose: {
          root: [88, 122],
          torso: 158,
          head: 0,
          armNear: [40, 120],
          armFar: [35, 115],
          legNear: [55, -14],
          legFar: [45, -10]
        },
        ms: 650,
        hold: 150
      },
      {
        pose: {
          root: [104, 122],
          torso: 158,
          head: 0,
          armNear: [40, 120],
          armFar: [35, 115],
          legNear: [62, -16],
          legFar: [-42, 8]
        },
        ms: 650,
        hold: 150
      }
    ]
  },

  'wu-band-pull-apart': {
    props: [{ kind: 'band', from: 'handNear', to: 'handFar' }],
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [82, 82],
          armFar: [98, 98]
        },
        ms: 850,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          armNear: [120, 120],
          armFar: [-120, -120]
        },
        ms: 850,
        hold: 400
      }
    ]
  },

  'wu-face-pull-band': {
    props: [{ kind: 'band', from: 'handNear', to: 'handFar' }],
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [95, 95],
          armFar: [85, 85]
        },
        ms: 800,
        hold: 200
      },
      {
        pose: {
          ...STAND,
          armNear: [-75, 145],
          armFar: [-65, 135]
        },
        ms: 800,
        hold: 400
      }
    ]
  },

  'wu-band-ext-rot': {
    props: [{ kind: 'band', from: 'handNear', to: 'handFar' }],
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [6, 75],
          armFar: [-6, -75]
        },
        ms: 800,
        hold: 200
      },
      {
        pose: {
          ...STAND,
          armNear: [8, 125],
          armFar: [-6, -75]
        },
        ms: 800,
        hold: 400
      }
    ]
  },

  'wu-air-squat': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [15, 25],
          armFar: [10, 20]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [84, 140],
          torso: 145,
          head: 0,
          armNear: [88, 90],
          armFar: [82, 84],
          legNear: [85, -15],
          legFar: [80, -12]
        },
        ms: 950,
        hold: 450
      }
    ]
  },

  'wu-hip-hinge': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [8, 8],
          armFar: [4, 4],
          legNear: [6, -4],
          legFar: [2, -2]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [74, 112],
          torso: 105,
          head: 10,
          armNear: [10, 10],
          armFar: [4, 4],
          legNear: [18, -10],
          legFar: [12, -8]
        },
        ms: 950,
        hold: 450
      }
    ]
  },

  'wu-superman': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [84, 172],
          torso: 90,
          head: 0,
          armNear: [90, 90],
          armFar: [88, 88],
          legNear: [-90, -90],
          legFar: [-88, -88]
        },
        ms: 850,
        hold: 250
      },
      {
        pose: {
          root: [84, 172],
          torso: 114,
          head: 10,
          armNear: [118, 118],
          armFar: [112, 112],
          legNear: [-110, -110],
          legFar: [-106, -106]
        },
        ms: 850,
        hold: 550
      }
    ]
  },

  // ── Растяжка ──
  'st-breathing': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [96, 170],
          torso: -90,
          head: 0,
          armNear: [120, 40],
          armFar: [112, 48],
          legNear: [138, 22],
          legFar: [132, 26]
        },
        ms: 1400,
        hold: 400
      },
      {
        pose: {
          root: [96, 170],
          torso: -95,
          head: 0,
          armNear: [130, 52],
          armFar: [118, 55],
          legNear: [138, 22],
          legFar: [132, 26]
        },
        ms: 1400,
        hold: 600
      }
    ]
  },

  'st-chest-wall': {
    props: [{ kind: 'wall', x: 52 }],
    frames: [
      {
        pose: {
          ...STAND,
          root: [96, 106],
          torso: 176,
          armNear: [10, 15],
          armFar: [-95, -135]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          root: [102, 106],
          torso: 192,
          head: -10,
          armNear: [18, 22],
          armFar: [-92, -138]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-chest-clasp': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [-20, -20],
          armFar: [-16, -16]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          torso: 186,
          head: -6,
          armNear: [-52, -52],
          armFar: [-46, -46]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-biceps-wall': {
    props: [{ kind: 'wall', x: 46 }],
    frames: [
      {
        pose: {
          ...STAND,
          root: [96, 106],
          torso: 178,
          armNear: [10, 15],
          armFar: [-90, -90]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          root: [102, 106],
          torso: 192,
          armNear: [16, 20],
          armFar: [-92, -92]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-forearm-flexors': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [86, 86],
          armFar: [70, 75]
        },
        ms: 900,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          armNear: [88, 92],
          armFar: [74, 52]
        },
        ms: 900,
        hold: 1500
      }
    ]
  },

  'st-forearm-extensors': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [86, 75],
          armFar: [72, 65]
        },
        ms: 900,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          armNear: [86, 52],
          armFar: [72, 42]
        },
        ms: 900,
        hold: 1500
      }
    ]
  },

  'st-neck-forward': {
    frames: [
      {
        pose: {
          ...STAND,
          head: 5,
          armNear: [142, -125],
          armFar: [138, -120]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          head: 42,
          armNear: [145, -135],
          armFar: [140, -130]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-hang': {
    props: [{ kind: 'bar', y: 12 }],
    frames: [
      {
        pose: {
          root: [100, 116],
          torso: 180,
          head: 0,
          armNear: [180, 180],
          armFar: [176, 176],
          legNear: [32, -26],
          legFar: [26, -32]
        },
        ms: 1000,
        hold: 250
      },
      {
        pose: {
          root: [100, 120],
          torso: 180,
          head: 8,
          armNear: [180, 180],
          armFar: [176, 176],
          legNear: [38, -32],
          legFar: [32, -38]
        },
        ms: 1000,
        hold: 1500
      }
    ]
  },

  'st-child': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [58, 150],
          torso: 112,
          head: -10,
          armNear: [90, 90],
          armFar: [86, 86],
          legNear: [40, -90],
          legFar: [44, -90]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [56, 152],
          torso: 98,
          head: -20,
          armNear: [86, 88],
          armFar: [82, 84],
          legNear: [40, -90],
          legFar: [44, -90]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-upper-back': {
    frames: [
      {
        pose: {
          ...STAND,
          torso: 180,
          head: 0,
          armNear: [75, 85],
          armFar: [70, 80]
        },
        ms: 900,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          torso: 162,
          head: 28,
          armNear: [92, 92],
          armFar: [88, 88]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-knees-chest': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [112, 170],
          torso: -90,
          head: 0,
          armNear: [135, 80],
          armFar: [130, 85],
          legNear: [-125, -10],
          legFar: [-120, -15]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [112, 170],
          torso: -90,
          head: 0,
          armNear: [142, 62],
          armFar: [136, 68],
          legNear: [-142, -18],
          legFar: [-136, -22]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-downdog': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [100, 102],
          torso: 50,
          head: 10,
          armNear: [36, 36],
          armFar: [32, 32],
          legNear: [-30, -24],
          legFar: [-26, -20]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [98, 98],
          torso: 46,
          head: 12,
          armNear: [34, 34],
          armFar: [30, 30],
          legNear: [-26, -26],
          legFar: [-22, -22]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-quad-standing': {
    frames: [
      {
        pose: {
          ...STAND,
          armNear: [-28, -95],
          armFar: [12, 18],
          legNear: [-6, -120],
          legFar: [0, 0]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          armNear: [-34, -112],
          armFar: [16, 22],
          legNear: [-10, -148],
          legFar: [0, 0]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-hip-flexor-lunge': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [94, 142],
          torso: 180,
          head: 0,
          armNear: [25, -40],
          armFar: [20, -35],
          legNear: [82, 0],
          legFar: [-6, -90]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [106, 144],
          torso: 184,
          head: 0,
          armNear: [25, -40],
          armFar: [20, -35],
          legNear: [86, -8],
          legFar: [-24, -85]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-hamstring-seat': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [72, 174],
          torso: 165,
          head: 0,
          armNear: [85, 85],
          armFar: [80, 80],
          legNear: [90, 90],
          legFar: [86, 86]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [72, 174],
          torso: 120,
          head: 10,
          armNear: [105, 105],
          armFar: [100, 100],
          legNear: [90, 90],
          legFar: [86, 86]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-glute-fig4': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [110, 170],
          torso: -90,
          head: 0,
          armNear: [132, 80],
          armFar: [128, 84],
          legNear: [-122, 42],
          legFar: [-124, -35]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [110, 170],
          torso: -90,
          head: 0,
          armNear: [140, 65],
          armFar: [135, 70],
          legNear: [-136, 48],
          legFar: [-136, -28]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-pigeon': {
    props: [{ kind: 'mat' }],
    frames: [
      {
        pose: {
          root: [84, 154],
          torso: 168,
          head: 0,
          armNear: [35, 15],
          armFar: [30, 10],
          legNear: [62, -72],
          legFar: [-84, -88]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [84, 156],
          torso: 116,
          head: -10,
          armNear: [74, 86],
          armFar: [70, 82],
          legNear: [64, -75],
          legFar: [-85, -88]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-side-lunge': {
    frames: [
      {
        pose: {
          root: [96, 114],
          torso: 168,
          head: 0,
          armNear: [40, 110],
          armFar: [35, 105],
          legNear: [35, -8],
          legFar: [-35, 8]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [118, 134],
          torso: 156,
          head: 0,
          armNear: [55, 95],
          armFar: [50, 90],
          legNear: [65, -12],
          legFar: [-52, -48]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-soleus': {
    props: [{ kind: 'wall', x: 152 }],
    frames: [
      {
        pose: {
          root: [92, 114],
          torso: 164,
          head: 0,
          armNear: [85, 90],
          armFar: [95, 100],
          legNear: [38, -8],
          legFar: [-10, -28]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          root: [98, 120],
          torso: 158,
          head: 0,
          armNear: [85, 72],
          armFar: [95, 78],
          legNear: [52, -12],
          legFar: [-8, -44]
        },
        ms: 950,
        hold: 1500
      }
    ]
  },

  'st-it-cross': {
    frames: [
      {
        pose: {
          ...STAND,
          torso: 180,
          armNear: [172, 168],
          armFar: [-15, -10],
          legNear: [14, -14],
          legFar: [-14, 14]
        },
        ms: 950,
        hold: 250
      },
      {
        pose: {
          ...STAND,
          torso: 154,
          head: -10,
          armNear: [145, 135],
          armFar: [-22, -15],
          legNear: [14, -14],
          legFar: [-14, 14]
        },
        ms: 950,
        hold: 1500
      }
    ]
  }
};
