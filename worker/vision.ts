import {
  CATALOG_KEYS,
  FURNITURE_CATALOG,
  harmonizeToPastelColor,
  PASTEL_PALETTE,
  type FloorStyle,
  type FurnitureCatalogKey,
  type FurnitureInstance,
  type PetBodyBuild,
  type PetCoatPattern,
  type PetEarShape,
  type PetInstance,
  type PetTailStyle,
  type ProceduralPart,
  type RoomData,
  type RoomEvalReport,
} from '../shared/types';
import { solveRoomLayout } from '../server/layoutSolver';
import {
  getAiCache,
  getLatestEvalForRoom,
  listRoomPhotos,
  saveEvalLog,
  saveRoom,
  setAiCache,
} from './d1';
import { resolveAiRequestConfig, sha256Hex, type AiEnvConfig } from './security';
import {
  compileOpenings,
  compileTopologyToFurnitureD1,
  sanitizeProceduralParts,
  type SemanticFurnitureNode,
  type SemanticOpening,
} from './topology';

interface RawAiRoomJson {
  room_name?: string;
  width?: number;
  depth?: number;
  wall_color?: string;
  floor_style?: FloorStyle;
  windows?: SemanticOpening[];
  doors?: SemanticOpening[];
  furniture?: SemanticFurnitureNode[];
}

const SYSTEM_PROMPT = `你是一位极其细致的 3D 微缩场景美术师与空间测量师。用户会上传 **1 张日常工位/书桌照片**，请你以这张照片为核心视觉锚点，**只专注精细复刻工位本身与桌面上的每一个关键物品**，并搭配一小块宠物陪伴活动区（供用户工作或离开工位撸宠）。

【纯工位单图精细化识别铁律（必须 100% 严格遵守！）】
1. **桌面物品逐一精准复刻（最高优先级！）**：
   - 从左到右（对照照片顶部的黄色 5 列标尺 \`c0 / c1 / c2 / c3 / c4\`）、从后到前（靠墙远处 = \`"back"\`、桌面中部 = \`"center"\`、靠近人/画面下方 = \`"front"\`），把照片桌面上**每一件清晰可见的物品**全部识别出来并用 \`placement: "on_top_of"\` 摆在书桌（\`target_id: "desk1"\`）台面上！
   - **每一件 \`on_top_of\` 桌面物品都必须显式填写**：
     - \`wall_position\`：严格按照片标尺位置填 \`"left" | "center-left" | "center" | "center-right" | "right"\`（对应 \`c0 ~ c4\`）！
     - \`depth_zone\`：严格按前后纵深填 \`"back" | "center" | "front"\`！
     - \`rotation_deg\`：若物品斜放，可填 \`-25 ~ +25\` 度。
   - **不要漏掉任何高辨识度桌面物件**：外接显示器（\`monitor\`）、笔记本电脑（\`laptop\`）、水杯/玻璃杯/马克杯（\`mug\`）、音箱（\`speaker\`）、耳机（\`headphones\`）、台灯（\`table_lamp\`）、绿植（\`plant\`）、玩偶/手办（\`plushie\`）；以及白名单外的特色桌面小物全部用 \`catalog_key: "custom_prop"\` + **精细的 \`custom_parts\` 3D 积木蓝图**还原！
   - **颜色务必贴近照片真实主色**，严禁随意改成紫色/粉色。
2. **只渲染工位与宠物角，严禁生成床和卧室家具！**：
   - **绝对不要输出床（\`bed\`）、衣柜（\`wardrobe\`）、梳妆台（\`vanity\`）、电视柜（\`tv_stand\`）或沙发（\`sofa\`）**；
   - 主书桌（\`computer_desk\`）放北墙（\`north\`）\`center\`，椅子（\`chair\`）放 \`in_front_of\` 书桌；
   - 桌面之外最多配 2 件工位氛围件：一块地毯（\`rug\`）和 1 个宠物小窝（\`pet_bed\`）。

【可选 catalog_key 白名单】
${CATALOG_KEYS.join(', ')}

【可选 floor_style 白名单】
cream_wood, honey_wood, lavender_tile, blush_carpet

【严格输出格式（仅返回合法 JSON，不要输出 Markdown 解释）】
{
  "room_name": "<4~10字中文工位名>",
  "width": 5.6,
  "depth": 5.6,
  "wall_color": "<#HEX墙面真实颜色>",
  "floor_style": "<cream_wood|honey_wood|lavender_tile|blush_carpet>",
  "windows": [{ "wall": "north", "position": "center", "width": 1.8 }],
  "doors": [],
  "furniture": [
    {
      "id": "desk1",
      "catalog_key": "computer_desk",
      "name_zh": "奶油白工作书桌",
      "placement": "wall",
      "wall": "north",
      "wall_position": "center",
      "facing": "south",
      "scale": 1.05,
      "color": "#F2F0EB",
      "story": "每天专注写代码和陪伴宠物的主舞台。",
      "rarity": "rare"
    }
  ]
}`;

const WORKSTATION_JUDGE_PROMPT = `你是一位极其严格、客观、只看真实像素画面的「单图工位照片 → 3D 工位复刻」质量裁判。
你将看到用户的真实工位原图，以及 3D 工位截图。请客观打分（0~100）：
- item_recall_score：原图桌面核心物品在 3D 截图中肉眼清晰可见的比例
- position_score：左右顺序、前后纵深、是否稳稳落在桌面上的准确度
- overall_score：真实还原度
- verdict："pass"（≥75）、"needs_fix"（50~74）、"fail"（<50）
- issues：3~6 条最具体的偏差指摘
- summary：一句 25 字以内的客观总评
请只返回合法 JSON。`;

const WORKSTATION_REFINE_PROMPT = `你是一位极其细致的「单图工位照片 → 3D 微缩工位」精修师。
请对照用户真实工位原图与偏差清单，逐条修正并输出更精准的完整纯工位 JSON（严禁生成床、衣柜、沙发或卧室家具）。
可选 catalog_key 白名单：${CATALOG_KEYS.join(', ')}
请严格只返回合法 JSON：{ "fix_notes": [], "wall_color": "#HEX", "floor_style": "cream_wood", "windows": [], "doors": [], "furniture": [] }`;

const PET_VISION_PROMPT = `你是一位极其细致的 3D 萌宠建模师。用户会上传 1 张真实小猫/小狗/小乌龟/小鸟照片，请你 1:1 提取品种、毛色分布、花纹图案、耳朵形状、尾巴形态、体型胖瘦、眼睛颜色和佩戴项圈，严格只返回合法 JSON：
{
  "species": "<cat|dog|turtle|bird>",
  "breed_zh": "<具体品种>",
  "suggested_name": "<2~4字可爱昵称>",
  "primary_color": "<#HEX>",
  "secondary_color": "<#HEX>",
  "accent_color": "<#HEX>",
  "eye_color": "<#HEX>",
  "pattern": "<solid|bicolor|tuxedo|tabby|calico|spotted|pointed>",
  "ear_shape": "<pointy|folded|floppy|long_floppy|round>",
  "tail_style": "<long|fluffy|short_bob|curled>",
  "body_build": "<slim|normal|chubby|long_corgi>",
  "collar_color": "<可选 #HEX 或空字符串>",
  "description_zh": "<18字以内特征总结>",
  "custom_parts": []
}`;

function extractJsonObject<T = Record<string, unknown>>(text: string): T | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const s = candidate.indexOf('{');
  const e = candidate.lastIndexOf('}');
  if (s === -1 || e <= s) return null;
  try {
    return JSON.parse(candidate.slice(s, e + 1)) as T;
  } catch {
    return null;
  }
}

async function normalizeAiRoomD1(
  db: D1Database,
  raw: RawAiRoomJson,
  userId: string,
  hintName?: string,
  artStyle: 'pastel_clay' | 'cozy_wood' = 'cozy_wood'
): Promise<RoomData> {
  const width = Math.max(5.4, Math.min(6.6, Number(raw.width) || 5.6));
  const depth = Math.max(5.4, Math.min(6.6, Number(raw.depth) || 5.6));
  const floorOptions: FloorStyle[] = ['cream_wood', 'honey_wood', 'lavender_tile', 'blush_carpet'];
  const floorStyle: FloorStyle = floorOptions.includes(raw.floor_style as FloorStyle)
    ? (raw.floor_style as FloorStyle)
    : 'cream_wood';

  const wallColor = harmonizeToPastelColor(raw.wall_color || '#F2EFEA', '#F2EFEA');
  const rawList = Array.isArray(raw.furniture) ? raw.furniture : [];
  const blockedKeys = new Set(['bed', 'wardrobe', 'vanity', 'tv_stand', 'sofa']);
  const blockedIds = new Set(
    rawList
      .filter((n) => n?.catalog_key && blockedKeys.has(n.catalog_key))
      .map((n) => n.id)
      .filter(Boolean)
  );
  const workstationOnly = rawList.filter(
    (n) =>
      n &&
      (!n.catalog_key || !blockedKeys.has(n.catalog_key)) &&
      (!n.target_id || !blockedIds.has(n.target_id))
  );
  const solved = await compileTopologyToFurnitureD1(db, workstationOnly, width, depth);

  if (solved.length === 0) {
    throw new Error('AI 未从照片中识别出工位物品，请换一张光线清晰、正对桌面的工位照片重试。');
  }

  const now = new Date().toISOString();
  return {
    id: `room_${crypto.randomUUID().slice(0, 8)}`,
    userId,
    name: (hintName?.trim() || raw.room_name?.trim() || '我的 3D 专属工位').slice(0, 18),
    width,
    depth,
    wallColor,
    floorStyle,
    lightingMode: 'day',
    artStyle,
    windowWall: 'back',
    windows: compileOpenings(raw.windows, 1.55, 2.6),
    doors: compileOpenings(raw.doors, 0.92, 1.15),
    furniture: solved,
    createdAt: now,
    updatedAt: now,
  };
}

function buildDefaultWorkstationRoom(
  userId: string,
  roomName = '暖木治愈工位',
  dominantColors: string[] = [],
  artStyle: 'pastel_clay' | 'cozy_wood' = 'cozy_wood'
): RoomData {
  const palette =
    dominantColors.length > 0
      ? dominantColors.map((c, idx) =>
          harmonizeToPastelColor(c, PASTEL_PALETTE[idx % PASTEL_PALETTE.length])
        )
      : [...PASTEL_PALETTE];
  const pick = (idx: number, fb: string) => palette[idx % palette.length] || fb;
  const deskId = `f_${crypto.randomUUID().slice(0, 6)}`;
  const rawItems: FurnitureInstance[] = [
    {
      id: deskId,
      catalogKey: 'computer_desk',
      nameZh: '原木工作桌',
      x: 0,
      z: -2.34,
      rotation: 0,
      scale: 1.05,
      color: pick(7, '#EFE4D6'),
      accentColor: '#363948',
      rarity: 'rare',
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'chair',
      nameZh: '软垫工作椅',
      x: 0,
      z: -1.64,
      rotation: Math.PI,
      scale: 1,
      color: pick(2, '#F4D4E4'),
      accentColor: '#FFF5E8',
      rarity: 'common',
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'laptop',
      nameZh: '工作笔记本电脑',
      x: 0.16,
      z: -2.35,
      rotation: -0.18,
      scale: 1,
      color: '#2B2D36',
      accentColor: '#A5D8FF',
      onSurfaceId: deskId,
      rarity: 'rare',
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'mug',
      nameZh: '续命咖啡杯',
      x: -0.34,
      z: -2.22,
      rotation: 0,
      scale: 1,
      color: '#FFFDF7',
      accentColor: '#A67B5B',
      onSurfaceId: deskId,
      rarity: 'common',
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'pet_bed',
      nameZh: '软萌宠物小窝',
      x: 1.05,
      z: -0.55,
      rotation: 0,
      scale: 1,
      color: '#E6CBBF',
      accentColor: '#FFF3D6',
      rarity: 'common',
    },
  ];
  const now = new Date().toISOString();
  return {
    id: `room_${crypto.randomUUID().slice(0, 8)}`,
    userId,
    name: roomName.trim() || '暖木治愈工位',
    width: 5.6,
    depth: 5.6,
    wallColor: '#F2EFEA',
    floorStyle: 'cream_wood',
    lightingMode: 'day',
    artStyle,
    windowWall: 'back',
    windows: [{ wall: 'north', pos: 0, width: 1.8 }],
    doors: [],
    furniture: solveRoomLayout(rawItems, 5.6, 5.6),
    createdAt: now,
    updatedAt: now,
    sourceNote: '示例工位模板',
  };
}

export async function recompileRoomFromRawJsonD1(
  db: D1Database,
  existingRoom: RoomData,
  rawJsonStr: string
): Promise<RoomData> {
  const parsed = extractJsonObject<RawAiRoomJson>(rawJsonStr);
  if (!parsed) throw new Error('缓存的 AI JSON 无法解析，请重新上传工位照片识图');
  const rebuilt = await normalizeAiRoomD1(
    db,
    parsed,
    existingRoom.userId,
    existingRoom.name,
    existingRoom.artStyle || 'cozy_wood'
  );
  return {
    ...rebuilt,
    id: existingRoom.id,
    createdAt: existingRoom.createdAt,
    lightingMode: existingRoom.lightingMode,
    artStyle: existingRoom.artStyle,
    aiDebug: existingRoom.aiDebug,
    sourceNote: `${existingRoom.sourceNote || 'AI 识图工位'}（已 0 Token 重排）`,
  };
}

export async function analyzeRoomPhotosD1(
  db: D1Database,
  env: AiEnvConfig,
  input: {
    userId: string;
    images: string[];
    forceRefresh?: boolean;
    roomNameHint?: string;
    artStyleHint?: 'pastel_clay' | 'cozy_wood';
    dominantColors?: string[];
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  }
): Promise<{ room: RoomData; usedAi: boolean; providerNote: string; modelUsed: string }> {
  const { baseUrl, apiKey, model } = resolveAiRequestConfig(input.customApi, env);
  const artStyle = input.artStyleHint || 'cozy_wood';

  if (input.images.length === 0) {
    return {
      room: buildDefaultWorkstationRoom(
        input.userId,
        input.roomNameHint || '暖木治愈工位',
        input.dominantColors,
        artStyle
      ),
      usedAi: false,
      modelUsed: 'preset-demo',
      providerNote: '已生成示例工位模板',
    };
  }

  const promptHash = await sha256Hex(SYSTEM_PROMPT);
  const cacheKey = await sha256Hex(
    JSON.stringify({ images: input.images.slice(0, 1), promptHash })
  );

  if (!input.forceRefresh) {
    const cached = await getAiCache(db, cacheKey);
    if (cached) {
      const parsedCached =
        extractJsonObject<RawAiRoomJson>(cached.rawContent) ||
        extractJsonObject<RawAiRoomJson>(cached.rawReasoning);
      if (parsedCached) {
        const room = await normalizeAiRoomD1(
          db,
          parsedCached,
          input.userId,
          input.roomNameHint,
          artStyle
        );
        room.sourceNote = `命中本地识图缓存（${cached.model} · 0 Token）`;
        room.aiDebug = {
          model: `${cached.model} (缓存命中)`,
          reasoning: cached.rawReasoning.slice(0, 1500),
          rawJson: (cached.rawContent || JSON.stringify(parsedCached, null, 2)).slice(0, 24000),
        };
        return {
          room,
          usedAi: true,
          modelUsed: `${cached.model} (cached)`,
          providerNote: `⚡ 命中照片识图缓存（0 Token），已还原 ${room.furniture.length} 件工位物品！`,
        };
      }
    }
  }

  if (!apiKey) {
    throw new Error(
      '未配置视觉模型 API Key，请填入任意 OpenAI 兼容视觉模型（如 GPT-4o / Gemini / Qwen-VL / DeepSeek）的 API Key 后重试。'
    );
  }

  const endpoint = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (baseUrl.includes('opencode.ai')) {
    headers['x-opencode-session'] = `pixelhome-${input.userId}`;
  }

  const isReasoningModel = /deepseek|o1|o3|r1/i.test(model);
  const reqBody: Record<string, unknown> = {
    model,
    temperature: 0.25,
    max_tokens: 16384,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `请仔细观察这张真实工位/桌面照片，按从左到右（c0~c4）、从后到前（back/center/front）精准还原桌面上的每一件物品与真实配色，不要生成床或卧室家具。${
              input.roomNameHint ? ` 用户希望工位名叫「${input.roomNameHint}」。` : ''
            }`,
          },
          { type: 'image_url', image_url: { url: input.images[0] } },
        ],
      },
    ],
  };
  if (isReasoningModel) reqBody.reasoning_effort = 'low';

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify(reqBody),
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'vision_fetch_error',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    throw new Error('无法连接到视觉模型接口，请检查网络或服务商配置');
  }

  if (!response.ok) {
    console.error(
      JSON.stringify({ event: 'vision_upstream_error', status: response.status, model })
    );
    throw new Error(`模型接口返回错误 (HTTP ${response.status}, model=${model})，请检查 API Key 与模型名称`);
  }

  const data = (await response.json()) as {
    choices?: Array<{
      finish_reason?: string;
      message?: {
        content?: string | null;
        reasoning_content?: string | null;
        reasoning?: string | null;
      };
    }>;
  };
  const choice = data.choices?.[0];
  const rawContent = choice?.message?.content || '';
  const rawReasoning = choice?.message?.reasoning_content || choice?.message?.reasoning || '';

  const parsed =
    extractJsonObject<RawAiRoomJson>(rawContent) ||
    extractJsonObject<RawAiRoomJson>(rawReasoning);
  if (!parsed) {
    throw new Error(
      `模型 (${model}) 返回内容无法解析为合法工位 JSON (finish=${choice?.finish_reason || 'unknown'})`
    );
  }

  await setAiCache(db, cacheKey, model, rawContent, rawReasoning);

  const room = await normalizeAiRoomD1(db, parsed, input.userId, input.roomNameHint, artStyle);
  room.sourceNote = `由 ${model} 单图识别生成`;
  room.aiDebug = {
    model,
    reasoning: rawReasoning.slice(0, 1500),
    rawJson: (rawContent || JSON.stringify(parsed, null, 2)).slice(0, 24000),
  };

  return {
    room,
    usedAi: true,
    modelUsed: model,
    providerNote: `✨ 已通过 ${model} 精准复刻 ${room.furniture.length} 件工位物品！`,
  };
}

const ELEVATED_KEYS = new Set<FurnitureCatalogKey>([
  'table_lamp',
  'plushie',
  'cat',
  'plant',
  'ac_unit',
  'wall_cabinet',
  'monitor',
  'laptop',
  'mug',
  'speaker',
  'headphones',
]);
const DESKTOP_ONLY_KEYS = new Set<FurnitureCatalogKey>([
  'monitor',
  'laptop',
  'mug',
  'speaker',
  'headphones',
]);
const SURFACE_KEYS = new Set<FurnitureCatalogKey>([
  'desk',
  'computer_desk',
  'nightstand',
  'coffee_table',
  'vanity',
]);

export function runGeometryAudit(room: RoomData): {
  geometryScore: number;
  geometryIssues: string[];
} {
  let score = 100;
  const issues: string[] = [];

  const floorItems = room.furniture.filter(
    (f) => f.catalogKey !== 'rug' && !f.onSurfaceId && !ELEVATED_KEYS.has(f.catalogKey)
  );
  let overlapPairs = 0;
  for (let i = 0; i < floorItems.length; i++) {
    for (let j = i + 1; j < floorItems.length; j++) {
      const a = floorItems[i];
      const b = floorItems[j];
      const defA = FURNITURE_CATALOG[a.catalogKey];
      const defB = FURNITURE_CATALOG[b.catalogKey];
      const rA = Math.min(defA.defaultSize[0], defA.defaultSize[1]) * a.scale * 0.35;
      const rB = Math.min(defB.defaultSize[0], defB.defaultSize[1]) * b.scale * 0.35;
      if (Math.hypot(a.x - b.x, a.z - b.z) < (rA + rB) * 0.75) {
        overlapPairs++;
        if (overlapPairs <= 3) issues.push(`几何自检：「${a.nameZh}」与「${b.nameZh}」存在重叠穿模`);
      }
    }
  }
  score -= Math.min(30, overlapPairs * 10);

  const surfaces = room.furniture.filter((f) => SURFACE_KEYS.has(f.catalogKey));
  const desktopItems = room.furniture.filter(
    (f) => Boolean(f.onSurfaceId) || DESKTOP_ONLY_KEYS.has(f.catalogKey)
  );
  for (const item of desktopItems) {
    const onAny = surfaces.some((s) => {
      const def = FURNITURE_CATALOG[s.catalogKey];
      const w = def.defaultSize[0] * s.scale * 0.82;
      const d = def.defaultSize[1] * s.scale * 0.82;
      const rotNorm = Math.abs(Math.sin(s.rotation));
      const halfW = (rotNorm > 0.7 ? d : w) / 2;
      const halfD = (rotNorm > 0.7 ? w : d) / 2;
      return Math.abs(item.x - s.x) <= halfW + 0.14 && Math.abs(item.z - s.z) <= halfD + 0.14;
    });
    if (!onAny) {
      score -= 25;
      issues.push(`严重几何错误：「${item.nameZh}」未落在书桌台面上！`);
    }
  }

  return { geometryScore: Math.max(0, Math.min(100, Math.round(score))), geometryIssues: issues };
}

export async function evaluateRoomRenderAndCompareD1(
  db: D1Database,
  env: AiEnvConfig,
  input: {
    room: RoomData;
    userId: string;
    renderSnapshots: Array<{ label: string; dataUrl: string }>;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  }
): Promise<RoomEvalReport> {
  const { geometryScore, geometryIssues } = runGeometryAudit(input.room);
  const sourcePhotos = await listRoomPhotos(db, input.room.id);
  const { baseUrl, apiKey, model } = resolveAiRequestConfig(input.customApi, env);

  if (!apiKey || sourcePhotos.length === 0 || input.renderSnapshots.length === 0) {
    const note =
      sourcePhotos.length === 0
        ? '该工位未存档原图；请重新上传工位照片生成一次即可开启视觉盲审对比。'
        : !apiKey
          ? '未检测到视觉 API Key，仅完成 0 Token 本地几何健康自检。'
          : '未获取到 3D 渲染截图，仅完成本地几何自检。';
    return saveEvalLog(db, {
      roomId: input.room.id,
      userId: input.userId,
      model: 'geometry-only',
      geometryScore,
      itemRecallScore: null,
      positionScore: null,
      overallScore: 0,
      verdict: 'needs_fix',
      issues: [note, ...geometryIssues],
      summary: `未进行原图对比（仅本地几何自检 ${geometryScore} 分）`,
      renderSnapshots: input.renderSnapshots,
    });
  }

  const snapSlice = input.renderSnapshots.slice(0, 2);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (baseUrl.includes('opencode.ai')) {
    headers['x-opencode-session'] = `pixelhome-${input.userId}-eval`;
  }
  const isReasoningModel = /deepseek|o1|o3|r1/i.test(model);
  const reqBody: Record<string, unknown> = {
    model,
    temperature: 0.15,
    max_tokens: 16384,
    messages: [
      { role: 'system', content: WORKSTATION_JUDGE_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: '【原图 · 用户工位照片】' },
          { type: 'image_url', image_url: { url: sourcePhotos[0].dataUrl } },
          ...snapSlice.flatMap((s, i) => [
            { type: 'text' as const, text: `【3D图${i + 1} · ${s.label}】` },
            { type: 'image_url' as const, image_url: { url: s.dataUrl } },
          ]),
        ],
      },
    ],
  };
  if (isReasoningModel) reqBody.reasoning_effort = 'low';

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify(reqBody),
  });
  if (!res.ok) {
    throw new Error(`视觉自检裁判调用失败 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null };
    }>;
  };
  const ch = data.choices?.[0];
  const parsed =
    extractJsonObject(ch?.message?.content || '') ||
    extractJsonObject(ch?.message?.reasoning_content || ch?.message?.reasoning || '');
  if (!parsed) throw new Error('视觉自检裁判返回无法解析为 JSON');

  const clamp100 = (v: unknown, fb: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : fb;
  };
  const itemRecallScore = clamp100(parsed.item_recall_score, 50);
  const positionScore = clamp100(parsed.position_score, 50);
  let overallScore = clamp100(
    parsed.overall_score,
    Math.round(itemRecallScore * 0.4 + positionScore * 0.4 + geometryScore * 0.2)
  );
  if (geometryScore <= 75) overallScore = Math.min(overallScore, Math.max(25, geometryScore - 15));
  const verdict: 'pass' | 'needs_fix' | 'fail' =
    overallScore >= 75 ? 'pass' : overallScore >= 50 ? 'needs_fix' : 'fail';
  const judgeIssues = Array.isArray(parsed.issues)
    ? parsed.issues.map((s) => String(s)).slice(0, 6)
    : [];
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : `综合相似度 ${overallScore} 分`;

  return saveEvalLog(db, {
    roomId: input.room.id,
    userId: input.userId,
    model,
    geometryScore,
    itemRecallScore,
    positionScore,
    overallScore,
    verdict,
    issues: [...judgeIssues, ...geometryIssues],
    summary,
    renderSnapshots: snapSlice,
  });
}

export async function refineRoomFromEvaluationD1(
  db: D1Database,
  env: AiEnvConfig,
  input: {
    room: RoomData;
    userId: string;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  }
): Promise<{ room: RoomData; fixNotes: string[] }> {
  const sourcePhotos = await listRoomPhotos(db, input.room.id);
  if (sourcePhotos.length === 0) {
    throw new Error('该工位未存档原图，无法对照原图执行自动修复，请重新上传照片生成一次。');
  }
  const latestEval = await getLatestEvalForRoom(db, input.room.id);
  const issues =
    latestEval && latestEval.issues.length > 0
      ? latestEval.issues
      : ['请对照原图核对桌面物品的齐全度、左右与前后位置及造型辨识度'];
  const { baseUrl, apiKey, model } = resolveAiRequestConfig(input.customApi, env);
  if (!apiKey) throw new Error('未检测到视觉 API Key，无法执行自动修复。');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (baseUrl.includes('opencode.ai')) {
    headers['x-opencode-session'] = `pixelhome-${input.userId}-refine`;
  }
  const currentRaw = input.room.aiDebug?.rawJson || JSON.stringify(input.room.furniture, null, 2);
  const isReasoningModel = /deepseek|o1|o3|r1/i.test(model);
  const reqBody: Record<string, unknown> = {
    model,
    temperature: 0.2,
    max_tokens: 16384,
    messages: [
      { role: 'system', content: WORKSTATION_REFINE_PROMPT },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `【偏差清单】\n${issues.map((it, i) => `${i + 1}. ${it}`).join('\n')}\n\n【上一版 JSON】\n${currentRaw.slice(0, 4500)}`,
          },
          { type: 'image_url', image_url: { url: sourcePhotos[0].dataUrl } },
        ],
      },
    ],
  };
  if (isReasoningModel) reqBody.reasoning_effort = 'low';

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(150000),
    body: JSON.stringify(reqBody),
  });
  if (!res.ok) throw new Error(`自动修复模型调用失败 (HTTP ${res.status})`);

  const data = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null };
    }>;
  };
  const ch = data.choices?.[0];
  const rawContent = ch?.message?.content || '';
  const rawReasoning = ch?.message?.reasoning_content || ch?.message?.reasoning || '';
  const parsed = extractJsonObject<{
    fix_notes?: string[];
    wall_color?: string;
    floor_style?: FloorStyle;
    windows?: SemanticOpening[];
    doors?: SemanticOpening[];
    furniture?: SemanticFurnitureNode[];
  }>(rawContent || rawReasoning);

  if (!parsed || !Array.isArray(parsed.furniture) || parsed.furniture.length === 0) {
    throw new Error('工位自动修复返回无法解析');
  }

  const blockedKeys = new Set(['bed', 'wardrobe', 'vanity', 'tv_stand', 'sofa']);
  const blockedIds = new Set(
    parsed.furniture
      .filter((n) => n?.catalog_key && blockedKeys.has(n.catalog_key))
      .map((n) => n.id)
      .filter(Boolean)
  );
  const cleaned = parsed.furniture.filter(
    (n) =>
      n &&
      (!n.catalog_key || !blockedKeys.has(n.catalog_key)) &&
      (!n.target_id || !blockedIds.has(n.target_id))
  );
  const solved = await compileTopologyToFurnitureD1(
    db,
    cleaned,
    input.room.width,
    input.room.depth
  );
  if (solved.length === 0) throw new Error('自动修复编译后无有效工位物品，已保留原工位。');

  const floorOptions: FloorStyle[] = ['cream_wood', 'honey_wood', 'lavender_tile', 'blush_carpet'];
  const updatedRoom: RoomData = {
    ...input.room,
    wallColor: parsed.wall_color
      ? harmonizeToPastelColor(parsed.wall_color, input.room.wallColor)
      : input.room.wallColor,
    floorStyle: floorOptions.includes(parsed.floor_style as FloorStyle)
      ? (parsed.floor_style as FloorStyle)
      : input.room.floorStyle,
    windows: parsed.windows ? compileOpenings(parsed.windows, 1.55, 2.6) : input.room.windows,
    doors: parsed.doors ? compileOpenings(parsed.doors, 0.92, 1.15) : input.room.doors,
    furniture: solved,
    updatedAt: new Date().toISOString(),
    sourceNote: `工位自检精修（${solved.length} 件物品）`,
    aiDebug: {
      model: `${model} (工位自检精修)`,
      reasoning: rawReasoning.slice(0, 2000),
      rawJson: (rawContent || JSON.stringify(parsed, null, 2)).slice(0, 24000),
    },
  };
  const saved = await saveRoom(db, updatedRoom);
  const fixNotes = Array.isArray(parsed.fix_notes)
    ? parsed.fix_notes.map((s) => String(s)).slice(0, 6)
    : ['已对照原图修正桌面物品位置与造型细节'];
  return { room: saved, fixNotes };
}

function cleanColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  return harmonizeToPastelColor(s, fallback);
}

export async function analyzePetPhotoD1(
  env: AiEnvConfig,
  input: {
    userId: string;
    image: string;
    nameHint?: string;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  }
): Promise<PetInstance> {
  const { baseUrl, apiKey, model } = resolveAiRequestConfig(input.customApi, env);
  if (!apiKey) throw new Error('未配置视觉模型 API Key，请先配置 API Key 后再拍照复刻宠物。');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (baseUrl.includes('opencode.ai')) {
    headers['x-opencode-session'] = `pixelhome-${input.userId}-pet`;
  }
  const isReasoningModel = /deepseek|o1|o3|r1/i.test(model);
  const reqBody: Record<string, unknown> = {
    model,
    temperature: 0.2,
    max_tokens: 4096,
    messages: [
      { role: 'system', content: PET_VISION_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: '请仔细观察照片中的这只宠物，1:1 提取真实特征并输出标准 JSON。' },
          { type: 'image_url', image_url: { url: input.image } },
        ],
      },
    ],
  };
  if (isReasoningModel) reqBody.reasoning_effort = 'low';

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify(reqBody),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const rawErr = await res.text();
      const parsedErr = JSON.parse(rawErr) as { error?: { message?: string } | string; message?: string };
      const msg =
        (typeof parsedErr?.error === 'object' ? parsedErr.error?.message : parsedErr?.error) ||
        parsedErr?.message ||
        rawErr;
      detail = String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    } catch {
      // ignore parse failure
    }
    throw new Error(
      `宠物识图接口错误 (HTTP ${res.status}${detail ? `：${detail}` : ''})`
    );
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null };
    }>;
  };
  const ch = data.choices?.[0];
  const parsed =
    extractJsonObject(ch?.message?.content || '') ||
    extractJsonObject(ch?.message?.reasoning_content || ch?.message?.reasoning || '');
  if (!parsed) throw new Error('宠物照片识别结果无法解析');

  const speciesRaw = String(parsed.species || 'cat').toLowerCase();
  const type: PetInstance['type'] =
    speciesRaw === 'dog' || speciesRaw === 'turtle' || speciesRaw === 'bird' ? speciesRaw : 'cat';
  const patterns: PetCoatPattern[] = [
    'solid',
    'bicolor',
    'tuxedo',
    'tabby',
    'calico',
    'spotted',
    'pointed',
  ];
  const ears: PetEarShape[] = ['pointy', 'folded', 'floppy', 'long_floppy', 'round'];
  const tails: PetTailStyle[] = ['long', 'fluffy', 'short_bob', 'curled'];
  const builds: PetBodyBuild[] = ['slim', 'normal', 'chubby', 'long_corgi'];

  const primaryColor = cleanColor(parsed.primary_color, type === 'dog' ? '#E7B98A' : '#F5C487');
  const secondaryColor = cleanColor(parsed.secondary_color, '#FFF8F0');
  const accentColor = cleanColor(parsed.accent_color, '#5A4638');
  const eyeColor = cleanColor(parsed.eye_color, '#2A1E36');
  const collarRaw = typeof parsed.collar_color === 'string' ? parsed.collar_color.trim() : '';
  const collarColor = /^#[0-9a-fA-F]{6}$/.test(collarRaw) ? collarRaw.toUpperCase() : undefined;

  let customParts: ProceduralPart[] | undefined;
  if (Array.isArray(parsed.custom_parts) && parsed.custom_parts.length > 0) {
    const clean = sanitizeProceduralParts(parsed.custom_parts, accentColor).slice(0, 4);
    if (clean.length > 0) customParts = clean;
  }

  return {
    id: `pet_${crypto.randomUUID().slice(0, 8)}`,
    type,
    name: (input.nameHint?.trim() || String(parsed.suggested_name || '').trim() || '毛孩子').slice(0, 10),
    color: primaryColor,
    breedZh: String(parsed.breed_zh || (type === 'dog' ? '可爱小狗' : '可爱小猫')).slice(0, 16),
    secondaryColor,
    accentColor,
    eyeColor,
    pattern: patterns.includes(parsed.pattern as PetCoatPattern)
      ? (parsed.pattern as PetCoatPattern)
      : 'bicolor',
    earShape: ears.includes(parsed.ear_shape as PetEarShape)
      ? (parsed.ear_shape as PetEarShape)
      : type === 'dog'
        ? 'floppy'
        : 'pointy',
    tailStyle: tails.includes(parsed.tail_style as PetTailStyle)
      ? (parsed.tail_style as PetTailStyle)
      : 'long',
    bodyBuild: builds.includes(parsed.body_build as PetBodyBuild)
      ? (parsed.body_build as PetBodyBuild)
      : 'normal',
    ...(collarColor ? { collarColor } : {}),
    descriptionZh: String(parsed.description_zh || '1:1 照片复刻').slice(0, 36),
    ...(customParts ? { customParts } : {}),
  };
}
