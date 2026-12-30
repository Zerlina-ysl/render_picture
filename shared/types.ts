export type FurnitureCatalogKey =
  | 'bed'
  | 'sofa'
  | 'armchair'
  | 'coffee_table'
  | 'desk'
  | 'computer_desk'
  | 'chair'
  | 'wardrobe'
  | 'nightstand'
  | 'bookshelf'
  | 'tv_stand'
  | 'floor_lamp'
  | 'table_lamp'
  | 'rug'
  | 'plant'
  | 'plant_stand'
  | 'vanity'
  | 'mirror'
  | 'plushie'
  | 'cat'
  | 'pet_bed'
  | 'wall_art'
  | 'storage_box'
  | 'clothes_rack'
  | 'ac_unit'
  | 'wall_cabinet'
  | 'guitar'
  | 'monitor'
  | 'laptop'
  | 'mug'
  | 'speaker'
  | 'headphones'
  | 'custom_prop';

export interface ProceduralPart {
  shape: 'box' | 'cylinder' | 'sphere';
  /** Local [x, y, z] in meters (y=0 is floor/mount base) */
  pos: [number, number, number];
  /** Box: [w, h, d]; Cylinder: [radiusTop, height, radiusBottom]; Sphere: [radius, radius, radius] */
  size: [number, number, number];
  color: string;
  rot?: [number, number, number];
}

export type FurnitureCategory =
  | 'sleep'
  | 'seating'
  | 'table'
  | 'storage'
  | 'lighting'
  | 'decor';

export type Rarity = 'common' | 'rare' | 'dreamy';

export type InteractionType = 'sit' | 'sleep' | 'admire' | 'toggle_light' | 'play';

export interface FurnitureCatalogDef {
  key: FurnitureCatalogKey;
  nameZh: string;
  category: FurnitureCategory;
  icon: string;
  defaultSize: [number, number, number]; // [width(x), depth(z), height(y)] in meters
  defaultColor: string;
  accentColor: string;
  wallSnap: boolean;
  walkable: boolean;
  interaction: {
    type: InteractionType;
    emoji: string;
    labelZh: string;
    offset: [number, number];
  };
  defaultStory: string;
}

export interface FurnitureInstance {
  id: string;
  catalogKey: FurnitureCatalogKey;
  nameZh: string;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  color: string;
  accentColor: string;
  isLit?: boolean;
  story?: string;
  rarity?: Rarity;
  /** Dynamic procedural parts when catalogKey === 'custom_prop' */
  customParts?: ProceduralPart[];
  mount?: 'floor' | 'wall';
  /** Host surface furniture id when placed on_top_of a desk/table/bed */
  onSurfaceId?: string;
}

export type FloorStyle = 'cream_wood' | 'honey_wood' | 'lavender_tile' | 'blush_carpet';
export type LightingMode = 'day' | 'night';
export type ArtStyle = 'pastel_clay' | 'cozy_wood';

export const ART_STYLE_META: Record<
  ArtStyle,
  { label: string; icon: string; desc: string }
> = {
  cozy_wood: {
    label: '暖木森系风',
    icon: '🌿',
    desc: '暖杏原木 + 日系阳光治愈小屋',
  },
  pastel_clay: {
    label: '柔雾马卡龙',
    icon: '☁️',
    desc: '梦幻紫粉奶油 + 圆润微缩盲盒质感',
  },
};

export type WallSide = 'north' | 'south' | 'east' | 'west' | 'back' | 'left';

export interface WallOpening {
  wall: WallSide;
  /** Normalized position along the wall's left-to-right interior axis: -0.75 to +0.75 */
  pos: number;
  /** Width in meters (default 1.55 for window, 0.92 for door) */
  width?: number;
  /** Door visual style: standard wood door, balcony sliding glass door, or entry door with red Fu sticker */
  style?: 'wood' | 'sliding_glass' | 'fu_door';
  label?: string;
}

export interface WallScanOpening {
  kind: 'window' | 'door';
  label: string;
  start_pct: number; // 0..100 left-to-right on this wall photo
  end_pct: number; // 0..100
}

export interface WallScanItem {
  id: string;
  name_zh: string;
  catalog_key: FurnitureCatalogKey;
  start_pct: number; // 0..100 left-to-right
  end_pct: number; // 0..100
  depth_zone: 'wall' | 'mid' | 'near';
  orientation?: 'back_to_wall' | 'side_to_wall_left' | 'side_to_wall_right' | 'face_wall';
  color: string;
  relative_to?: string;
  relative_side?: 'left' | 'right' | 'front' | 'on_top';
}

export interface WallScanStrip {
  wall: 'north' | 'east' | 'south' | 'west';
  cached: boolean;
  openings: WallScanOpening[];
  items: WallScanItem[];
}

export interface GridPlanOpening {
  kind: 'window' | 'door';
  label: string;
  wall: 'north' | 'east' | 'south' | 'west';
  /** 0..4 slot along that wall (north/south: col 0..4 left->right; west/east: row 0..4 far->near) */
  slot: number;
  span?: number; // 1..3 cells
}

export interface GridPlanItem {
  id: string;
  code?: string; // 2-char code used in grid_ascii, e.g. B1, D1, W1
  name_zh: string;
  catalog_key: FurnitureCatalogKey;
  /** 0..4 inclusive (0 = far/window wall, 4 = near/door wall) */
  row_start: number;
  row_end: number;
  /** 0..4 inclusive (0 = left wall, 4 = right wall) */
  col_start: number;
  col_end: number;
  /** Which wall photo's main flat wall this item is primarily seen on */
  seen_in_wall?: 'north' | 'south' | 'east' | 'west';
  /** Screen-space facing direction in that photo (deterministically converted to world facing in code) */
  screen_facing?: 'toward_camera' | 'away_from_camera' | 'left' | 'right';
  facing?: 'north' | 'south' | 'east' | 'west' | 'auto';
  color: string;
  on_top_of?: string;
  in_front_of?: string;
  /** Optional procedural blueprint when catalog_key is 'custom_prop' or outside preset catalog */
  custom_parts?: ProceduralPart[];
  mount?: 'floor' | 'wall';
}

export interface GridPlanData {
  grid_ascii: string[]; // 5 rows, each with 5 space-separated tokens
  openings: GridPlanOpening[];
  items: GridPlanItem[];
}

export interface RoomEvalReport {
  id: string;
  roomId: string;
  model: string;
  geometryScore: number;
  itemRecallScore: number | null;
  positionScore: number | null;
  overallScore: number;
  verdict: 'pass' | 'needs_fix' | 'fail';
  issues: string[];
  summary: string;
  sourcePhotos?: Array<{ wall: string; dataUrl: string }>;
  renderSnapshots?: Array<{ label: string; dataUrl: string }>;
  userRating?: 'great' | 'ok' | 'bad' | null;
  userReason?: 'wrong_item' | 'wrong_pos' | 'missing_item' | null;
  manualEditsCount: number;
  exportedPolaroid: boolean;
  createdAt: string;
}

export interface RoomAiDebug {
  model: string;
  reasoning: string;
  rawJson: string;
  wallScans?: WallScanStrip[];
  gridPlan?: GridPlanData;
}

export interface RoomData {
  id: string;
  userId: string;
  name: string;
  width: number;
  depth: number;
  wallColor: string;
  floorStyle: FloorStyle;
  lightingMode: LightingMode;
  artStyle: ArtStyle;
  windowWall: 'back' | 'left' | 'both';
  windows?: WallOpening[];
  doors?: WallOpening[];
  aiDebug?: RoomAiDebug;
  sourceNote?: string;
  furniture: FurnitureInstance[];
  createdAt: string;
  updatedAt: string;
}

export interface CollectionItem {
  id: string;
  userId: string;
  catalogKey: FurnitureCatalogKey;
  displayName: string;
  colorHex: string;
  rarity: Rarity;
  story: string;
  sourceRoomName: string;
  count: number;
  unlockedAt: string;
}

export type AvatarEarStyle = 'bunny' | 'bear' | 'ribbon' | 'beret';

export type PetType = 'cat' | 'dog' | 'turtle' | 'bird' | 'none';

export type PetCoatPattern =
  | 'solid'
  | 'bicolor'
  | 'tuxedo'
  | 'tabby'
  | 'calico'
  | 'spotted'
  | 'pointed';

export type PetEarShape = 'pointy' | 'folded' | 'floppy' | 'long_floppy' | 'round';
export type PetTailStyle = 'long' | 'fluffy' | 'short_bob' | 'curled';
export type PetBodyBuild = 'slim' | 'normal' | 'chubby' | 'long_corgi';

export interface PetInstance {
  id: string;
  type: Exclude<PetType, 'none'>;
  name: string;
  color: string;
  /** Detailed 1:1 photo-replicated traits */
  breedZh?: string;
  secondaryColor?: string;
  accentColor?: string;
  eyeColor?: string;
  pattern?: PetCoatPattern;
  earShape?: PetEarShape;
  tailStyle?: PetTailStyle;
  bodyBuild?: PetBodyBuild;
  collarColor?: string;
  descriptionZh?: string;
  customParts?: ProceduralPart[];
}

export interface StudyRoomMember {
  userId: string;
  embedId: string;
  avatar: AvatarConfig;
  room: RoomData;
  liveActivity: LiveActivityState;
  lastPoke?: { fromName: string; emoji: string; message: string; at: number };
  joinedAt: string;
}

export interface StudyRoomData {
  code: string;
  name: string;
  hostUserId: string;
  members: StudyRoomMember[];
  updatedAt: string;
}

export type ActivityType =
  | 'coding'
  | 'music'
  | 'chat'
  | 'video'
  | 'browsing'
  | 'idle';

export interface LiveActivityState {
  activity: ActivityType;
  appName: string;
  labelZh: string;
  emoji: string;
  idleSeconds: number;
  updatedAt: number;
  source: 'os' | 'manual';
}

export interface AvatarConfig {
  name: string;
  earStyle: AvatarEarStyle;
  furColor: string; // hair/hood color
  dressColor: string;
  accentColor: string;
  petType?: PetType;
  petColor?: string;
  /** Supports multiple companion pets around the workstation */
  pets?: PetInstance[];
}

export interface UserProfile {
  id: string;
  passcode: string;
  embedId: string;
  reportToken: string;
  createdAt: string;
  avatar: AvatarConfig;
}

export interface PublicEmbedResponse {
  embedId: string;
  avatar: AvatarConfig;
  room: RoomData;
  liveActivity: LiveActivityState;
}

export interface BootstrapResponse {
  user: UserProfile;
  rooms: RoomData[];
  collection: CollectionItem[];
  aiConfigured: boolean;
  aiModel: string;
}

export interface AnalyzeRoomResponse {
  room: RoomData;
  newlyUnlocked: CollectionItem[];
  allCollection: CollectionItem[];
  usedAi: boolean;
  providerNote: string;
}

export const PASTEL_PALETTE = [
  '#C9B6E4', // 熏衣草紫
  '#E5D4F7', // 梦境淡紫
  '#F9D5E5', // 柔雾芭蕾粉
  '#FCE3EC', // 樱花奶油
  '#FFF3D6', // 奶油黄
  '#CBEAD9', // 薄荷苏打
  '#CFE4F7', // 云朵蓝
  '#E9CBB0', // 暖杏原木
  '#F5DFC6', // 奶茶杏
  '#FAF6F2', // 珍珠白
] as const;

export const DEFAULT_AVATAR: AvatarConfig = {
  name: '团子像素君',
  earStyle: 'bunny',
  furColor: '#CBB7E6',
  dressColor: '#F7CEE0',
  accentColor: '#FFF3C4',
  pets: [
    {
      id: 'pet_default_mimi',
      type: 'cat',
      name: '咪咪',
      color: '#F7F5F2',
      breedZh: '长毛三花猫',
      secondaryColor: '#E1934B',
      accentColor: '#2B2625',
      eyeColor: '#84A9CC',
      pattern: 'calico',
      earShape: 'pointy',
      tailStyle: 'fluffy',
      bodyBuild: 'chubby',
      descriptionZh: '长毛三花白胸蓝眼大蓬尾',
      customParts: [
        { shape: 'box', pos: [0, 0.3, 0], size: [0.07, 0.09, 0.06], color: '#383838' },
        { shape: 'box', pos: [0, 0.3, 0], size: [0.08, 0.09, 0.06], color: '#DA995D' },
        { shape: 'box', pos: [0, 0.3, 0], size: [0.03, 0.025, 0.03], color: '#383838' },
      ],
    },
    {
      id: 'pet_default_xiatian',
      type: 'cat',
      name: '夏天',
      color: '#3E3934',
      breedZh: '长毛虎斑猫',
      secondaryColor: '#E5DFD3',
      accentColor: '#8A7050',
      eyeColor: '#A8B45A',
      pattern: 'tabby',
      earShape: 'pointy',
      tailStyle: 'fluffy',
      bodyBuild: 'normal',
      descriptionZh: '长毛虎斑白胸，黄绿眼坐机箱顶',
    },
  ],
};

export const FURNITURE_CATALOG: Record<FurnitureCatalogKey, FurnitureCatalogDef> = {
  bed: {
    key: 'bed',
    nameZh: '云朵甜梦床',
    category: 'sleep',
    icon: '🛏️',
    defaultSize: [1.68, 2.02, 0.92],
    defaultColor: '#D8C4F2',
    accentColor: '#FFF5E4',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'sleep', emoji: '💤', labelZh: '打个小盹', offset: [0, 1.25] },
    defaultStory: '像掉进刚烤好的熏衣草棉花糖里，一躺下就会做甜梦。',
  },
  sofa: {
    key: 'sofa',
    nameZh: '马卡龙软沙发',
    category: 'seating',
    icon: '🛋️',
    defaultSize: [1.85, 0.92, 0.82],
    defaultColor: '#F7C9DC',
    accentColor: '#E4D3F9',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'sit', emoji: '🎀', labelZh: '窝进沙发', offset: [0, 0.72] },
    defaultStory: '圆滚滚的靠垫软乎乎的，最适合抱着抱枕听八音盒。',
  },
  armchair: {
    key: 'armchair',
    nameZh: '泡芙单人椅',
    category: 'seating',
    icon: '🪑',
    defaultSize: [0.88, 0.85, 0.8],
    defaultColor: '#FCE1B6',
    accentColor: '#F9D5E5',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'sit', emoji: '☕', labelZh: '悠闲坐坐', offset: [0, 0.68] },
    defaultStory: '像一颗胖嘟嘟的奶油泡芙，坐上去会轻轻回弹。',
  },
  coffee_table: {
    key: 'coffee_table',
    nameZh: '奶油云朵茶几',
    category: 'table',
    icon: '🫖',
    defaultSize: [1.1, 0.65, 0.42],
    defaultColor: '#F5DFC6',
    accentColor: '#FFF8F0',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'admire', emoji: '🍰', labelZh: '享用下午茶', offset: [0, 0.6] },
    defaultStory: '桌角磨得圆圆润润，上面总是摆着热可可和小马卡龙。',
  },
  desk: {
    key: 'desk',
    nameZh: '柔光手账书桌',
    category: 'table',
    icon: '📚',
    defaultSize: [1.54, 0.74, 0.78],
    defaultColor: '#EFE0CF',
    accentColor: '#D6C2F0',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '✏️', labelZh: '写小日记', offset: [0, 0.68] },
    defaultStory: '记录每天的小确幸，抽屉里藏着闪闪发光的贴纸。',
  },
  computer_desk: {
    key: 'computer_desk',
    nameZh: '电脑工作桌',
    category: 'table',
    icon: '🖥️',
    defaultSize: [1.64, 0.78, 0.78],
    defaultColor: '#F5F3EE',
    accentColor: '#363948',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '💻', labelZh: '打会游戏', offset: [0, 0.7] },
    defaultStory: '宽敞整洁的专属工作台，摆满陪伴你日常工作的物件。',
  },
  chair: {
    key: 'chair',
    nameZh: '长耳软垫椅',
    category: 'seating',
    icon: '💺',
    defaultSize: [0.56, 0.56, 0.84],
    defaultColor: '#F9D5E5',
    accentColor: '#FFF5E8',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'sit', emoji: '🎵', labelZh: '晃晃小脚', offset: [0, 0.55] },
    defaultStory: '靠背有一对俏皮的圆耳朵轮廓，坐久了也不会累。',
  },
  wardrobe: {
    key: 'wardrobe',
    nameZh: '奶油双门衣柜',
    category: 'storage',
    icon: '🚪',
    defaultSize: [1.2, 0.58, 2.35],
    defaultColor: '#FAF2EB',
    accentColor: '#D8C4F2',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '👗', labelZh: '挑今天穿搭', offset: [0, 0.68] },
    defaultStory: '打开柜门会飘出淡淡的熏衣草香，挂满蓬蓬小裙子。',
  },
  nightstand: {
    key: 'nightstand',
    nameZh: '甜梦床头柜',
    category: 'storage',
    icon: '🗄️',
    defaultSize: [0.54, 0.48, 0.56],
    defaultColor: '#F6E7D8',
    accentColor: '#F7C9DC',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '⏰', labelZh: '看看闹钟', offset: [0, 0.55] },
    defaultStory: '小小一只却很能装，圆球拉手像两颗糖豆。',
  },
  bookshelf: {
    key: 'bookshelf',
    nameZh: '童话绘本书架',
    category: 'storage',
    icon: '📖',
    defaultSize: [1.05, 0.42, 1.55],
    defaultColor: '#EBD5BE',
    accentColor: '#CBEAD9',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '✨', labelZh: '翻翻绘本', offset: [0, 0.58] },
    defaultStory: '塞满彩色封面绘本和迷你摆件的秘密收藏角。',
  },
  tv_stand: {
    key: 'tv_stand',
    nameZh: '复古奶油电视柜',
    category: 'storage',
    icon: '📺',
    defaultSize: [1.55, 0.5, 0.86],
    defaultColor: '#F3DFC8',
    accentColor: '#CFE4F7',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '🎬', labelZh: '看动画片', offset: [0, 0.65] },
    defaultStory: '圆弧边框的小电视正在循环播放治愈像素动画。',
  },
  floor_lamp: {
    key: 'floor_lamp',
    nameZh: '星月蘑菇落地灯',
    category: 'lighting',
    icon: '🪔',
    defaultSize: [0.48, 0.48, 1.5],
    defaultColor: '#FFF3C4',
    accentColor: '#C9B6E4',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'toggle_light', emoji: '💡', labelZh: '开关暖灯', offset: [0, 0.55] },
    defaultStory: '夜晚点亮时洒下蜂蜜般的柔光，整个小屋立刻暖起来。',
  },
  table_lamp: {
    key: 'table_lamp',
    nameZh: '奶油郁金香小灯',
    category: 'lighting',
    icon: '🌷',
    defaultSize: [0.26, 0.26, 0.36],
    defaultColor: '#FCE3EC',
    accentColor: '#FFF3C4',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'toggle_light', emoji: '🌟', labelZh: '点亮小灯', offset: [0, 0.5] },
    defaultStory: '花苞形状的小夜灯，守护每一个温柔的夜晚。',
  },
  rug: {
    key: 'rug',
    nameZh: '绒绒星星地毯',
    category: 'decor',
    icon: '🧶',
    defaultSize: [2.1, 1.55, 0.04],
    defaultColor: '#E8DAF7',
    accentColor: '#FFF7E8',
    wallSnap: false,
    walkable: true,
    interaction: { type: 'play', emoji: '⭐', labelZh: '踩踩软地毯', offset: [0, 0] },
    defaultStory: '光脚踩上去像陷进云朵里，连小团子都爱在上面转圈圈。',
  },
  plant: {
    key: 'plant',
    nameZh: '圆叶薄荷盆栽',
    category: 'decor',
    icon: '🪴',
    defaultSize: [0.38, 0.38, 0.56],
    defaultColor: '#B8E3CB',
    accentColor: '#F7C9DC',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'admire', emoji: '🌱', labelZh: '给小花浇水', offset: [0, 0.55] },
    defaultStory: '胖嘟嘟的陶瓷花盆里住着每天努力长高的小绿叶。',
  },
  vanity: {
    key: 'vanity',
    nameZh: '珍珠蝴蝶梳妆台',
    category: 'table',
    icon: '🪞',
    defaultSize: [1.05, 0.56, 1.32],
    defaultColor: '#FCE3EC',
    accentColor: '#FFF4D2',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '💖', labelZh: '照镜子臭美', offset: [0, 0.65] },
    defaultStory: '圆镜周围缀着小珍珠，整理好造型就能元气满满出门。',
  },
  mirror: {
    key: 'mirror',
    nameZh: '云朵全身镜',
    category: 'decor',
    icon: '✨',
    defaultSize: [0.6, 0.35, 1.55],
    defaultColor: '#E5D4F7',
    accentColor: '#FFF9F0',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '🩰', labelZh: '照镜子转圈', offset: [0, 0.62] },
    defaultStory: '波浪云朵边框的全身镜，映出今天最可爱的自己。',
  },
  plushie: {
    key: 'plushie',
    nameZh: '紫云长耳玩偶',
    category: 'decor',
    icon: '🧸',
    defaultSize: [0.3, 0.3, 0.34],
    defaultColor: '#C9B6E4',
    accentColor: '#F9D5E5',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'play', emoji: '💜', labelZh: '抱抱玩偶', offset: [0, 0.52] },
    defaultStory: '软绵绵的毛绒玩偶，永远张开双臂等你回家。',
  },
  cat: {
    key: 'cat',
    nameZh: '蜷睡小猫咪',
    category: 'decor',
    icon: '🐱',
    defaultSize: [0.36, 0.32, 0.28],
    defaultColor: '#F0B67F',
    accentColor: '#FFFFFF',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'play', emoji: '🐾', labelZh: '撸撸猫猫', offset: [0, 0.5] },
    defaultStory: '呼噜呼噜晒太阳的家里真正的主人。',
  },
  pet_bed: {
    key: 'pet_bed',
    nameZh: '甜甜圈宠物窝',
    category: 'sleep',
    icon: '🐾',
    defaultSize: [0.72, 0.72, 0.28],
    defaultColor: '#FFF0CC',
    accentColor: '#F9D5E5',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'play', emoji: '🐾', labelZh: '摸摸小窝', offset: [0, 0.6] },
    defaultStory: '像一块超大草莓糖霜甜甜圈，暖烘烘的超级治愈。',
  },
  wall_art: {
    key: 'wall_art',
    nameZh: '柔光画架摆件',
    category: 'decor',
    icon: '🖼️',
    defaultSize: [0.62, 0.42, 1.15],
    defaultColor: '#E5D4F7',
    accentColor: '#FCE3EC',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '🎨', labelZh: '欣赏画作', offset: [0, 0.58] },
    defaultStory: '画着紫色星空与小星星的手绘装饰画。',
  },
  storage_box: {
    key: 'storage_box',
    nameZh: '蝴蝶结收纳篮',
    category: 'storage',
    icon: '🧺',
    defaultSize: [0.42, 0.38, 0.36],
    defaultColor: '#CBEAD9',
    accentColor: '#FFF5E4',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'play', emoji: '🎁', labelZh: '翻翻百宝箱', offset: [0, 0.54] },
    defaultStory: '装着日用杂物和小零食的收纳箱。',
  },
  clothes_rack: {
    key: 'clothes_rack',
    nameZh: '落地挂衣架',
    category: 'storage',
    icon: '🧥',
    defaultSize: [0.95, 0.42, 1.65],
    defaultColor: '#E5CFAF',
    accentColor: '#F2D0DC',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '🧥', labelZh: '挂好外套', offset: [0, 0.55] },
    defaultStory: '顺手挂满常穿外套和包包的实用角落。',
  },
  ac_unit: {
    key: 'ac_unit',
    nameZh: '壁挂空调',
    category: 'decor',
    icon: '❄️',
    defaultSize: [0.9, 0.25, 0.32],
    defaultColor: '#F8F7F4',
    accentColor: '#DCE5F2',
    wallSnap: true,
    walkable: true,
    interaction: { type: 'admire', emoji: '❄️', labelZh: '吹吹凉风', offset: [0, 0.6] },
    defaultStory: '夏天续命、冬天保暖的卧室必备伙伴。',
  },
  plant_stand: {
    key: 'plant_stand',
    nameZh: '绿植花架',
    category: 'decor',
    icon: '🪴',
    defaultSize: [0.75, 0.42, 1.35],
    defaultColor: '#F3EEE6',
    accentColor: '#6CA868',
    wallSnap: true,
    walkable: false,
    interaction: { type: 'admire', emoji: '🌱', labelZh: '给花架浇水', offset: [0, 0.55] },
    defaultStory: '摆满各色小盆栽的多层阳光花架。',
  },
  wall_cabinet: {
    key: 'wall_cabinet',
    nameZh: '墙上吊柜',
    category: 'storage',
    icon: '🗄️',
    defaultSize: [1.15, 0.34, 0.58],
    defaultColor: '#F5F2EC',
    accentColor: '#DFD6C7',
    wallSnap: true,
    walkable: true,
    interaction: { type: 'admire', emoji: '📦', labelZh: '看看吊柜', offset: [0, 0.55] },
    defaultStory: '悬空挂在墙上的收纳吊柜，不占地面空间。',
  },
  guitar: {
    key: 'guitar',
    nameZh: '木吉他',
    category: 'decor',
    icon: '🎸',
    defaultSize: [0.46, 0.36, 1.05],
    defaultColor: '#D49A6A',
    accentColor: '#6B4423',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'play', emoji: '🎵', labelZh: '弹一曲吉他', offset: [0, 0.55] },
    defaultStory: '靠在墙边的民谣木吉他，随时可以来一段旋律。',
  },
  monitor: {
    key: 'monitor',
    nameZh: '外接显示器',
    category: 'decor',
    icon: '🖥️',
    defaultSize: [0.58, 0.22, 0.44],
    defaultColor: '#2E2A3B',
    accentColor: '#A5D8FF',
    wallSnap: false,
    walkable: true,
    interaction: { type: 'play', emoji: '💻', labelZh: '看代码屏幕', offset: [0, 0.5] },
    defaultStory: '桌上的主力大屏，亮着温暖的代码光。',
  },
  laptop: {
    key: 'laptop',
    nameZh: '笔记本电脑',
    category: 'decor',
    icon: '💻',
    defaultSize: [0.38, 0.28, 0.24],
    defaultColor: '#D8DCE3',
    accentColor: '#9AC6FA',
    wallSnap: false,
    walkable: true,
    interaction: { type: 'play', emoji: '⌨️', labelZh: '敲敲键盘', offset: [0, 0.45] },
    defaultStory: '陪你随时开工的轻薄笔记本。',
  },
  mug: {
    key: 'mug',
    nameZh: '咖啡杯',
    category: 'decor',
    icon: '☕',
    defaultSize: [0.16, 0.16, 0.18],
    defaultColor: '#FFFDF7',
    accentColor: '#A67B5B',
    wallSnap: false,
    walkable: true,
    interaction: { type: 'admire', emoji: '☕', labelZh: '喝一口热拿铁', offset: [0, 0.4] },
    defaultStory: '手边冒着热气的续命咖啡。',
  },
  speaker: {
    key: 'speaker',
    nameZh: '桌面音箱',
    category: 'decor',
    icon: '🔊',
    defaultSize: [0.22, 0.2, 0.28],
    defaultColor: '#3D3648',
    accentColor: '#D4B483',
    wallSnap: false,
    walkable: true,
    interaction: { type: 'play', emoji: '🎵', labelZh: '放首 Lofi', offset: [0, 0.45] },
    defaultStory: '循环播放治愈白噪音和轻音乐的小音箱。',
  },
  headphones: {
    key: 'headphones',
    nameZh: '头戴耳机',
    category: 'decor',
    icon: '🎧',
    defaultSize: [0.22, 0.2, 0.26],
    defaultColor: '#F3E8F9',
    accentColor: '#BFA4E8',
    wallSnap: false,
    walkable: true,
    interaction: { type: 'play', emoji: '🎧', labelZh: '戴上降噪耳机', offset: [0, 0.4] },
    defaultStory: '一戴上就能进入心流状态的降噪耳机。',
  },
  custom_prop: {
    key: 'custom_prop',
    nameZh: '自定义摆件',
    category: 'decor',
    icon: '🧩',
    defaultSize: [0.75, 0.55, 0.95],
    defaultColor: '#EAE4DC',
    accentColor: '#C8B8D8',
    wallSnap: false,
    walkable: false,
    interaction: { type: 'admire', emoji: '✨', labelZh: '仔细看看', offset: [0, 0.55] },
    defaultStory: 'AI 根据你家照片动态拼装还原的专属特色物品。',
  },
};

export const CATALOG_KEYS = Object.keys(FURNITURE_CATALOG) as FurnitureCatalogKey[];

/**
 * Preserves the real color identity from the user's room photos (keeping whites white,
 * blacks/darks recognizable, wood tones warm, and vibrant accent chairs recognizable)
 * while gently softening extreme neon saturation so the 3D scene stays cohesive and cozy.
 */
export function harmonizeToPastelColor(rawHex: string, fallback = '#E8DFD5'): string {
  const clean = (rawHex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;

  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      default:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }

  // Keep neutrals (white, cream, gray, charcoal/black cat) faithful!
  if (s < 0.1) {
    const clampedL = Math.max(0.22, Math.min(0.95, l));
    const v = Math.round(clampedL * 255)
      .toString(16)
      .padStart(2, '0');
    return `#${v}${v}${v}`.toUpperCase();
  }

  // Gently soften harsh saturation while preserving real hue & brightness contrast
  const newS = Math.min(0.68, s * 0.88);
  const newL = Math.max(0.28, Math.min(0.92, l * 0.9 + 0.08));

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = newL < 0.5 ? newL * (1 + newS) : newL + newS - newL * newS;
  const p = 2 * newL - q;
  const rr = Math.round(hue2rgb(p, q, h + 1 / 3) * 255);
  const gg = Math.round(hue2rgb(p, q, h) * 255);
  const bb = Math.round(hue2rgb(p, q, h - 1 / 3) * 255);

  return (
    '#' +
    [rr, gg, bb]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}
