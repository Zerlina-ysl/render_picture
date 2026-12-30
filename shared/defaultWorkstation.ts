import type { FurnitureInstance, RoomData } from './types.js';

const DEFAULT_FURNITURE_TEMPLATE: FurnitureInstance[] = [
  {
    "id": "f_a68eda",
    "catalogKey": "computer_desk",
    "nameZh": "奶油白工作书桌",
    "x": 0,
    "z": -2.33,
    "rotation": 0,
    "scale": 1.08,
    "color": "#EEECE7",
    "accentColor": "#363948",
    "story": "每天写代码、记网格笔记和整理桌面物品的专注工作台。",
    "rarity": "rare"
  },
  {
    "id": "f_d0655a",
    "catalogKey": "rug",
    "nameZh": "米白短绒工位地毯",
    "x": 0,
    "z": -1.48,
    "rotation": 0,
    "scale": 1.15,
    "color": "#E5E2DA",
    "accentColor": "#FFF7E8",
    "story": "铺在书桌前方，让脚下区域温暖柔和。",
    "rarity": "common"
  },
  {
    "id": "f_e1ef73",
    "catalogKey": "chair",
    "nameZh": "深灰人体工学椅",
    "x": 0,
    "z": -1.62,
    "rotation": 3.141592653589793,
    "scale": 1,
    "color": "#3D3D3D",
    "accentColor": "#FFF5E8",
    "story": "紧贴书桌正前方的舒适工作椅。",
    "rarity": "common"
  },
  {
    "id": "f_994e2b",
    "catalogKey": "custom_prop",
    "nameZh": "白色大型桌面净水器",
    "x": -0.42,
    "z": -2.55,
    "rotation": 0.03490658503988659,
    "scale": 1,
    "color": "#EDEDE8",
    "accentColor": "#C8B8D8",
    "customParts": [
      {
        "shape": "box",
        "pos": [
          0,
          0.0125,
          0
        ],
        "size": [
          0.24,
          0.025,
          0.21
        ],
        "color": "#DADADA"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.255,
          0
        ],
        "size": [
          0.21,
          0.46,
          0.19
        ],
        "color": "#EDEDE8"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.495,
          0
        ],
        "size": [
          0.19,
          0.025,
          0.17
        ],
        "color": "#EFEFE6"
      },
      {
        "shape": "cylinder",
        "pos": [
          0,
          0.36,
          0.098
        ],
        "size": [
          0.135,
          0.018,
          0.135
        ],
        "color": "#383838",
        "rot": [
          1.57,
          0,
          0
        ]
      },
      {
        "shape": "cylinder",
        "pos": [
          0,
          0.36,
          0.109
        ],
        "size": [
          0.026,
          0.008,
          0.026
        ],
        "color": "#F2F2F2",
        "rot": [
          1.57,
          0,
          0
        ]
      },
      {
        "shape": "box",
        "pos": [
          -0.085,
          0.42,
          0.098
        ],
        "size": [
          0.035,
          0.025,
          0.008
        ],
        "color": "#DFC660"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.12,
          0.107
        ],
        "size": [
          0.075,
          0.018,
          0.035
        ],
        "color": "#D2D2D2"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.05,
          0.12
        ],
        "size": [
          0.12,
          0.018,
          0.06
        ],
        "color": "#C7C7C7"
      },
      {
        "shape": "box",
        "pos": [
          0.106,
          0.24,
          0.04
        ],
        "size": [
          0.012,
          0.03,
          0.02
        ],
        "color": "#C2C2C2"
      }
    ],
    "mount": "floor",
    "story": "桌面左侧靠后的大容量白色饮水机，正面有大黑色圆窗与接水托盘。",
    "rarity": "common",
    "onSurfaceId": "f_a68eda"
  },
  {
    "id": "f_3918c6",
    "catalogKey": "custom_prop",
    "nameZh": "透明CHEERS玻璃把手杯",
    "x": -0.42,
    "z": -2.34,
    "rotation": 0.20943951023931953,
    "scale": 1,
    "color": "#CDDEE6",
    "accentColor": "#C8B8D8",
    "customParts": [
      {
        "shape": "cylinder",
        "pos": [
          0,
          0.008,
          0
        ],
        "size": [
          0.09,
          0.015,
          0.09
        ],
        "color": "#BACFD9"
      },
      {
        "shape": "cylinder",
        "pos": [
          0,
          0.08,
          0
        ],
        "size": [
          0.085,
          0.14,
          0.085
        ],
        "color": "#CDDEE6"
      },
      {
        "shape": "box",
        "pos": [
          0.052,
          0.135,
          0
        ],
        "size": [
          0.035,
          0.018,
          0.024
        ],
        "color": "#CDDEE6"
      },
      {
        "shape": "box",
        "pos": [
          0.065,
          0.09,
          0
        ],
        "size": [
          0.022,
          0.09,
          0.024
        ],
        "color": "#CDDEE6"
      },
      {
        "shape": "box",
        "pos": [
          0.052,
          0.045,
          0
        ],
        "size": [
          0.035,
          0.018,
          0.024
        ],
        "color": "#CDDEE6"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.085,
          0.043
        ],
        "size": [
          0.064,
          0.03,
          0.008
        ],
        "color": "#3B7CBD"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.088,
          0.047
        ],
        "size": [
          0.045,
          0.009,
          0.008
        ],
        "color": "#E1ECF4"
      },
      {
        "shape": "box",
        "pos": [
          0.016,
          0.07,
          0.047
        ],
        "size": [
          0.02,
          0.012,
          0.008
        ],
        "color": "#DFC660"
      },
      {
        "shape": "cylinder",
        "pos": [
          0,
          0.152,
          0
        ],
        "size": [
          0.095,
          0.008,
          0.095
        ],
        "color": "#E2EEF4"
      }
    ],
    "mount": "floor",
    "story": "饮水机前方的透明玻璃把手杯，杯身印有蓝色CHEERS字条和黄色小图案。",
    "rarity": "common",
    "onSurfaceId": "f_a68eda"
  },
  {
    "id": "f_a55c86",
    "catalogKey": "custom_prop",
    "nameZh": "白色充电头与黑色绕圈数据线",
    "x": -0.42,
    "z": -2.12,
    "rotation": -0.13962634015954636,
    "scale": 1,
    "color": "#EDEDE9",
    "accentColor": "#C8B8D8",
    "customParts": [
      {
        "shape": "box",
        "pos": [
          0,
          0.0275,
          0
        ],
        "size": [
          0.075,
          0.055,
          0.07
        ],
        "color": "#EDEDE8"
      },
      {
        "shape": "box",
        "pos": [
          0.045,
          0.03,
          0
        ],
        "size": [
          0.018,
          0.014,
          0.018
        ],
        "color": "#B8B8B8"
      },
      {
        "shape": "box",
        "pos": [
          0.08,
          0.006,
          0.01
        ],
        "size": [
          0.06,
          0.008,
          0.01
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.1,
          0.008,
          0.08
        ],
        "size": [
          0.14,
          0.008,
          0.008
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.1,
          0.008,
          -0.04
        ],
        "size": [
          0.14,
          0.008,
          0.008
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.03,
          0.008,
          0.02
        ],
        "size": [
          0.008,
          0.008,
          0.12
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.17,
          0.008,
          0.02
        ],
        "size": [
          0.008,
          0.008,
          0.12
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.1,
          0.012,
          0.03
        ],
        "size": [
          0.1,
          0.008,
          0.008
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.07,
          0.012,
          0.01
        ],
        "size": [
          0.008,
          0.008,
          0.08
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.04,
          0.012,
          0.07
        ],
        "size": [
          0.025,
          0.008,
          0.012
        ],
        "color": "#F1F1F1"
      }
    ],
    "mount": "floor",
    "story": "左前方的白色方形快充头，旁边黑色数据线绕成清晰线圈。",
    "rarity": "common",
    "onSurfaceId": "f_a68eda"
  },
  {
    "id": "f_47c0da",
    "catalogKey": "custom_prop",
    "nameZh": "红白封面书叠（含厚黑底座书）",
    "x": -0.22,
    "z": -2.49,
    "rotation": 0.06981317007977318,
    "scale": 1,
    "color": "#BA4949",
    "accentColor": "#C8B8D8",
    "customParts": [
      {
        "shape": "box",
        "pos": [
          0,
          0.0225,
          0
        ],
        "size": [
          0.27,
          0.045,
          0.2
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.041,
          0
        ],
        "size": [
          0.265,
          0.012,
          0.195
        ],
        "color": "#D7D4CC"
      },
      {
        "shape": "box",
        "pos": [
          0.005,
          0.061,
          0
        ],
        "size": [
          0.24,
          0.035,
          0.17
        ],
        "color": "#E5E2D9"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.097,
          0
        ],
        "size": [
          0.25,
          0.03,
          0.18
        ],
        "color": "#EFECE4"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.114,
          0
        ],
        "size": [
          0.2,
          0.008,
          0.13
        ],
        "color": "#BA4949"
      },
      {
        "shape": "box",
        "pos": [
          -0.02,
          0.116,
          0.02
        ],
        "size": [
          0.08,
          0.008,
          0.02
        ],
        "color": "#F2F2F2"
      },
      {
        "shape": "box",
        "pos": [
          0.02,
          0.116,
          -0.025
        ],
        "size": [
          0.09,
          0.008,
          0.04
        ],
        "color": "#4A4A4A"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.097,
          -0.09
        ],
        "size": [
          0.25,
          0.03,
          0.008
        ],
        "color": "#AF3E3E"
      }
    ],
    "mount": "floor",
    "story": "靠后墙的三层书叠，底层是厚黑书，中层浅色书，上层是红白封面设计书。",
    "rarity": "rare",
    "onSurfaceId": "f_a68eda"
  },
  {
    "id": "f_1abba9",
    "catalogKey": "custom_prop",
    "nameZh": "摊开的网格笔记本与蓝色笔",
    "x": 0,
    "z": -2.18,
    "rotation": -0.12217304763960307,
    "scale": 1,
    "color": "#F1EEE4",
    "accentColor": "#C8B8D8",
    "customParts": [
      {
        "shape": "box",
        "pos": [
          -0.085,
          0.006,
          0
        ],
        "size": [
          0.17,
          0.012,
          0.24
        ],
        "color": "#F3EFE3"
      },
      {
        "shape": "box",
        "pos": [
          0.085,
          0.006,
          0
        ],
        "size": [
          0.17,
          0.012,
          0.24
        ],
        "color": "#F3EFE3"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.008,
          0
        ],
        "size": [
          0.012,
          0.015,
          0.24
        ],
        "color": "#ACA798"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.0135,
          -0.07
        ],
        "size": [
          0.31,
          0.008,
          0.008
        ],
        "color": "#C3BFB7"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.0135,
          0
        ],
        "size": [
          0.31,
          0.008,
          0.008
        ],
        "color": "#C3BFB7"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.0135,
          0.07
        ],
        "size": [
          0.31,
          0.008,
          0.008
        ],
        "color": "#C3BFB7"
      },
      {
        "shape": "box",
        "pos": [
          -0.11,
          0.0135,
          0
        ],
        "size": [
          0.008,
          0.008,
          0.21
        ],
        "color": "#C3BFB7"
      },
      {
        "shape": "box",
        "pos": [
          0.11,
          0.0135,
          0
        ],
        "size": [
          0.008,
          0.008,
          0.21
        ],
        "color": "#C3BFB7"
      },
      {
        "shape": "box",
        "pos": [
          0.01,
          0.022,
          0.035
        ],
        "size": [
          0.17,
          0.014,
          0.016
        ],
        "color": "#3883C5",
        "rot": [
          0,
          -0.35,
          0
        ]
      },
      {
        "shape": "box",
        "pos": [
          -0.075,
          0.023,
          0.06
        ],
        "size": [
          0.025,
          0.014,
          0.014
        ],
        "color": "#EDEDE9",
        "rot": [
          0,
          -0.35,
          0
        ]
      }
    ],
    "mount": "floor",
    "story": "桌面中部偏前摊开的大网格笔记本，页面上斜放一支蓝笔。",
    "rarity": "common",
    "onSurfaceId": "f_a68eda"
  },
  {
    "id": "f_d6261f",
    "catalogKey": "laptop",
    "nameZh": "黑色笔记本电脑",
    "x": 0.42,
    "z": -2.3,
    "rotation": -0.13962634015954636,
    "scale": 1.15,
    "color": "#383838",
    "accentColor": "#9AC6FA",
    "story": "右侧打开的黑色笔记本电脑，屏幕上是正在查看的文档与图片。",
    "rarity": "rare",
    "onSurfaceId": "f_a68eda"
  },
  {
    "id": "f_db9945",
    "catalogKey": "custom_prop",
    "nameZh": "深绿色恐龙毛绒抱枕",
    "x": 0.42,
    "z": -2.52,
    "rotation": -0.17453292519943295,
    "scale": 1,
    "color": "#3B6950",
    "accentColor": "#C8B8D8",
    "customParts": [
      {
        "shape": "box",
        "pos": [
          0,
          0.17,
          0
        ],
        "size": [
          0.28,
          0.34,
          0.11
        ],
        "color": "#3B6950"
      },
      {
        "shape": "box",
        "pos": [
          -0.02,
          0.35,
          0.005
        ],
        "size": [
          0.2,
          0.12,
          0.12
        ],
        "color": "#3B6950"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.18,
          0.061
        ],
        "size": [
          0.2,
          0.13,
          0.02
        ],
        "color": "#C5AB5D"
      },
      {
        "shape": "box",
        "pos": [
          -0.02,
          0.26,
          0.064
        ],
        "size": [
          0.1,
          0.05,
          0.025
        ],
        "color": "#E3D6AC"
      },
      {
        "shape": "box",
        "pos": [
          -0.075,
          0.33,
          0.061
        ],
        "size": [
          0.018,
          0.018,
          0.014
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          0.045,
          0.33,
          0.061
        ],
        "size": [
          0.018,
          0.018,
          0.014
        ],
        "color": "#383838"
      },
      {
        "shape": "box",
        "pos": [
          -0.01,
          0.225,
          0.066
        ],
        "size": [
          0.14,
          0.018,
          0.015
        ],
        "color": "#F1EDE1"
      },
      {
        "shape": "box",
        "pos": [
          0.03,
          0.4,
          0
        ],
        "size": [
          0.035,
          0.06,
          0.05
        ],
        "color": "#B79D56"
      },
      {
        "shape": "box",
        "pos": [
          0.17,
          0.09,
          0
        ],
        "size": [
          0.1,
          0.08,
          0.07
        ],
        "color": "#365E47"
      },
      {
        "shape": "box",
        "pos": [
          0,
          0.08,
          0.061
        ],
        "size": [
          0.06,
          0.06,
          0.012
        ],
        "color": "#C5AB5D"
      }
    ],
    "mount": "floor",
    "story": "最右侧靠后的深绿色恐龙/鳄鱼毛绒抱枕，有黄色肚皮、白牙和黑色小眼睛。",
    "rarity": "rare",
    "onSurfaceId": "f_a68eda"
  }
];

const DEFAULT_WINDOWS: NonNullable<RoomData['windows']> = [
  {
    "wall": "north",
    "pos": 0,
    "width": 1.8
  }
];
const DEFAULT_DOORS: NonNullable<RoomData['doors']> = [];

export function buildXiaoLiStarterRoom(userId: string): RoomData {
  const now = new Date().toISOString();
  const idMap = new Map<string, string>();
  for (const item of DEFAULT_FURNITURE_TEMPLATE) {
    idMap.set(item.id, `f_${crypto.randomUUID().slice(0, 6)}`);
  }
  const furniture: FurnitureInstance[] = DEFAULT_FURNITURE_TEMPLATE.map((item) => ({
    ...item,
    id: idMap.get(item.id) || item.id,
    onSurfaceId: item.onSurfaceId ? idMap.get(item.onSurfaceId) || item.onSurfaceId : undefined,
    customParts: item.customParts ? item.customParts.map((p) => ({ ...p })) : undefined,
  }));

  return {
    id: `room_${crypto.randomUUID().slice(0, 8)}`,
    userId,
    name: '小李的工位',
    width: 5.6,
    depth: 5.6,
    wallColor: "#D7D3CC",
    floorStyle: "cream_wood",
    lightingMode: "day",
    artStyle: "cozy_wood",
    windowWall: "back",
    windows: DEFAULT_WINDOWS.map((w) => ({ ...w })),
    doors: DEFAULT_DOORS.map((d) => ({ ...d })),
    sourceNote: '小李的工位（默认展示）',
    furniture,
    createdAt: now,
    updatedAt: now,
  };
}
