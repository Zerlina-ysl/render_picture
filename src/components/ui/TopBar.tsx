import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Sun,
  Moon,
  Trash2,
  KeyRound,
  Sparkles,
  FileCode2,
  X,
  RefreshCw,
  ClipboardCheck,
  Loader2,
} from 'lucide-react';
import {
  ART_STYLE_META,
  FURNITURE_CATALOG,
  type ArtStyle,
  type RoomEvalReport,
} from '../../../shared/types';
import { evaluateRoomApi, fetchRoomEvaluationApi, refineRoomApi } from '../../api/client';
import { getSavedCustomApi } from '../../config/aiProviders';
import { useGameStore } from '../../store/useGameStore';

const STYLE_LIST: ArtStyle[] = ['cozy_wood', 'pastel_clay'];

export function TopBar() {
  const user = useGameStore((s) => s.user);
  const rooms = useGameStore((s) => s.rooms);
  const activeRoomId = useGameStore((s) => s.activeRoomId);

  const selectRoom = useGameStore((s) => s.selectRoom);
  const deleteRoom = useGameStore((s) => s.deleteRoom);
  const toggleLightingMode = useGameStore((s) => s.toggleLightingMode);
  const setArtStyle = useGameStore((s) => s.setArtStyle);
  const setShowAvatarModal = useGameStore((s) => s.setShowAvatarModal);
  const recompileActiveRoom = useGameStore((s) => s.recompileActiveRoom);
  const saving = useGameStore((s) => s.saving);

  const [showAiDebug, setShowAiDebug] = useState(false);
  const [showEvalModal, setShowEvalModal] = useState(false);
  const [evalReport, setEvalReport] = useState<RoomEvalReport | null>(null);
  const [evalLoading, setEvalLoading] = useState(false);
  const [refining, setRefining] = useState(false);
  const [lastFixNotes, setLastFixNotes] = useState<string[]>([]);
  const [evalError, setEvalError] = useState<string | null>(null);
  const showToast = useGameStore((s) => s.showToast);
  const replaceRoom = useGameStore((s) => s.replaceRoom);

  const activeRoom = rooms.find((r) => r.id === activeRoomId);

  const openEvalModal = async () => {
    if (!activeRoom) return;
    setShowEvalModal(true);
    setEvalError(null);
    try {
      const { report } = await fetchRoomEvaluationApi(activeRoom.id);
      setEvalReport(report);
      // If only local geometry check exists (not yet visually compared with source photos), auto-run!
      if (!report || report.model === 'geometry-only') {
        void runSelfEval();
      }
    } catch {
      setEvalReport(null);
      void runSelfEval();
    }
  };

  const runSelfEval = async () => {
    if (!activeRoom) return;
    setEvalLoading(true);
    setEvalError(null);
    try {
      const snapshots = window.__captureRoomViews ? window.__captureRoomViews() : [];
      const { report } = await evaluateRoomApi(activeRoom.id, {
        renderSnapshots: snapshots,
        customApi: getSavedCustomApi(),
      });
      setEvalReport(report);
      showToast(`📊 自检完成：综合还原度 ${report.overallScore} 分！`);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : '自检对比失败');
    } finally {
      setEvalLoading(false);
    }
  };

  const runAutoRefine = async () => {
    if (!activeRoom) return;
    setRefining(true);
    setEvalError(null);
    setLastFixNotes([]);
    try {
      const { room: fixedRoom, fixNotes } = await refineRoomApi(activeRoom.id, {
        customApi: getSavedCustomApi(),
      });
      replaceRoom(fixedRoom);
      setLastFixNotes(fixNotes);
      showToast('✨ 已按自检报告自动修复 3D 场景，正在复测还原度...');

      // Wait briefly for WebGL canvas to paint the updated room, then auto-re-evaluate!
      await new Promise((r) => setTimeout(r, 700));
      await runSelfEval();
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : '自动修复失败');
    } finally {
      setRefining(false);
    }
  };
  const isNight = activeRoom?.lightingMode === 'night';
  const currentStyle: ArtStyle =
    activeRoom?.artStyle === 'pastel_clay' ? 'pastel_clay' : 'cozy_wood';

  const cozyScore = activeRoom
    ? activeRoom.furniture.reduce(
        (sum, f) => sum + (FURNITURE_CATALOG[f.catalogKey]?.baseCozyScore || 15),
        0
      )
    : 0;

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex flex-wrap items-start justify-between gap-2 p-3 sm:p-4">
      {/* Top-Left: Compact Cozy Room Card */}
      <div className="pointer-events-auto game-panel flex items-center gap-2.5 rounded-2xl px-3 py-2">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#DFCCF7] to-[#FAD3E5] border-2 border-white flex items-center justify-center text-lg shadow-inner shrink-0">
          {ART_STYLE_META[currentStyle].icon}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {rooms.length > 0 ? (
              <select
                value={activeRoomId || ''}
                onChange={(e) => selectRoom(e.target.value)}
                className="bg-transparent text-xs sm:text-sm font-extrabold focus:outline-none cursor-pointer max-w-[155px] sm:max-w-[200px] truncate"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.furniture.length}件)
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm font-extrabold">我的 3D 工位</span>
            )}

            {rooms.length > 1 && activeRoom && (
              <button
                onClick={() => deleteRoom(activeRoom.id)}
                title="移除当前工位"
                className="rounded-lg p-1 opacity-70 hover:opacity-100 hover:text-[#D95C87] transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px] font-bold opacity-80">
            <span className="flex items-center gap-0.5">
              <Sparkles className="w-3 h-3 text-[#E66A78]" />
              治愈值 {cozyScore}
            </span>
            <span>·</span>
            <span>{ART_STYLE_META[currentStyle].label}</span>
          </div>
        </div>
      </div>

      {/* Top-Center/Right: Multi-Style Switcher + Day/Night + Passcode */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-2">
        <div className="game-panel rounded-2xl p-1 flex items-center gap-1">
          {STYLE_LIST.map((st) => {
            const meta = ART_STYLE_META[st];
            const active = currentStyle === st;
            return (
              <button
                key={st}
                onClick={() => setArtStyle(st)}
                title={meta.desc}
                className={`px-2.5 py-1 text-[11px] font-extrabold transition cursor-pointer ${
                  active
                    ? 'game-btn-active rounded-xl'
                    : 'rounded-xl opacity-75 hover:opacity-100'
                }`}
              >
                <span className="mr-1">{meta.icon}</span>
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>

        {activeRoom?.aiDebug && (
          <>
            <button
              onClick={() => recompileActiveRoom()}
              disabled={saving}
              title="不消耗 Token，使用已缓存的 AI 识图结果按最新渲染逻辑重新排布"
              className="game-btn flex items-center gap-1 rounded-2xl px-2.5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#3B82F6] ${saving ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">0 Token 重排</span>
            </button>
            <button
              onClick={openEvalModal}
              title="原图 vs 3D 渲染同视角对比自检评分"
              className="game-btn flex items-center gap-1 rounded-2xl px-2.5 py-2 text-xs font-bold cursor-pointer"
            >
              <ClipboardCheck className="w-4 h-4 text-[#16A34A]" />
              <span className="hidden sm:inline">自检评分</span>
            </button>
            <button
              onClick={() => setShowAiDebug(true)}
              title="查看 DeepSeek 原始识图思考与 JSON 返回"
              className="game-btn flex items-center gap-1 rounded-2xl px-2.5 py-2 text-xs font-bold cursor-pointer"
            >
              <FileCode2 className="w-4 h-4 text-[#7E52BA]" />
              <span className="hidden sm:inline">识图报告</span>
            </button>
          </>
        )}

        <button
          onClick={toggleLightingMode}
          title={isNight ? '切换到晴朗午后' : '切换到温柔夜晚'}
          className="game-btn flex items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-bold cursor-pointer"
        >
          {isNight ? (
            <>
              <Sun className="w-4 h-4 text-[#F3B03E]" />
              <span className="hidden sm:inline">白昼</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-[#8562BE]" />
              <span className="hidden sm:inline">夜晚</span>
            </>
          )}
        </button>

        {user && (
          <button
            onClick={() => setShowAvatarModal(true)}
            title="点击管理账号恢复通行码或小人换装"
            className="game-btn flex items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-bold cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#9A72D6]" />
            <span>账号凭证</span>
          </button>
        )}
      </div>

      {/* Render-and-Compare Self-Evaluation Modal (portaled to body so bottom dock never overlaps) */}
      {showEvalModal &&
        activeRoom &&
        createPortal(
          <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#24193D]/45 backdrop-blur-sm p-4">
            <div className="game-panel relative w-full max-w-2xl rounded-3xl p-5 max-h-[88vh] flex flex-col gap-3">
              <button
                onClick={() => setShowEvalModal(false)}
                aria-label="关闭弹窗"
                className="absolute right-4 top-4 rounded-xl p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            <div className="flex items-start justify-between gap-3 pr-8">
              <div>
                <h3 className="text-base font-extrabold">
                  📊 Render-and-Compare 还原度自检
                </h3>
                <p className="text-[11px] opacity-75">
                  自动截取 3D 同视角画面，与原始照片并排对比并由视觉裁判打分入库（eval_logs）。
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {evalReport && evalReport.model !== 'geometry-only' && (
                  <button
                    onClick={runAutoRefine}
                    disabled={refining || evalLoading}
                    className="rounded-xl px-3 py-1.5 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 bg-gradient-to-r from-[#FF8BB3] to-[#9A72D6] text-white shadow-sm hover:opacity-95"
                  >
                    {refining ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>按报告精修中...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>按自检自动修复</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  onClick={runSelfEval}
                  disabled={evalLoading || refining}
                  className="game-btn-primary rounded-xl px-3 py-1.5 text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {evalLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>对比评分中...</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>重新原图对比</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {lastFixNotes.length > 0 && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 space-y-1">
                <div className="font-extrabold">✨ 本轮已自动修复：</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {lastFixNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}

            {evalError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                {evalError}
              </div>
            )}

            <div className="overflow-y-auto space-y-3 text-xs pr-1">
              {evalReport ? (
                <>
                  {/* 4 Objective Score Cards */}
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-2xl bg-white/85 border border-purple-200 p-2.5">
                      <div className="text-[10px] opacity-70 font-bold">综合还原度</div>
                      {evalReport.model === 'geometry-only' ? (
                        <div className="text-sm font-black text-slate-400 mt-1">待对比</div>
                      ) : (
                        <div
                          className={`text-xl font-black ${
                            evalReport.overallScore >= 75
                              ? 'text-emerald-600'
                              : evalReport.overallScore >= 50
                                ? 'text-amber-600'
                                : 'text-rose-600'
                          }`}
                        >
                          {evalReport.overallScore}
                        </div>
                      )}
                    </div>
                    <div className="rounded-2xl bg-white/85 border border-purple-200 p-2.5">
                      <div className="text-[10px] opacity-70 font-bold">物品召回</div>
                      <div className="text-xl font-black text-[#4A3266]">
                        {evalReport.itemRecallScore ?? '—'}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-white/85 border border-purple-200 p-2.5">
                      <div className="text-[10px] opacity-70 font-bold">方位准确</div>
                      <div className="text-xl font-black text-[#4A3266]">
                        {evalReport.positionScore ?? '—'}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-white/85 border border-purple-200 p-2.5">
                      <div className="text-[10px] opacity-70 font-bold">几何健康</div>
                      <div className="text-xl font-black text-[#4A3266]">
                        {evalReport.geometryScore}
                      </div>
                    </div>
                  </div>

                  {/* Summary */}
                  <div className="rounded-xl bg-black/5 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      {evalReport.verdict === 'pass'
                        ? '✅ 达标：'
                        : evalReport.verdict === 'needs_fix'
                          ? '⚠️ 需改进：'
                          : '❌ 偏差较大：'}
                      {evalReport.summary}
                    </span>
                  </div>

                  {/* Side-by-side Original Photo vs 3D Workstation Views */}
                  {((evalReport.sourcePhotos && evalReport.sourcePhotos.length > 0) ||
                    (evalReport.renderSnapshots && evalReport.renderSnapshots.length > 0)) && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1.5">
                        <div className="font-bold text-[11px]">📷 用户工位原图</div>
                        {evalReport.sourcePhotos && evalReport.sourcePhotos.length > 0 ? (
                          <div className="grid grid-cols-1 gap-1.5">
                            {evalReport.sourcePhotos.slice(0, 1).map((p, i) => (
                              <div key={i} className="relative">
                                <img
                                  src={p.dataUrl}
                                  alt="工位原图"
                                  className="w-full aspect-[4/3] object-cover rounded-xl border border-black/10"
                                />
                                <span className="absolute bottom-1 left-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                  工位原图
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-xl bg-black/5 p-3 text-[11px] opacity-70">
                            未存档原图（重新上传工位照后自动存档）
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <div className="font-bold text-[11px]">🧊 3D 工位特写截图（盲审）</div>
                        {evalReport.renderSnapshots && evalReport.renderSnapshots.length > 0 ? (
                          <div className="grid grid-cols-2 gap-1.5">
                            {evalReport.renderSnapshots.slice(0, 2).map((s, i) => (
                              <div key={i} className="relative">
                                <img
                                  src={s.dataUrl}
                                  alt={s.label}
                                  className="w-full aspect-[4/3] object-cover rounded-xl border border-black/10"
                                />
                                <span className="absolute bottom-1 left-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                  {s.label}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-xl bg-black/5 p-3 text-[11px] opacity-70">
                            点击右上角「重新原图对比」自动截 3D 工位特写对比
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Concrete Discrepancies List */}
                  {evalReport.issues.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-bold">🔎 具体偏差指摘清单：</div>
                      <ul className="space-y-1">
                        {evalReport.issues.map((iss, idx) => (
                          <li
                            key={idx}
                            className="rounded-xl bg-white/80 border border-black/10 px-2.5 py-1.5 text-[11px]"
                          >
                            {idx + 1}. {iss}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-2xl bg-black/5 p-6 text-center space-y-2">
                  <div className="text-sm font-bold">该房间尚未运行视觉对比自检</div>
                  <p className="text-[11px] opacity-75">
                    点击右上角「立即运行原图对比」，系统会自动截取 3D 画面并与原始照片并排评分。
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* AI Raw Recognition Inspector Modal (portaled to body so bottom dock never overlaps) */}
      {showAiDebug &&
        activeRoom?.aiDebug &&
        createPortal(
          <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#24193D]/45 backdrop-blur-sm p-4">
            <div className="game-panel relative w-full max-w-2xl rounded-3xl p-5 max-h-[85vh] flex flex-col gap-3">
              <button
                onClick={() => setShowAiDebug(false)}
                aria-label="关闭弹窗"
                className="absolute right-4 top-4 rounded-xl p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            <div>
              <h3 className="text-base font-extrabold">
                🔍 AI 原始识图报告（{activeRoom.aiDebug.model}）
              </h3>
              <p className="text-[11px] opacity-75">
                可直接对比 DeepSeek 原始返回与当前 3D 渲染效果，快速判断是识图偏差还是摆放偏差。
              </p>
            </div>
            <div className="overflow-y-auto space-y-3 text-xs pr-1">
              {activeRoom.aiDebug.gridPlan && (
                <div className="space-y-2">
                  <div className="font-bold">🗺️ AI 绘制的 5×5 俯视平面网格（上=门对面墙，下=房门墙，左=左手墙，右=右手墙）：</div>
                  <div className="rounded-xl bg-black/5 p-3 space-y-2">
                    <div className="grid grid-cols-5 gap-1 font-mono text-[11px] font-extrabold text-center max-w-xs mx-auto">
                      {(activeRoom.aiDebug.gridPlan.grid_ascii || []).slice(0, 5).flatMap((rowStr, rIdx) => {
                        const cells = rowStr.trim().split(/\s+/).slice(0, 5);
                        while (cells.length < 5) cells.push('.');
                        return cells.map((cell, cIdx) => (
                          <div
                            key={`${rIdx}-${cIdx}`}
                            className={`rounded-lg py-1.5 border ${
                              cell === '.'
                                ? 'bg-white/40 border-black/5 text-black/25'
                                : 'bg-purple-200/80 border-purple-400 text-purple-950'
                            }`}
                          >
                            {cell}
                          </div>
                        ));
                      })}
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {(activeRoom.aiDebug.gridPlan.openings || []).map((op, i) => (
                        <span
                          key={`gop-${i}`}
                          className="rounded-md bg-sky-100 px-1.5 py-0.5 border border-sky-300 font-bold text-sky-900"
                        >
                          {op.kind === 'door' ? '🚪' : '🪟'} {op.label} ({op.wall} · 格{op.slot})
                        </span>
                      ))}
                      {(activeRoom.aiDebug.gridPlan.items || []).map((it, i) => (
                        <span
                          key={`git-${i}`}
                          className="rounded-md bg-white/85 px-1.5 py-0.5 border border-black/10"
                        >
                          <strong>{it.code || it.id}</strong>: {it.name_zh} [r{it.row_start}-{it.row_end}, c{it.col_start}-{it.col_end}]
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {activeRoom.aiDebug.wallScans && activeRoom.aiDebug.wallScans.length > 0 && (
                <div className="space-y-2">
                  <div className="font-bold">📏 4面墙 0%~100% 横轴测绘核对条（直接对照照片从左到右）：</div>
                  {activeRoom.aiDebug.wallScans.map((scan) => {
                    const labelMap = {
                      north: '门对面墙',
                      east: '进门右手墙',
                      south: '房门所在墙',
                      west: '进门左手墙',
                    };
                    return (
                      <div key={scan.wall} className="rounded-xl bg-black/5 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-extrabold">
                          <span>
                            🧱 {labelMap[scan.wall]}
                            {scan.cached ? '（⚡ 0 Token 缓存）' : ''}
                          </span>
                          <span className="opacity-70">
                            洞口 {scan.openings.length} · 物品 {scan.items.length}
                          </span>
                        </div>
                        {/* 0% -> 100% horizontal strip bar */}
                        <div className="relative h-7 rounded-lg bg-white/80 border border-black/10 overflow-hidden">
                          {scan.openings.map((op, i) => (
                            <div
                              key={`op-${i}`}
                              style={{
                                left: `${Math.max(0, Math.min(95, op.start_pct))}%`,
                                width: `${Math.max(8, Math.min(100 - op.start_pct, op.end_pct - op.start_pct))}%`,
                              }}
                              className="absolute top-0 bottom-0 bg-sky-200/80 border border-sky-400 text-[9px] font-bold text-sky-900 flex items-center justify-center truncate px-1"
                              title={`${op.label} (${op.start_pct}%~${op.end_pct}%)`}
                            >
                              {op.kind === 'door' ? '🚪' : '🪟'} {op.label}
                            </div>
                          ))}
                          {scan.items.map((it, i) => (
                            <div
                              key={`it-${i}`}
                              style={{
                                left: `${Math.max(0, Math.min(92, it.start_pct))}%`,
                                width: `${Math.max(8, Math.min(100 - it.start_pct, it.end_pct - it.start_pct))}%`,
                              }}
                              className="absolute bottom-0 h-4 bg-purple-200/85 border border-purple-400 text-[9px] font-bold text-purple-950 flex items-center justify-center truncate px-0.5"
                              title={`${it.name_zh} [${it.catalog_key}] ${it.start_pct}%~${it.end_pct}% (${it.depth_zone})`}
                            >
                              {it.name_zh}
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1 text-[10px]">
                          {scan.items.map((it, i) => (
                            <span
                              key={`tag-${i}`}
                              className="rounded-md bg-white/80 px-1.5 py-0.5 border border-black/10"
                            >
                              {it.name_zh} ({it.start_pct}~{it.end_pct}% · {it.depth_zone}
                              {it.relative_to ? ` · ${it.relative_side} of ${it.relative_to}` : ''})
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {activeRoom.aiDebug.reasoning && (
                <div>
                  <div className="font-bold mb-1">🧠 模型思考摘要：</div>
                  <pre className="whitespace-pre-wrap rounded-xl bg-black/5 p-3 text-[11px] leading-relaxed font-mono">
                    {activeRoom.aiDebug.reasoning}
                  </pre>
                </div>
              )}
              <div>
                <div className="font-bold mb-1">📦 模型原始返回 JSON：</div>
                <pre className="whitespace-pre-wrap rounded-xl bg-black/5 p-3 text-[11px] leading-relaxed font-mono">
                  {activeRoom.aiDebug.rawJson}
                </pre>
              </div>
            </div>
          </div>
        </div>,
          document.body
        )}
    </header>
  );
}
