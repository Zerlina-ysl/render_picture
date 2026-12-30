import crypto from 'node:crypto';
import {
  CATALOG_KEYS,
  FURNITURE_CATALOG,
  harmonizeToPastelColor,
  PASTEL_PALETTE,
  type FloorStyle,
  type FurnitureInstance,
  type RoomData,
} from '../shared/types.js';
import { getAiCache, setAiCache } from './db.js';
import { solveRoomLayout } from './layoutSolver.js';
import { resolveAiRequestConfig } from './security.js';
import {
  compileOpenings,
  compileTopologyToFurniture,
  type SemanticFurnitureNode,
  type SemanticOpening,
} from './topologyCompiler.js';

export interface AnalyzeRoomInput {
  userId: string;
  images: string[];
  forceRefresh?: boolean;
  roomNameHint?: string;
  artStyleHint?: 'pastel_clay' | 'cozy_wood';
  dominantColors?: string[];
  customApi?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  };
}

export interface AnalyzeResult {
  room: RoomData;
  usedAi: boolean;
  providerNote: string;
  modelUsed: string;
}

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
     - \`depth_zone\`：严格按前后纵深填 \`"back" | "center" | "front"\`（例如：水杯/摊开的笔记本通常在 \`"front"\`，饮水机/净化器/书叠/显示器通常在 \`"back"\` 或 \`"center"\`）！
     - \`rotation_deg\`：若物品斜放（如右侧笔记本电脑微微朝内侧，或笔记本斜放），可填 \`-25 ~ +25\` 度。
   - **不要漏掉任何高辨识度桌面物件**：外接显示器（\`monitor\`）、笔记本电脑（\`laptop\`）、水杯/玻璃杯/马克杯（\`mug\`）、音箱（\`speaker\`）、耳机（\`headphones\`）、台灯（\`table_lamp\`）、绿植（\`plant\`）、玩偶/手办（\`plushie\`）；以及所有白名单外的特色桌面小物（如**桌面饮水机/净化器、红白封面书叠、摊开的网格笔记本与笔、桌面支架、充电头与线缆**等），全部用 \`catalog_key: "custom_prop"\` + **精细的 \`custom_parts\` 3D 积木蓝图**还原！
   - **颜色务必贴近照片真实主色**（白色书桌就是 \`#F2F0EB\`，黑色笔记本就是 \`#25272E\`，红白书封就是 \`#B83B3B\` + \`#F5F0E6\`，浅蓝笔就是 \`#5EAEE0\`），严禁随意改成紫色/粉色。
2. **只渲染工位与宠物角，严禁生成床和卧室家具！**：
   - **绝对不要输出床（\`bed\`）、衣柜（\`wardrobe\`）、梳妆台（\`vanity\`）、电视柜（\`tv_stand\`）或沙发（\`sofa\`）**——即使照片边缘露出了床的一角也忽略不画！
   - 主书桌（\`computer_desk\`，渲染器会在你摆放桌面物品时自动隐藏默认假显示器，提供干净纯桌面！）放北墙（\`north\`）\`center\`，椅子（\`chair\`）放 \`in_front_of\` 书桌；
   - 桌面之外最多只配 2 件工位氛围件：一块工位脚下的地毯（\`rug\`）和 1 个宠物小窝（\`pet_bed\`，供小猫/小狗/小乌龟/小鸟陪伴），让整个画面干净聚焦在工位和宠物上！

【4面墙坐标系约定】
- 照片正面看到的主墙（书桌靠着的墙）设为 **北墙 ("north")**；
- 面向北墙站立时：身后是 **南墙 ("south")**，左手边是 **西墙 ("west")**，右手边是 **东墙 ("east")**；
- 每面墙的横向位置 \`position\` / \`wall_position\`（正视该墙从左到右）：\`"left" | "center-left" | "center" | "center-right" | "right"\`。

【家具摆放关系 placement（5选1）】
1. \`"wall"\`：靠墙摆放，填 \`wall\`、\`wall_position\` 和 \`facing\`（\`"north" | "south" | "east" | "west"\`）。
2. \`"in_front_of"\`：摆在另一件家具正前方（如椅子在书桌前），填 \`target_id\`；
3. \`"beside"\`：紧挨另一件家具侧面（如落地灯在桌边），填 \`target_id\` 和 \`side\`（\`"left"\` 或 \`"right"\`）；
4. \`"on_top_of"\`：放在书桌台面上，**必须填 \`target_id\`、\`wall_position\`（对应 c0~c4）、\`depth_zone\`（\`back|center|front\`）**；
5. \`"center"\`：铺在工位中央地面（如地毯）。
注意：被 \`target_id\` 引用的大件家具必须先写在前面并起简短 \`id\`（如 \`"desk1"\`）。

【可选 catalog_key 白名单】
${CATALOG_KEYS.join(', ')}
（重要：对于 \`custom_prop\`，请直接输出 **4~10 个 \`custom_parts\` 3D 积木块**（\`box | cylinder | sphere\`，单位米，\`y=0\` 为接触桌面的底面，支持细小细节如 \`0.012m\` 厚的书本/笔记本/钢笔/旋钮/屏幕），让 3D 模型一眼就能认出原图物品的特征！）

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

function extractJsonObject(text: string): RawAiRoomJson | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;

  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as RawAiRoomJson;
  } catch {
    return null;
  }
}

function normalizeAiRoom(
  raw: RawAiRoomJson,
  userId: string,
  hintName?: string,
  artStyle: 'pastel_clay' | 'cozy_wood' = 'cozy_wood'
): RoomData {
  const width = Math.max(5.4, Math.min(6.6, Number(raw.width) || 5.6));
  const depth = Math.max(5.4, Math.min(6.6, Number(raw.depth) || 5.6));
  const floorOptions: FloorStyle[] = [
    'cream_wood',
    'honey_wood',
    'lavender_tile',
    'blush_carpet',
  ];
  const floorStyle: FloorStyle = floorOptions.includes(raw.floor_style as FloorStyle)
    ? (raw.floor_style as FloorStyle)
    : 'cream_wood';

  const wallColor = harmonizeToPastelColor(raw.wall_color || '#F2EFEA', '#F2EFEA');
  const rawList = Array.isArray(raw.furniture) ? raw.furniture : [];
  // Pure workstation mode: strip beds and bedroom-only items (and any items mounted on them)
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
  const solved = compileTopologyToFurniture(workstationOnly, width, depth);

  if (solved.length === 0) {
    throw new Error('AI 未从照片中识别出工位物品，请换一张光线清晰、正对桌面的工位照片重试。');
  }

  const now = new Date().toISOString();
  const windows = compileOpenings(raw.windows, 1.55, 2.6);
  const doors = compileOpenings(raw.doors, 0.92, 1.15);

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
    windows,
    doors,
    furniture: solved,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Clean default workstation template when a user wants to preview without uploading a photo yet.
 */
export function buildDefaultWorkstationRoom(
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
      story: '宽敞明亮的专属工位主桌面。',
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
      story: '坐上去就能快速进入心流状态。',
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
      story: '正在实时同步你的工作状态。',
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
      story: '手边冒着热气的拿铁。',
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'table_lamp',
      nameZh: '暖光护眼台灯',
      x: -0.5,
      z: -2.48,
      rotation: 0,
      scale: 0.9,
      color: '#FCE3EC',
      accentColor: '#FFF3C4',
      isLit: true,
      onSurfaceId: deskId,
      rarity: 'common',
      story: '夜晚加班时陪你亮着温柔的暖光。',
    },
    {
      id: `f_${crypto.randomUUID().slice(0, 6)}`,
      catalogKey: 'plant',
      nameZh: '桌面小绿植',
      x: 0.52,
      z: -2.44,
      rotation: 0,
      scale: 0.72,
      color: '#9ED6B2',
      accentColor: '#F3D2B3',
      onSurfaceId: deskId,
      rarity: 'common',
      story: '看代码累了就看看这抹治愈绿。',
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
      story: '小猫小狗窝在这里陪你上班。',
    },
  ];

  const solved = solveRoomLayout(rawItems, 5.6, 5.6);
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
    furniture: solved,
    createdAt: now,
    updatedAt: now,
    sourceNote: '示例工位模板',
  };
}

/**
 * Re-compiles a previously cached raw AI JSON string using the latest desktop layout compiler (0 tokens).
 */
export function recompileRoomFromRawJson(
  existingRoom: RoomData,
  rawJsonStr: string
): RoomData {
  const parsed = extractJsonObject(rawJsonStr);
  if (!parsed) {
    throw new Error('缓存的 AI JSON 无法解析，请重新上传工位照片识图');
  }
  const rebuilt = normalizeAiRoom(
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
    sourceNote: `${existingRoom.sourceNote || 'AI 识图工位'}（已用最新渲染逻辑 0 Token 重排）`,
  };
}

export async function analyzeRoomPhotos(input: AnalyzeRoomInput): Promise<AnalyzeResult> {
  const { baseUrl, apiKey, model } = await resolveAiRequestConfig(input.customApi);
  const artStyle = input.artStyleHint || 'cozy_wood';

  if (input.images.length === 0) {
    const presetRoom = buildDefaultWorkstationRoom(
      input.userId,
      input.roomNameHint || '暖木治愈工位',
      input.dominantColors,
      artStyle
    );
    return {
      room: presetRoom,
      usedAi: false,
      modelUsed: 'preset-demo',
      providerNote: '已生成示例工位模板',
    };
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        images: input.images.slice(0, 1),
        promptHash: crypto.createHash('md5').update(SYSTEM_PROMPT).digest('hex'),
      })
    )
    .digest('hex');

  if (!input.forceRefresh) {
    const cached = getAiCache(cacheKey);
    if (cached) {
      const parsedCached =
        extractJsonObject(cached.rawContent) || extractJsonObject(cached.rawReasoning);
      if (parsedCached) {
        const room = normalizeAiRoom(
          parsedCached,
          input.userId,
          input.roomNameHint,
          artStyle
        );
        room.sourceNote = `命中本地识图缓存（${cached.model} · 0 Token · 已按最新逻辑渲染）`;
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

  const userContent: Array<
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
  > = [
    {
      type: 'text',
      text: `请仔细观察这张真实工位/桌面照片，按从左到右（c0~c4）、从后到前（back/center/front）精准还原桌面上的每一件物品与真实配色，不要生成床或卧室家具。${
        input.roomNameHint ? ` 用户希望工位名叫「${input.roomNameHint}」。` : ''
      }`,
    },
    { type: 'image_url', image_url: { url: input.images[0] } },
  ];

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
      { role: 'user', content: userContent },
    ],
  };
  if (isReasoningModel) {
    reqBody.reasoning_effort = 'low';
  }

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
    console.warn('[AI Vision] request failed:', err instanceof Error ? err.message : String(err));
    throw new Error('无法连接到视觉模型接口，请检查网络或服务商配置');
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    console.warn(`[AI Vision] upstream HTTP ${response.status} (model=${model}): ${errText.slice(0, 300)}`);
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
  const rawReasoning =
    choice?.message?.reasoning_content || choice?.message?.reasoning || '';

  console.log(
    `[AI Vision] model=${model} finish=${choice?.finish_reason} contentLen=${rawContent.length} reasoningLen=${rawReasoning.length}`
  );

  const parsed = extractJsonObject(rawContent) || extractJsonObject(rawReasoning);
  if (!parsed) {
    const snippet = (rawContent || rawReasoning || JSON.stringify(data)).slice(0, 220);
    throw new Error(
      `模型 (${model}) 返回内容无法解析为合法工位 JSON (finish=${choice?.finish_reason || 'unknown'})。输出片段：${snippet}`
    );
  }

  setAiCache(cacheKey, model, rawContent, rawReasoning);

  const room = normalizeAiRoom(parsed, input.userId, input.roomNameHint, artStyle);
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
