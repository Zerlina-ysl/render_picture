import crypto from 'node:crypto';
import {
  harmonizeToPastelColor,
  type PetBodyBuild,
  type PetCoatPattern,
  type PetEarShape,
  type PetInstance,
  type PetTailStyle,
  type ProceduralPart,
} from '../shared/types.js';
import { sanitizeProceduralParts } from './topologyCompiler.js';
import { resolveAiRequestConfig } from './security.js';

export interface AnalyzePetInput {
  userId: string;
  image: string;
  nameHint?: string;
  customApi?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  };
}

const PET_VISION_PROMPT = `你是一位极其细致的 3D 萌宠建模师。用户会上传 **1 张真实小猫/小狗/小乌龟/小鸟照片**，请你 1:1 提取这只宠物的品种、毛色分布、花纹图案、耳朵形状、尾巴形态、体型胖瘦、眼睛颜色和佩戴项圈，输出精准的 3D 特征 JSON。

【1:1 真实还原铁律】
1. **颜色严禁乱改**：黑猫就是 \`#2B2B30\`，奶牛猫主色 \`#F7F5F2\` 配 \`#26262B\` 斑块，橘猫就是 \`#E89D54\` 配白肚 \`#FFF8EE\`，银渐层是 \`#D8DADC\` 配灰尖 \`#7A7E86\`，布偶猫是 \`#F7F3EC\` 配重点色 \`#5A4638\` 和蓝眼睛 \`#63A8E8\`，柯基是 \`#DE9B58\` 配白胸 \`#FFF9F2\` + \`body_build: "long_corgi"\` + \`tail_style: "short_bob"\`！
2. **花纹 pattern（7选1）**：
   - \`"solid"\`：纯色（纯白/纯黑/纯金毛）
   - \`"bicolor"\`：双色/白手套白肚皮（橘白、灰白、柯基、边牧）
   - \`"tuxedo"\`：燕尾服/奶牛（深色背+白胸白嘴白爪）
   - \`"tabby"\`：狸花/虎斑/橘斑（背上与额头带深色条纹）
   - \`"calico"\`：三花/玳瑁（白底配橘+黑/深棕三色斑块）
   - \`"spotted"\`：点状/奶牛斑块（斑点狗、奶牛猫）
   - \`"pointed"\`：重点色（布偶、暹罗：浅色身+深色脸罩/耳朵/爪尖/尾巴）
3. **耳朵 ear_shape（5选1）**：\`"pointy"\`（立尖耳：猫/柯基/柴犬/哈士奇）、\`"folded"\`（折耳猫）、\`"floppy"\`（垂耳：金毛/拉布拉多/泰迪）、\`"long_floppy"\`（长垂耳：比格/腊肠/可卡）、\`"round"\`（圆小耳）
4. **尾巴 tail_style（4选1）**：\`"long"\`（长细尾）、\`"fluffy"\`（蓬松大尾巴：布偶/金毛/萨摩耶）、\`"short_bob"\`（短球尾：柯基/英短短尾）、\`"curled"\`（卷尾：柴犬/博美/巴哥）
5. **体型 body_build（4选1）**：\`"slim"\`（苗条）、\`"normal"\`（标准）、\`"chubby"\`（圆润大胖橘/英短）、\`"long_corgi"\`（长身短腿柯基/腊肠）
6. **专属特征件 custom_parts（可选 0~4 个）**：如果宠物有极具辨识度的独特特征（如额头刘海八字斑、红围巾、蝴蝶结、独眼黑斑），可附 1~4 个微小 \`box|sphere|cylinder\` 块（相对宠物本地原点，宠物头中心约在 \`[0, 0.19, 0.11]\`，单位米，尺寸 \`0.02~0.08\`）。

请严格只返回合法 JSON（不要 Markdown 解释）：
{
  "species": "<cat|dog|turtle|bird>",
  "breed_zh": "<具体品种如：橘白中华田园猫 / 重点色布偶猫 / 三花猫 / 威尔士柯基 / 金毛寻回犬>",
  "suggested_name": "<2~4字可爱昵称>",
  "primary_color": "<#HEX真实主毛色/壳色>",
  "secondary_color": "<#HEX腹部/白手套/胸毛副色>",
  "accent_color": "<#HEX花纹/斑块/耳尖/重点色>",
  "eye_color": "<#HEX真实瞳色如 #2A1E36 / #5BA4E6 / #D49A38 / #589962>",
  "pattern": "<solid|bicolor|tuxedo|tabby|calico|spotted|pointed>",
  "ear_shape": "<pointy|folded|floppy|long_floppy|round>",
  "tail_style": "<long|fluffy|short_bob|curled>",
  "body_build": "<slim|normal|chubby|long_corgi>",
  "collar_color": "<可选：若戴了项圈填 #HEX，否则留空字符串>",
  "description_zh": "<一句18字以内的真实外貌特征总结>",
  "custom_parts": []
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

function cleanColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  return harmonizeToPastelColor(s, fallback);
}

export async function analyzePetPhoto(input: AnalyzePetInput): Promise<PetInstance> {
  const { baseUrl, apiKey, model } = await resolveAiRequestConfig(input.customApi);

  if (!apiKey) {
    throw new Error('未配置视觉模型 API Key，请先配置 API Key 后再拍照复刻宠物。');
  }

  const endpoint = `${baseUrl}/chat/completions`;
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
          {
            type: 'text',
            text: '请仔细观察照片中的这只宠物，1:1 提取它的真实品种、主色、副色、斑纹花色、耳朵形状、尾巴、体型、眼睛颜色和项圈，输出标准 JSON。',
          },
          { type: 'image_url', image_url: { url: input.image } },
        ],
      },
    ],
  };
  if (isReasoningModel) reqBody.reasoning_effort = 'low';

  console.log(`[AI Pet] analyzing pet photo with ${model}...`);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify(reqBody),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn(`[AI Pet] upstream HTTP ${res.status}: ${errText.slice(0, 240)}`);
    throw new Error(`宠物识图接口错误 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        reasoning_content?: string | null;
        reasoning?: string | null;
      };
    }>;
  };
  const ch = data.choices?.[0];
  const rawContent = ch?.message?.content || '';
  const rawReasoning = ch?.message?.reasoning_content || ch?.message?.reasoning || '';
  const parsed = extractJson(rawContent) || extractJson(rawReasoning);
  if (!parsed) {
    throw new Error(`宠物照片识别结果无法解析：${(rawContent || rawReasoning).slice(0, 160)}`);
  }

  const speciesRaw = String(parsed.species || 'cat').toLowerCase();
  const type: PetInstance['type'] =
    speciesRaw === 'dog' || speciesRaw === 'turtle' || speciesRaw === 'bird'
      ? speciesRaw
      : 'cat';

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

  const pattern: PetCoatPattern = patterns.includes(parsed.pattern as PetCoatPattern)
    ? (parsed.pattern as PetCoatPattern)
    : 'bicolor';
  const earShape: PetEarShape = ears.includes(parsed.ear_shape as PetEarShape)
    ? (parsed.ear_shape as PetEarShape)
    : type === 'dog'
      ? 'floppy'
      : 'pointy';
  const tailStyle: PetTailStyle = tails.includes(parsed.tail_style as PetTailStyle)
    ? (parsed.tail_style as PetTailStyle)
    : 'long';
  const bodyBuild: PetBodyBuild = builds.includes(parsed.body_build as PetBodyBuild)
    ? (parsed.body_build as PetBodyBuild)
    : 'normal';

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

  const name =
    (input.nameHint?.trim() || String(parsed.suggested_name || '').trim() || '毛孩子').slice(0, 10);
  const breedZh = String(parsed.breed_zh || (type === 'dog' ? '可爱小狗' : '可爱小猫')).slice(0, 16);
  const descriptionZh = String(parsed.description_zh || `${breedZh} · 1:1 照片复刻`).slice(0, 36);

  return {
    id: `pet_${crypto.randomUUID().slice(0, 8)}`,
    type,
    name,
    color: primaryColor,
    breedZh,
    secondaryColor,
    accentColor,
    eyeColor,
    pattern,
    earShape,
    tailStyle,
    bodyBuild,
    ...(collarColor ? { collarColor } : {}),
    descriptionZh,
    ...(customParts ? { customParts } : {}),
  };
}
