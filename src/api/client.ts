import type {
  ActivityType,
  AnalyzeRoomResponse,
  AvatarConfig,
  BootstrapResponse,
  CollectionItem,
  PetInstance,
  PublicEmbedResponse,
  RoomData,
  RoomEvalReport,
  StudyRoomData,
  UserProfile,
} from '../../shared/types';

function getHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
  };
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // ignore non-json error body
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function fetchPublicEmbed(embedId: string): Promise<PublicEmbedResponse> {
  const res = await fetch(`/api/public/embed/${encodeURIComponent(embedId)}`, {
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '加载公开工位失败'));
  return (await res.json()) as PublicEmbedResponse;
}

export async function fetchBootstrap(): Promise<BootstrapResponse> {
  const res = await fetch('/api/bootstrap', {
    headers: getHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '加载小屋档案失败'));
  return (await res.json()) as BootstrapResponse;
}

export async function recoverByPasscode(passcode: string): Promise<BootstrapResponse> {
  const res = await fetch('/api/passcode/recover', {
    method: 'POST',
    headers: getHeaders(),
    credentials: 'same-origin',
    body: JSON.stringify({ passcode }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '通行码无效'));
  return (await res.json()) as BootstrapResponse;
}

export async function rotateReportTokenApi(): Promise<UserProfile> {
  const res = await fetch('/api/user/rotate-report-token', {
    method: 'POST',
    headers: getHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '重置上报 Token 失败'));
  const data = (await res.json()) as { user: UserProfile };
  return data.user;
}

export async function rotatePasscodeApi(): Promise<UserProfile> {
  const res = await fetch('/api/user/rotate-passcode', {
    method: 'POST',
    headers: getHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '刷新恢复通行码失败'));
  const data = (await res.json()) as { user: UserProfile };
  return data.user;
}

export async function saveUserAvatar(avatar: AvatarConfig): Promise<UserProfile> {
  const res = await fetch('/api/user/avatar', {
    method: 'PUT',
    headers: getHeaders(),
    body: JSON.stringify(avatar),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '保存小人外观失败'));
  const data = (await res.json()) as { user: UserProfile };
  return data.user;
}

export async function analyzePhotosApi(payload: {
  images: string[];
  roomNameHint?: string;
  artStyleHint?: 'pastel_clay' | 'cozy_wood';
  dominantColors?: string[];
  forceRefresh?: boolean;
  customApi?: { baseUrl?: string; apiKey?: string; model?: string };
}): Promise<AnalyzeRoomResponse> {
  const res = await fetch('/api/rooms/analyze', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '生成工位失败'));
  return (await res.json()) as AnalyzeRoomResponse;
}

export async function recompileRoomApi(roomId: string): Promise<{ room: RoomData }> {
  const res = await fetch(`/api/rooms/${roomId}/recompile`, {
    method: 'POST',
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '重新排布工位失败'));
  return (await res.json()) as { room: RoomData };
}

export async function fetchRoomEvaluationApi(
  roomId: string
): Promise<{ report: RoomEvalReport | null }> {
  const res = await fetch(`/api/rooms/${roomId}/evaluation`, { headers: getHeaders() });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '读取自检报告失败'));
  return (await res.json()) as { report: RoomEvalReport | null };
}

export async function evaluateRoomApi(
  roomId: string,
  payload: {
    renderSnapshots: Array<{ label: string; dataUrl: string }>;
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  }
): Promise<{ report: RoomEvalReport }> {
  const res = await fetch(`/api/rooms/${roomId}/evaluate`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '运行自检对比失败'));
  return (await res.json()) as { report: RoomEvalReport };
}

export async function refineRoomApi(
  roomId: string,
  payload: {
    customApi?: { baseUrl?: string; apiKey?: string; model?: string };
  }
): Promise<{ room: RoomData; fixNotes: string[] }> {
  const res = await fetch(`/api/rooms/${roomId}/refine`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '按自检报告自动修复失败'));
  return (await res.json()) as { room: RoomData; fixNotes: string[] };
}

export async function updateRoomApi(
  roomId: string,
  patch: Partial<RoomData>
): Promise<{ room: RoomData; collection: CollectionItem[] }> {
  const res = await fetch(`/api/rooms/${roomId}`, {
    method: 'PUT',
    headers: getHeaders(),
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '保存房间修改失败'));
  return (await res.json()) as { room: RoomData; collection: CollectionItem[] };
}

export async function deleteRoomApi(roomId: string): Promise<{ rooms: RoomData[] }> {
  const res = await fetch(`/api/rooms/${roomId}`, {
    method: 'DELETE',
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '删除房间失败'));
  return (await res.json()) as { rooms: RoomData[] };
}

export async function analyzePetPhotoApi(payload: {
  image: string;
  nameHint?: string;
  customApi?: { baseUrl?: string; apiKey?: string; model?: string };
}): Promise<{ pet: PetInstance }> {
  const res = await fetch('/api/pets/analyze', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '宠物照片识别失败'));
  return (await res.json()) as { pet: PetInstance };
}

export async function createStudyRoomApi(payload: {
  name?: string;
  roomId?: string;
}): Promise<{ studyRoom: StudyRoomData }> {
  const res = await fetch('/api/study-rooms/create', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '创建自习室失败'));
  return (await res.json()) as { studyRoom: StudyRoomData };
}

export async function joinStudyRoomApi(payload: {
  code: string;
  roomId?: string;
}): Promise<{ studyRoom: StudyRoomData }> {
  const res = await fetch('/api/study-rooms/join', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '加入自习室失败'));
  return (await res.json()) as { studyRoom: StudyRoomData };
}

export async function leaveStudyRoomApi(code: string): Promise<void> {
  await fetch(`/api/study-rooms/${encodeURIComponent(code)}/leave`, {
    method: 'POST',
    headers: getHeaders(),
    credentials: 'same-origin',
  });
}

export async function kickStudyMemberApi(
  code: string,
  targetUserId: string
): Promise<{ studyRoom: StudyRoomData }> {
  const res = await fetch(`/api/study-rooms/${encodeURIComponent(code)}/kick`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ targetUserId }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '移出成员失败'));
  return (await res.json()) as { studyRoom: StudyRoomData };
}

export async function fetchStudyRoomApi(code: string): Promise<{ studyRoom: StudyRoomData }> {
  const res = await fetch(`/api/study-rooms/${encodeURIComponent(code)}`, {
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '获取自习室失败'));
  return (await res.json()) as { studyRoom: StudyRoomData };
}

export async function addDemoPartnerApi(code: string): Promise<{ studyRoom: StudyRoomData }> {
  const res = await fetch(`/api/study-rooms/${encodeURIComponent(code)}/demo-partner`, {
    method: 'POST',
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '添加演示搭子失败'));
  return (await res.json()) as { studyRoom: StudyRoomData };
}

export async function updateStudyStatusApi(
  code: string,
  payload: { activity?: ActivityType; labelZh?: string; emoji?: string }
): Promise<{ studyRoom: StudyRoomData }> {
  const res = await fetch(`/api/study-rooms/${encodeURIComponent(code)}/status`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '更新专注状态失败'));
  return (await res.json()) as { studyRoom: StudyRoomData };
}

export async function pokeStudyMemberApi(
  code: string,
  payload: { targetUserId: string; emoji?: string; message?: string }
): Promise<{ studyRoom: StudyRoomData }> {
  const res = await fetch(`/api/study-rooms/${encodeURIComponent(code)}/poke`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, '互动发送失败'));
  return (await res.json()) as { studyRoom: StudyRoomData };
}

function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  return (
    type.includes('heic') ||
    type.includes('heif') ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

async function convertHeicToJpegBlob(file: File): Promise<Blob> {
  const mod = await import('heic2any');
  const heic2any = mod.default;
  const result = await heic2any({
    blob: file,
    toType: 'image/jpeg',
    quality: 0.85,
  });
  return Array.isArray(result) ? result[0] : result;
}

/**
 * Compresses an uploaded photo into a lightweight JPEG data URL (max 800px)
 * and extracts its top dominant hex colors cleanly.
 * Automatically converts Apple HEIC/HEIF photos via lazy-loaded WASM decoder.
 */
export async function processUploadedPhoto(file: File): Promise<{
  dataUrl: string;
  dominantColors: string[];
  warnings: string[];
}> {
  let sourceBlob: Blob = file;
  if (isHeicFile(file)) {
    sourceBlob = await convertHeicToJpegBlob(file);
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(sourceBlob);
    const img = new Image();

    const cleanup = () => URL.revokeObjectURL(objectUrl);

    img.onerror = () => {
      cleanup();
      reject(
        new Error(
          `图片「${file.name}」无法解码，请确认文件未损坏（支持 JPG / PNG / WebP / HEIC）`
        )
      );
    };

    img.onload = () => {
      try {
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('浏览器 Canvas 不可用'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);

        // Extract top 5 dominant colors from a 24x24 downsampled grid
        const sampleCanvas = document.createElement('canvas');
        sampleCanvas.width = 24;
        sampleCanvas.height = 24;
        const sctx = sampleCanvas.getContext('2d');
        const dominantColors: string[] = [];
        const warnings: string[] = [];

        if (img.height > img.width * 1.05) {
          warnings.push('竖屏拍摄：建议横屏拍，左右视角更全');
        }
        if (Math.min(img.width, img.height) < 420) {
          warnings.push('清晰度偏低：可能漏识小物件');
        }

        if (sctx) {
          sctx.drawImage(img, 0, 0, 24, 24);
          const pixels = sctx.getImageData(0, 0, 24, 24).data;
          const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
          let lumaSum = 0;
          let darkCount = 0;
          let brightCount = 0;
          const totalPx = pixels.length / 4;

          for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            lumaSum += luma;
            if (luma < 45) darkCount += 1;
            if (luma > 235) brightCount += 1;

            const key = `${Math.floor(r / 48)}-${Math.floor(g / 48)}-${Math.floor(b / 48)}`;
            const cur = buckets.get(key) || { r: 0, g: 0, b: 0, count: 0 };
            cur.r += r;
            cur.g += g;
            cur.b += b;
            cur.count += 1;
            buckets.set(key, cur);
          }

          const avgLuma = lumaSum / Math.max(1, totalPx);
          if (avgLuma < 55) {
            warnings.push('画面偏暗：建议开灯后重拍');
          } else if (brightCount / totalPx > 0.3 && darkCount / totalPx > 0.22) {
            warnings.push('逆光反差大：暗处家具可能识别不全');
          }

          const sorted = [...buckets.values()]
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

          for (const b of sorted) {
            const hex =
              '#' +
              [b.r / b.count, b.g / b.count, b.b / b.count]
                .map((v) => Math.round(v).toString(16).padStart(2, '0'))
                .join('')
                .toUpperCase();
            dominantColors.push(hex);
          }
        }

        cleanup();
        resolve({ dataUrl, dominantColors, warnings });
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error('图片压缩失败'));
      }
    };

    img.src = objectUrl;
  });
}

/**
 * Draws a crisp 5-column (0..4) visual ruler overlay onto a room photo for VLM spatial grounding.
 * The original clean photo is preserved separately for UI display and evaluation.
 */
export async function annotatePhotoWithRuler(
  dataUrl: string,
  wall: 'north' | 'east' | 'south' | 'west'
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(dataUrl);
    img.onload = () => {
      const w = img.width || 640;
      const h = img.height || 480;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      ctx.drawImage(img, 0, 0, w, h);

      // 5 vertical grid bands matching slot 0..4 (for south/west, label the room grid index directly!)
      const colLabels =
        wall === 'north'
          ? ['c0', 'c1', 'c2', 'c3', 'c4']
          : wall === 'south'
            ? ['c4', 'c3', 'c2', 'c1', 'c0']
            : wall === 'west'
              ? ['r4', 'r3', 'r2', 'r1', 'r0']
              : ['r0', 'r1', 'r2', 'r3', 'r4'];

      const stepW = w / 5;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 230, 80, 0.72)';
      ctx.lineWidth = Math.max(1.5, w / 360);
      ctx.setLineDash([6, 4]);
      for (let i = 1; i < 5; i++) {
        const x = Math.round(i * stepW);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Top & bottom ruler strip with column/row index badges
      const barH = Math.max(22, Math.round(h * 0.055));
      ctx.fillStyle = 'rgba(24, 18, 42, 0.68)';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);

      ctx.font = `bold ${Math.max(12, Math.round(barH * 0.62))}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < 5; i++) {
        const cx = (i + 0.5) * stepW;
        ctx.fillStyle = '#FFE66D';
        ctx.fillText(colLabels[i], cx, barH / 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(`${i * 20 + 10}%`, cx, h - barH / 2);
      }
      ctx.restore();

      resolve(canvas.toDataURL('image/jpeg', 0.78));
    };
    img.src = dataUrl;
  });
}
