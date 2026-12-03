/**
 * The owner's own brushes (Oil, Chalk, Airbrush, Sumi), exported from their brush library and shipped as
 * the first built-in brushes. Generated from the .pdbrush files; edit those and regenerate rather than
 * editing this file by hand.
 */
/* eslint-disable */
export const OWNER_BRUSHES: unknown[] = [
 {
  "format": "particle-drawing-preset",
  "version": "2.0",
  "kind": "brush",
  "id": "bp46faea4fin",
  "name": "Oil",
  "data": {
   "width": 2,
   "opacity": 1,
   "speedMax": 3000,
   "sampleSpacing": 3,
   "fitTolerance": 2,
   "cornerAngle": 60,
   "keepRaw": true,
   "distanceRepeat": 0,
   "timeRepeat": 0,
   "randomFrequency": 0.02,
   "mousePressure": 1,
   "dynamics": [
    {
     "input": "pressure",
     "output": "width",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        0.4105691056910569,
        0.37311570187832444
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 30,
     "mode": "min"
    },
    {
     "input": "speed",
     "output": "scatter",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 6,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "opacity",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.3,
     "max": 1,
     "mode": "multiply"
    },
    {
     "input": "speed",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "tilt",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "pressure",
     "output": "scatter",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        0.07723577235772358,
        0
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 30,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "dotSize",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.1,
     "max": 3,
     "mode": "multiply"
    },
    {
     "input": "pressure",
     "output": "density",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "multiply"
    }
   ]
  },
  "look": {
   "id": "lkp90r8v9gw3",
   "name": "Pencil Dust 4",
   "styles": [
    {
     "type": "particles",
     "profileA": "crvulv6mdoycj",
     "profileB": "crvtnwmnmcn7l",
     "enabled": true,
     "density": 1,
     "dotSize": 7.06666259765625,
     "sizeJitter": 0.3533331298828125,
     "opacity": 0.4266668701171874,
     "opacityJitter": 0.3,
     "hueJitter": 0,
     "valueJitter": 0.08,
     "sprite": "soft",
     "minPixelSize": 0.75,
     "maxDots": 400000,
     "blend": "normal",
     "flipProfile": false,
     "scatter": 0,
     "thickness": 0,
     "depthScatter": 0,
     "alongJitter": 0,
     "grain": {
      "mode": "hold",
      "amount": 0.98,
      "frequency": 0.04000000000000001,
      "speed": 1,
      "hold": 2,
      "loopFrames": 48,
      "reroll": true,
      "space": "line"
     },
     "atlas": {
      "cols": 1,
      "rows": 1,
      "mode": "random",
      "fps": 12
     },
     "sizeAcross": "",
     "facing": "camera",
     "rotation": {
      "mode": "aligned",
      "angle": 0,
      "random": 360
     },
     "stretch": {
      "along": 2.596,
      "across": 1
     },
     "satJitter": 0,
     "gradient": {
      "amount": 0,
      "left": [
       1,
       0.3,
       0.1,
       1
      ],
      "right": [
       0.1,
       0.3,
       1,
       1
      ]
     },
     "conserveInk": false
    }
   ]
  },
  "curves": [
   {
    "id": "crvulv6mdoycj",
    "name": "Even",
    "keys": [
     [
      0,
      1,
      0,
      0
     ],
     [
      1,
      1,
      0,
      0
     ]
    ]
   },
   {
    "id": "crvtnwmnmcn7l",
    "name": "Centre",
    "keys": [
     [
      0,
      0,
      0,
      0
     ],
     [
      0.5,
      1,
      0,
      0
     ],
     [
      1,
      0,
      0,
      0
     ]
    ]
   }
  ],
  "assets": [],
  "include": {
   "color": false,
   "symmetry": false,
   "forces": false
  },
  "tags": [],
  "folder": "Built-in",
  "favourite": false,
  "created": "2026-12-02T18:22:25.063Z",
  "modified": "2026-12-03T00:26:08.020Z",
  "pen": {
   "stabiliser": "light",
   "stringLength": 30,
   "pressureSmoothing": 0
  },
  "wet": {
   "wet": 1,
   "push": 1,
   "wetRadius": 50
  }
 },
 {
  "format": "particle-drawing-preset",
  "version": "2.0",
  "kind": "brush",
  "id": "bpgva5pdo7o5",
  "name": "Chalk",
  "data": {
   "width": 2,
   "opacity": 1,
   "speedMax": 2980,
   "sampleSpacing": 1.2000000000000002,
   "fitTolerance": 1,
   "cornerAngle": 90,
   "keepRaw": true,
   "distanceRepeat": 0,
   "timeRepeat": 0,
   "randomFrequency": 0.02,
   "mousePressure": 0.4,
   "dynamics": [
    {
     "input": "pressure",
     "output": "width",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        0.4105691056910569,
        0.37311570187832444
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 15,
     "mode": "min"
    },
    {
     "input": "speed",
     "output": "scatter",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 6,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "opacity",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.3,
     "max": 1,
     "mode": "multiply"
    },
    {
     "input": "speed",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "tilt",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "pressure",
     "output": "scatter",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        0.07723577235772358,
        0
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 30,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "dotSize",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.1,
     "max": 3,
     "mode": "multiply"
    },
    {
     "input": "pressure",
     "output": "density",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "multiply"
    }
   ]
  },
  "look": {
   "id": "lkccbb578zsf",
   "name": "Pencil Dust 2",
   "styles": [
    {
     "type": "particles",
     "profileA": "crvc04wwlsqfq",
     "profileB": "crvv3v6nzo3kh",
     "enabled": true,
     "density": 1,
     "dotSize": 4.966662597656249,
     "sizeJitter": 0.3533331298828125,
     "opacity": 0.6,
     "opacityJitter": 0.2,
     "hueJitter": 0,
     "valueJitter": 0.09666625976562504,
     "sprite": "soft",
     "minPixelSize": 0.13666503906249994,
     "maxDots": 400000,
     "blend": "normal",
     "flipProfile": false,
     "scatter": 0,
     "thickness": 0,
     "depthScatter": 1.17333251953125,
     "alongJitter": 2.2000000000000006,
     "grain": {
      "mode": "hold",
      "amount": 0.98,
      "frequency": 0.04000000000000001,
      "speed": 1.1,
      "hold": 2,
      "loopFrames": 48,
      "reroll": true,
      "space": "line"
     },
     "atlas": {
      "cols": 1,
      "rows": 2,
      "mode": "random",
      "fps": 12
     },
     "sizeAcross": "",
     "facing": "camera",
     "rotation": {
      "mode": "aligned",
      "angle": 0,
      "random": 360
     },
     "stretch": {
      "along": 2.596,
      "across": 1
     },
     "satJitter": 0,
     "gradient": {
      "amount": 0,
      "left": [
       1,
       0.3,
       0.1,
       1
      ],
      "right": [
       0.1,
       0.3,
       1,
       1
      ]
     },
     "conserveInk": false
    }
   ]
  },
  "curves": [
   {
    "id": "crvc04wwlsqfq",
    "name": "Even",
    "keys": [
     [
      0,
      1,
      0,
      0
     ],
     [
      1,
      1,
      0,
      0
     ]
    ]
   },
   {
    "id": "crvv3v6nzo3kh",
    "name": "Centre",
    "keys": [
     [
      0,
      0,
      0,
      0
     ],
     [
      0.5,
      1,
      0,
      0
     ],
     [
      1,
      0,
      0,
      0
     ]
    ]
   }
  ],
  "assets": [],
  "include": {
   "color": false,
   "symmetry": false,
   "forces": false
  },
  "tags": [],
  "folder": "Built-in",
  "favourite": false,
  "created": "2026-12-02T21:04:47.988Z",
  "modified": "2026-12-03T00:26:16.555Z",
  "pen": {
   "stabiliser": "off",
   "stringLength": 30,
   "pressureSmoothing": 0
  },
  "wet": {
   "wet": 0,
   "push": 0,
   "wetRadius": 0
  }
 },
 {
  "format": "particle-drawing-preset",
  "version": "2.0",
  "kind": "brush",
  "id": "bpyvv53dflby",
  "name": "Airbrush",
  "data": {
   "width": 2,
   "opacity": 1,
   "speedMax": 3000,
   "sampleSpacing": 3,
   "fitTolerance": 14,
   "cornerAngle": 60,
   "keepRaw": true,
   "distanceRepeat": 0,
   "timeRepeat": 0,
   "randomFrequency": 0.02,
   "mousePressure": 0.98,
   "dynamics": [
    {
     "input": "pressure",
     "output": "width",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0.42796942528257975,
        1,
        1
       ],
       [
        0.41274485868566174,
        0.5343530533161569
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 30,
     "mode": "min"
    },
    {
     "input": "speed",
     "output": "scatter",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 6,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "opacity",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.3,
     "max": 1,
     "mode": "multiply"
    },
    {
     "input": "speed",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "tilt",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "pressure",
     "output": "scatter",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0.0166223404255319,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 100,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "dotSize",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.1,
     "max": 3,
     "mode": "multiply"
    },
    {
     "input": "pressure",
     "output": "density",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "multiply"
    }
   ]
  },
  "look": {
   "id": "lkppfppzy07f",
   "name": "Pencil Dust 3",
   "styles": [
    {
     "type": "particles",
     "profileA": "crvxkmnnqpmme",
     "profileB": "crveflwdauggu",
     "enabled": true,
     "density": 5,
     "dotSize": 7.06666259765625,
     "sizeJitter": 0.3533331298828125,
     "opacity": 0.2,
     "opacityJitter": 0.3,
     "hueJitter": 0,
     "valueJitter": 0.05999999999999999,
     "sprite": "soft",
     "minPixelSize": 0.75,
     "maxDots": 400000,
     "blend": "normal",
     "flipProfile": false,
     "scatter": 46.6666748046875,
     "thickness": 0,
     "depthScatter": 0,
     "alongJitter": 23.133337402343752,
     "grain": {
      "mode": "hold",
      "amount": 0.98,
      "frequency": 0.04000000000000001,
      "speed": 1,
      "hold": 2,
      "loopFrames": 48,
      "reroll": true,
      "space": "line"
     },
     "atlas": {
      "cols": 1,
      "rows": 1,
      "mode": "random",
      "fps": 12
     },
     "sizeAcross": "",
     "facing": "camera",
     "rotation": {
      "mode": "fixed",
      "angle": 0,
      "random": 360
     },
     "stretch": {
      "along": 1,
      "across": 1
     },
     "satJitter": 0,
     "gradient": {
      "amount": 0,
      "left": [
       1,
       0.3,
       0.1,
       1
      ],
      "right": [
       0.1,
       0.3,
       1,
       1
      ]
     },
     "conserveInk": false
    }
   ]
  },
  "curves": [
   {
    "id": "crvxkmnnqpmme",
    "name": "Even",
    "keys": [
     [
      0,
      0,
      0,
      0
     ],
     [
      0.16966948638091217,
      0.24412634017619683
     ],
     [
      0.5,
      1,
      0,
      0
     ],
     [
      0.8633631800746059,
      0.22994215944980056
     ],
     [
      1,
      0,
      0,
      0
     ]
    ]
   },
   {
    "id": "crveflwdauggu",
    "name": "Centre",
    "keys": [
     [
      0,
      0,
      0,
      0
     ],
     [
      0.5,
      1,
      0,
      0
     ],
     [
      1,
      0,
      0,
      0
     ]
    ]
   }
  ],
  "assets": [],
  "include": {
   "color": false,
   "symmetry": false,
   "forces": false
  },
  "tags": [],
  "folder": "Built-in",
  "favourite": false,
  "created": "2026-12-03T00:22:07.324Z",
  "modified": "2026-12-03T00:22:07.324Z",
  "pen": {
   "stabiliser": "light",
   "stringLength": 30,
   "pressureSmoothing": 0
  },
  "wet": {
   "wet": 1,
   "push": 1,
   "wetRadius": 0
  }
 },
 {
  "format": "particle-drawing-preset",
  "version": "2.0",
  "kind": "brush",
  "id": "bpycyr1qsh6l",
  "name": "Sumi",
  "data": {
   "width": 2,
   "opacity": 1,
   "speedMax": 3000,
   "sampleSpacing": 3,
   "fitTolerance": 2,
   "cornerAngle": 60,
   "keepRaw": true,
   "distanceRepeat": 0,
   "timeRepeat": 0,
   "randomFrequency": 0.02,
   "mousePressure": 1,
   "dynamics": [
    {
     "input": "pressure",
     "output": "width",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        0.4105691056910569,
        0.37311570187832444
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 30,
     "mode": "min"
    },
    {
     "input": "speed",
     "output": "scatter",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 6,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "opacity",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.3,
     "max": 1,
     "mode": "multiply"
    },
    {
     "input": "speed",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "tilt",
     "output": "profileMix",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "replace"
    },
    {
     "input": "pressure",
     "output": "scatter",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        0.07723577235772358,
        0
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 30,
     "mode": "add"
    },
    {
     "input": "pressure",
     "output": "dotSize",
     "enabled": true,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0.1,
     "max": 3,
     "mode": "multiply"
    },
    {
     "input": "pressure",
     "output": "density",
     "enabled": false,
     "curve": {
      "keys": [
       [
        0,
        0,
        1,
        1
       ],
       [
        1,
        1,
        1,
        1
       ]
      ]
     },
     "min": 0,
     "max": 1,
     "mode": "multiply"
    }
   ]
  },
  "look": {
   "id": "lkp90r8v9gw3",
   "name": "Pencil Dust 4",
   "styles": [
    {
     "type": "particles",
     "profileA": "crvulv6mdoycj",
     "profileB": "crvtnwmnmcn7l",
     "enabled": true,
     "density": 1,
     "dotSize": 7.06666259765625,
     "sizeJitter": 0.3533331298828125,
     "opacity": 0.4266668701171874,
     "opacityJitter": 0.295,
     "hueJitter": 0,
     "valueJitter": 0.08,
     "sprite": "soft",
     "minPixelSize": 0.75,
     "maxDots": 400000,
     "blend": "normal",
     "flipProfile": false,
     "scatter": 26.2666748046875,
     "thickness": 0,
     "depthScatter": 0,
     "alongJitter": 0,
     "grain": {
      "mode": "hold",
      "amount": 0.98,
      "frequency": 0.04000000000000001,
      "speed": 1,
      "hold": 2,
      "loopFrames": 48,
      "reroll": true,
      "space": "line"
     },
     "atlas": {
      "cols": 1,
      "rows": 1,
      "mode": "random",
      "fps": 12
     },
     "sizeAcross": "",
     "facing": "camera",
     "rotation": {
      "mode": "aligned",
      "angle": 0,
      "random": 360
     },
     "stretch": {
      "along": 5,
      "across": 1
     },
     "satJitter": 0,
     "gradient": {
      "amount": 0,
      "left": [
       1,
       0.3,
       0.1,
       1
      ],
      "right": [
       0.1,
       0.3,
       1,
       1
      ]
     },
     "conserveInk": false,
     "cap": "round",
     "join": "round",
     "dashCap": "round"
    }
   ]
  },
  "curves": [
   {
    "id": "crvulv6mdoycj",
    "name": "Even",
    "keys": [
     [
      0,
      0,
      0,
      0
     ],
     [
      0.10060078388935811,
      0.6781914893617021
     ],
     [
      0.20270270270270271,
      0
     ],
     [
      0.28378378378378377,
      1
     ],
     [
      0.39039020710163286,
      0.039893617021276584
     ],
     [
      0.481981981981982,
      1
     ],
     [
      0.58,
      0,
      0,
      0
     ],
     [
      0.6711711711711712,
      1
     ],
     [
      0.7942944775830518,
      0,
      0,
      0
     ],
     [
      0.8993992161106419,
      0.607269287109375
     ],
     [
      1,
      0,
      0,
      0
     ]
    ]
   },
   {
    "id": "crvtnwmnmcn7l",
    "name": "Centre",
    "keys": [
     [
      0,
      0,
      0,
      0
     ],
     [
      0.5,
      1,
      0,
      0
     ],
     [
      1,
      0,
      0,
      0
     ]
    ]
   }
  ],
  "assets": [],
  "include": {
   "color": false,
   "symmetry": false,
   "forces": false
  },
  "tags": [],
  "folder": "Built-in",
  "favourite": false,
  "created": "2026-12-03T00:40:44.400Z",
  "modified": "2026-12-03T00:40:44.400Z",
  "pen": {
   "stabiliser": "light",
   "stringLength": 30,
   "pressureSmoothing": 0
  },
  "wet": {
   "wet": 1,
   "push": 1,
   "wetRadius": 50
  }
 }
];
