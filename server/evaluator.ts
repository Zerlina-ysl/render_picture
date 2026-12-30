import {
  CATALOG_KEYS,
  FURNITURE_CATALOG,
  harmonizeToPastelColor,
  type FloorStyle,
  type FurnitureCatalogKey,
  type RoomData,
  type RoomEvalReport,
} from '../shared/types.js';
import { getLatestEvalForRoom, listRoomPhotos, saveEvalLog, saveRoom } from './db.js';
import { resolveAiRequestConfig } from './security.js';
import {
  compileOpenings,
  compileTopologyToFurniture,
  type SemanticFurnitureNode,
  type SemanticOpening,
} from './topologyCompiler.js';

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

/**
 * 0-Token deterministic geometric sanity audit for workstations:
 * Verifies desktop items rest cleanly on top of the desk (not fallen to the floor) and checks overlaps.
 */
export function runGeometryAudit(room: RoomData): {
  geometryScore: number;
  geometryIssues: string[];
} {
  let score = 100;
  const issues: string[] = [];

  // 1. Check floor-level severe overlaps (excluding rugs and tabletop items)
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
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      if (dist < (rA + rB) * 0.75) {
        overlapPairs++;
        if (overlapPairs <= 3) {
          issues.push(`几何自检：「${a.nameZh}」与「${b.nameZh}」存在重叠穿模`);
        }
      }
    }
  }
  score -= Math.min(30, overlapPairs * 10);

  // 2. Verify every desktop item actually rests ON TOP of a support surface
  const surfaces = room.furniture.filter((f) => SURFACE_KEYS.has(f.catalogKey));
  const desktopItems = room.furniture.filter(
    (f) => Boolean(f.onSurfaceId) || DESKTOP_ONLY_KEYS.has(f.catalogKey)
  );
  for (const item of desktopItems) {
    const onAnySurface = surfaces.some((s) => {
      const def = FURNITURE_CATALOG[s.catalogKey];
      const w = def.defaultSize[0] * s.scale * 0.82;
      const d = def.defaultSize[1] * s.scale * 0.82;
      const rotNorm = Math.abs(Math.sin(s.rotation));
      const halfW = (rotNorm > 0.7 ? d : w) / 2;
      const halfD = (rotNorm > 0.7 ? w : d) / 2;
      return (
        Math.abs(item.x - s.x) <= halfW + 0.14 &&
        Math.abs(item.z - s.z) <= halfD + 0.14
      );
    });
    if (!onAnySurface) {
      score -= 25;
      issues.push(`严重几何错误：「${item.nameZh}」未落在书桌台面上，掉到了地板或桌后！`);
    }
  }

  // 3. Check desktop-item vs desktop-item severe crowding
  let deskCrowds = 0;
  for (let i = 0; i < desktopItems.length; i++) {
    for (let j = i + 1; j < desktopItems.length; j++) {
      const a = desktopItems[i];
      const b = desktopItems[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      if (dist < 0.14) {
        deskCrowds++;
        if (deskCrowds <= 2) {
          issues.push(
            `几何自检：桌面物品「${a.nameZh}」与「${b.nameZh}」距离过近（${dist.toFixed(2)}m），疑似重叠`
          );
        }
      }
    }
  }
  score -= Math.min(20, deskCrowds * 8);

  return {
    geometryScore: Math.max(0, Math.min(100, Math.round(score))),
    geometryIssues: issues,
  };
}

const WORKSTATION_JUDGE_PROMPT = `你是一位极其严格、客观、只看真实像素画面的「单图工位照片 → 3D 工位复刻」质量裁判（Blind Visual Render-and-Compare Judge）。
你将看到：
1. 用户的真实工位/桌面照片（原图，可能带有 c0~c4 标尺）；
2. 我们系统生成的 3D 工位 **桌面正面特写截图** 与 **工位周边视角截图**。

【严苛视觉铁律（严禁放水与脑补！）】
1. **只看 3D 截图里肉眼真实可见的物体**！我们刻意不提供任何物品清单文字——如果 3D 截图的桌面上**看不到**原图里的核心物体，或物体掉在桌底/地板上，或被完全遮挡，就必须如实判定缺失与重扣分！
2. **严查假物品/穿模/掉地**：
   - 如果原图桌面上没有外接大显示器（例如只有一台笔记本电脑），而 3D 桌面中间硬画了一台假大显示器或假键盘，**直接重扣 30 分**；
   - 如果桌面物品（水杯、书叠、笔记本、电脑、小电器）掉到了桌子底下的地板上，**直接判 \`fail\`（overall_score < 40）**！
3. **逐列核对桌面核心物品（从左 c0 到右 c4，从后到前）**：
   - 核对原图桌面上的每一件醒目物体（如饮水机/净化器、玻璃杯/马克杯、书叠、摊开的笔记本与笔、笔记本电脑/显示器、台灯、绿植、耳机/音箱等）是否在 3D 桌面上清晰可见、左右顺序与前后位置是否对应、颜色与大体造型是否一眼可辨；
   - **纯工位模式边界**：本产品只渲染工位桌台、桌面物品和宠物角，**严禁**因为原图边缘露出的床铺/枕头/衣柜没有画而扣分！
4. **允许合理的低模微缩简化**：不必苛求文字印刷、细电线或照片级材质，但**桌面物品存在性、左右/前后排布、大致几何比例和主色调**必须高度贴合原图。

请严格给出客观打分（0~100分）：
- \`item_recall_score\`（0~100）：原图桌面核心物品在 3D 截图中肉眼清晰可见的比例；
- \`position_score\`（0~100）：这些可见物品的左右顺序、前后纵深、是否稳稳落在桌面上的准确度；
- \`overall_score\`（0~100）：用户一眼对比原图和 3D 截图时，觉得「这就是我的工位」的真实还原度；
- \`verdict\`：\`"pass"\`（≥75分）、\`"needs_fix"\`（50~74分）、\`"fail"\`（<50分）；
- \`issues\`：3~6 条最具体、基于你肉眼在 3D 截图中看到的真实偏差指摘；
- \`summary\`：一句 25 字以内的犀利客观总评。

请只返回合法 JSON：
{
  "item_recall_score": 0,
  "position_score": 0,
  "overall_score": 0,
  "verdict": "needs_fix",
  "summary": "一句客观总评",
  "issues": ["具体偏差1", "具体偏差2"]
}`;

const WORKSTATION_REFINE_PROMPT = `你是一位极其细致的「单图工位照片 → 3D 微缩工位」精修师。
上一版 3D 工位经过【原图 vs 3D 特写截图】视觉自检后，裁判指出了若干偏差（\`issues\`）。
请你对照【用户真实工位原图】与【偏差清单】，逐条修正并输出一份更精准的完整工位拓扑 JSON！

【精修铁律】
1. **桌面物品逐个对齐（最重要）**：
   - 主书桌用 \`id: "desk1", catalog_key: "computer_desk", placement: "wall", wall: "north", wall_position: "center", facing: "south"\`（渲染器在有桌面物品时会自动隐藏默认假显示器，提供干净纯桌面！）；
   - 照片桌面上**每一件核心物体**都用 \`placement: "on_top_of", target_id: "desk1"\`，并且**必须显式填准**：
     - \`wall_position\`：严格按原图从左到右 \`"left" | "center-left" | "center" | "center-right" | "right"\`（对应 \`c0~c4\`）；
     - \`depth_zone\`：严格按原图靠墙远处=\`"back"\`、中部=\`"center"\`、靠近镜头下方=\`"front"\`；
     - \`rotation_deg\`：按真实倾斜角度填 \`-25 ~ +25\`；
   - 对于 \`custom_prop\`（如桌面饮水机/净化器、红白封面书叠、摊开的网格笔记本与蓝笔等），请输出 **4~10 个高辨识度 \`custom_parts\`**（支持 \`0.01m\` 级精细厚度、表盘/旋钮/书封/笔身等核心配色特征）。
2. **纯工位模式严禁画床**：绝对不要生成床（\`bed\`）、衣柜、沙发或卧室家具，即使原图边缘露出了床也不要画；桌面外只需保留椅子（\`chair\`）、脚下地毯（\`rug\`）和宠物小窝（\`pet_bed\`）。
3. **可选 catalog_key 白名单**：${CATALOG_KEYS.join(', ')}

请严格只返回合法 JSON：
{
  "fix_notes": ["本次修复1", "本次修复2"],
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
      "color": "#F2F0EB"
    }
  ]
}`;

function extractJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const s = candidate.indexOf('{');
  const e = candidate.lastIndexOf('}');
  if (s === -1 || e <= s) return null;
  try {
    return JSON.parse(candidate.slice(s, e + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  tag: string
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      lastErr = err;
      console.warn(
        `[${tag}] network error on attempt ${attempt}/2: ${err instanceof Error ? err.message : String(err)}`
      );
      if (attempt < 2) await new Promise((r) => setTimeout(r, 900));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function evaluateRoomRenderAndCompare(input: {
  room: RoomData;
  userId: string;
  renderSnapshots: Array<{ label: string; dataUrl: string }>;
  customApi?: { baseUrl?: string; apiKey?: string; model?: string };
}): Promise<RoomEvalReport> {
  const { geometryScore, geometryIssues } = runGeometryAudit(input.room);
  const sourcePhotos = listRoomPhotos(input.room.id);

  const { baseUrl, apiKey, model } = await resolveAiRequestConfig(input.customApi);

  if (!apiKey || sourcePhotos.length === 0 || input.renderSnapshots.length === 0) {
    const missingNote =
      sourcePhotos.length === 0
        ? '该工位未存档原图；请重新上传工位照片生成一次即可开启视觉盲审对比。'
        : !apiKey
          ? '未检测到视觉 API Key，仅完成 0 Token 本地几何健康自检。'
          : '未获取到 3D 渲染截图，仅完成本地几何自检。';

    return saveEvalLog({
      roomId: input.room.id,
      userId: input.userId,
      model: 'geometry-only',
      geometryScore,
      itemRecallScore: null,
      positionScore: null,
      overallScore: 0,
      verdict: 'needs_fix',
      issues: [missingNote, ...geometryIssues],
      summary: `未进行原图对比（仅本地几何自检 ${geometryScore} 分）`,
      renderSnapshots: input.renderSnapshots,
    });
  }

  const srcSlice = sourcePhotos.slice(0, 1);
  const snapSlice = input.renderSnapshots.slice(0, 2);

  // Blind visual judge: NEVER leak furniture names list so VLM evaluates real rendered pixels only.
  const contentParts: Array<
    { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
  > = [
    {
      type: 'text',
      text: `下面先给出【用户真实工位原图】，再给出 ${snapSlice.length} 张【3D 工位渲染截图】。请你**完全依据你肉眼在 3D 截图中实际看到的画面**打分：逐一检查原图桌面从左到右、从后到前的每一件主要物品是否真的出现在 3D 桌面上、造型和颜色是否可辨、有没有掉到地板上、有没有多余假显示器。${
        geometryIssues.length > 0
          ? `\n（附：程序几何自检已发现以下硬错误：${geometryIssues.join('；')}）`
          : ''
      }`,
    },
    { type: 'text', text: '【原图 · 用户工位照片】' },
    { type: 'image_url', image_url: { url: srcSlice[0].dataUrl } },
    ...snapSlice.flatMap((s, i) => [
      { type: 'text' as const, text: `【3D图${i + 1} · ${s.label}】` },
      { type: 'image_url' as const, image_url: { url: s.dataUrl } },
    ]),
  ];

  const endpoint = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (baseUrl.includes('opencode.ai')) {
    headers['x-opencode-session'] = `pixelhome-${input.userId}-eval`;
  }

  console.log(
    `[AI Eval] running Workstation Blind Render-and-Compare judge (1 src vs ${snapSlice.length} 3D views)...`
  );

  const isReasoningModel = /deepseek|o1|o3|r1/i.test(model);
  const reqBody: Record<string, unknown> = {
    model,
    temperature: 0.15,
    max_tokens: 16384,
    messages: [
      { role: 'system', content: WORKSTATION_JUDGE_PROMPT },
      { role: 'user', content: contentParts },
    ],
  };
  if (isReasoningModel) reqBody.reasoning_effort = 'low';

  const res = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(reqBody),
    },
    120000,
    'AI Eval'
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn(`[AI Eval] upstream HTTP ${res.status}: ${errText.slice(0, 240)}`);
    throw new Error(`视觉自检裁判调用失败 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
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
  console.log(
    `[AI Eval] finish=${choice?.finish_reason} contentLen=${rawContent.length} reasoningLen=${rawReasoning.length}`
  );

  const parsed = extractJson(rawContent) || extractJson(rawReasoning);
  if (!parsed) {
    throw new Error(`视觉自检裁判返回无法解析为 JSON：${(rawContent || rawReasoning).slice(0, 180)}`);
  }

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
  if (geometryScore <= 75) {
    overallScore = Math.min(overallScore, Math.max(25, geometryScore - 15));
  }
  const verdict: 'pass' | 'needs_fix' | 'fail' =
    overallScore >= 75 ? 'pass' : overallScore >= 50 ? 'needs_fix' : 'fail';
  const judgeIssues = Array.isArray(parsed.issues)
    ? parsed.issues.map((s) => String(s)).slice(0, 6)
    : [];
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : `综合相似度 ${overallScore} 分（认物 ${itemRecallScore} / 方位 ${positionScore}）`;

  return saveEvalLog({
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

export async function refineRoomFromEvaluation(input: {
  room: RoomData;
  userId: string;
  customApi?: { baseUrl?: string; apiKey?: string; model?: string };
}): Promise<{ room: RoomData; fixNotes: string[] }> {
  const sourcePhotos = listRoomPhotos(input.room.id);
  if (sourcePhotos.length === 0) {
    throw new Error('该工位未存档原图，无法对照原图执行自动修复，请重新上传照片生成一次。');
  }

  const latestEval = getLatestEvalForRoom(input.room.id);
  const issues =
    latestEval && latestEval.issues.length > 0
      ? latestEval.issues
      : ['请对照原图核对桌面物品的齐全度、左右与前后位置及造型辨识度'];

  const { baseUrl, apiKey, model } = await resolveAiRequestConfig(input.customApi);

  if (!apiKey) {
    throw new Error('未检测到视觉 API Key，无法执行自动修复。');
  }

  const endpoint = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (baseUrl.includes('opencode.ai')) {
    headers['x-opencode-session'] = `pixelhome-${input.userId}-refine`;
  }

  console.log(
    `[AI Refine] refining workstation ${input.room.id} based on ${issues.length} issues...`
  );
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
            text: `【视觉自检指出的偏差清单（请逐条修正）】\n${issues.map((it, i) => `${i + 1}. ${it}`).join('\n')}\n\n【上一版工位 JSON】\n${currentRaw.slice(0, 4500)}\n\n请对照下方用户真实工位原图，输出修正后的完整纯工位 JSON（严禁生成床或卧室家具，确保每个桌面物体都有准确的 wall_position、depth_zone 和精细的 custom_parts）：`,
          },
          { type: 'image_url', image_url: { url: sourcePhotos[0].dataUrl } },
        ],
      },
    ],
  };
  if (isReasoningModel) reqBody.reasoning_effort = 'low';

  const res = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(reqBody),
    },
    180000,
    'AI Refine'
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn(`[AI Refine] upstream HTTP ${res.status}: ${errText.slice(0, 240)}`);
    throw new Error(`自动修复模型调用失败 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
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
  const parsed = (extractJson(rawContent) || extractJson(rawReasoning)) as {
    fix_notes?: string[];
    wall_color?: string;
    floor_style?: FloorStyle;
    windows?: SemanticOpening[];
    doors?: SemanticOpening[];
    furniture?: SemanticFurnitureNode[];
  } | null;

  if (!parsed || !Array.isArray(parsed.furniture) || parsed.furniture.length === 0) {
    throw new Error(`工位自动修复返回无法解析：${(rawContent || rawReasoning).slice(0, 180)}`);
  }

  const blockedKeys = new Set(['bed', 'wardrobe', 'vanity', 'tv_stand', 'sofa']);
  const blockedRefineIds = new Set(
    parsed.furniture
      .filter((n) => n?.catalog_key && blockedKeys.has(n.catalog_key))
      .map((n) => n.id)
      .filter(Boolean)
  );
  const cleanedRefine = parsed.furniture.filter(
    (n) =>
      n &&
      (!n.catalog_key || !blockedKeys.has(n.catalog_key)) &&
      (!n.target_id || !blockedRefineIds.has(n.target_id))
  );
  const solved = compileTopologyToFurniture(
    cleanedRefine,
    input.room.width,
    input.room.depth
  );
  if (solved.length === 0) {
    throw new Error('自动修复编译后无有效工位物品，已保留原工位。');
  }

  const floorOptions: FloorStyle[] = [
    'cream_wood',
    'honey_wood',
    'lavender_tile',
    'blush_carpet',
  ];
  const floorStyle: FloorStyle = floorOptions.includes(parsed.floor_style as FloorStyle)
    ? (parsed.floor_style as FloorStyle)
    : input.room.floorStyle;
  const fixNotes = Array.isArray(parsed.fix_notes)
    ? parsed.fix_notes.map((s) => String(s)).slice(0, 6)
    : ['已对照原图修正桌面物品位置与造型细节'];

  const updatedRoom: RoomData = {
    ...input.room,
    wallColor: parsed.wall_color
      ? harmonizeToPastelColor(parsed.wall_color, input.room.wallColor)
      : input.room.wallColor,
    floorStyle,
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
  const saved = saveRoom(updatedRoom);
  return { room: saved, fixNotes };
}
