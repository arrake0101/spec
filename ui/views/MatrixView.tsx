import { useMemo, useState } from 'react';
import { Flame, X } from 'lucide-react';
import type { FileCouplingItem, ViewProps } from '../types';
import { getModuleColor, STATE_META } from '../utils';

export function MatrixView({ project, visibleReqs, selectedReqId, onSelectReq }: ViewProps) {
  const [mode, setMode] = useState<'module' | 'file'>('module');
  const [hotspotsOnly, setHotspotsOnly] = useState(false);
  const [pinnedCol, setPinnedCol] = useState<string | null>(null);
  const [hoverRow, setHoverRow] = useState<string | null>(null);
  const [hoverCol, setHoverCol] = useState<string | null>(null);

  const activeReqs = useMemo(
    () => visibleReqs.filter((r) => r.state !== 'cut'),
    [visibleReqs]
  );

  const hotspots = useMemo(
    () => project.file_coupling.filter((f) => f.is_hotspot),
    [project.file_coupling]
  );

  // Group files by module so file columns appear in clean architectural clusters
  const fileGroups = useMemo(() => {
    const source = hotspotsOnly ? hotspots : project.file_coupling;
    const grouped = new Map<string, FileCouplingItem[]>();
    for (const fc of source) {
      if (!grouped.has(fc.module)) grouped.set(fc.module, []);
      grouped.get(fc.module)!.push(fc);
    }
    return Array.from(grouped.entries()).sort(
      (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])
    );
  }, [project.file_coupling, hotspots, hotspotsOnly]);

  const orderedFiles = useMemo(
    () => fileGroups.flatMap(([, list]) => list),
    [fileGroups]
  );

  const fileModuleMap = useMemo(
    () => new Map(project.file_coupling.map((f) => [f.file, f.module])),
    [project.file_coupling]
  );

  const displayedReqs = useMemo(() => {
    if (!pinnedCol) return activeReqs;
    if (mode === 'module') {
      return activeReqs.filter(
        (r) =>
          r.module === pinnedCol ||
          r.files.some((f) => (fileModuleMap.get(f) || r.module) === pinnedCol)
      );
    }
    return activeReqs.filter((r) => r.files.includes(pinnedCol));
  }, [activeReqs, pinnedCol, mode, fileModuleMap]);

  const switchMode = (next: 'module' | 'file') => {
    setMode(next);
    setPinnedCol(null);
    setHoverCol(null);
  };

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Top Toolbar */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '11px 16px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>需求 ↔ 底层实现耦合矩阵</div>
          <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>
            点击任意列头可快速筛选关联需求；悬停单元格自动十字高亮定位行列关系
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <button
            className={`btn-ghost ${mode === 'module' ? 'active' : ''}`}
            onClick={() => switchMode('module')}
          >
            按模块视角 ({project.modules.length})
          </button>
          <button
            className={`btn-ghost ${mode === 'file' ? 'active' : ''}`}
            onClick={() => switchMode('file')}
          >
            按源码文件视角 ({project.file_coupling.length})
          </button>
          {mode === 'file' && hotspots.length > 0 && (
            <button
              className={`btn-ghost ${hotspotsOnly ? 'active' : ''}`}
              onClick={() => setHotspotsOnly((v) => !v)}
            >
              <Flame size={13} />
              只看共用热点 ({hotspots.length})
            </button>
          )}
        </div>
      </div>

      {/* Hotspot Summary Strip & Active Column Filter */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12 }}>
        {hotspots.length > 0 ? (
          <div
            style={{
              background: 'var(--bg-panel)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: '7px 12px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 6,
              flex: 1,
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontWeight: 700,
                color: 'var(--c-orange)',
              }}
            >
              <Flame size={13} /> 共用热点文件：
            </span>
            {hotspots.map((h) => (
              <button
                key={h.file}
                onClick={() => {
                  setMode('file');
                  setPinnedCol((prev) => (prev === h.file ? null : h.file));
                }}
                className="mono"
                style={{
                  border:
                    pinnedCol === h.file
                      ? '1.5px solid var(--c-orange)'
                      : '1px solid transparent',
                  cursor: 'pointer',
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: 'var(--c-orange-bg)',
                  color: 'var(--c-orange)',
                  fontWeight: 600,
                  fontSize: 11.5,
                }}
              >
                {h.file} ({h.req_ids.join(', ')})
              </button>
            ))}
          </div>
        ) : (
          <div
            style={{
              background: 'var(--bg-panel)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: '7px 12px',
              color: 'var(--c-green)',
              fontWeight: 500,
            }}
          >
            ✅ 当前所有需求的文件边界完全独立（0 个多需求共用热点文件，耦合度健康）
          </div>
        )}

        {pinnedCol && (
          <button className="btn-ghost active" onClick={() => setPinnedCol(null)}>
            已筛选列：<span className="mono">{pinnedCol}</span>
            <X size={13} />
          </button>
        )}
      </div>

      {/* Main Matrix Card */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          overflow: 'auto',
          maxHeight: 'calc(100vh - 285px)',
        }}
        onMouseLeave={() => {
          setHoverRow(null);
          setHoverCol(null);
        }}
      >
        {mode === 'module' ? (
          <table className="data-table">
            <thead>
              <tr>
                <th
                  style={{
                    position: 'sticky',
                    left: 0,
                    zIndex: 4,
                    minWidth: 230,
                    borderRight: '1px solid var(--border)',
                  }}
                >
                  需求节点 ({displayedReqs.length})
                </th>
                <th style={{ width: 88 }}>状态</th>
                {project.modules.map((m) => {
                  const modColor = getModuleColor(m.name);
                  const isPinned = pinnedCol === m.name;
                  return (
                    <th
                      key={m.name}
                      onClick={() => setPinnedCol(isPinned ? null : m.name)}
                      style={{
                        textAlign: 'center',
                        minWidth: 124,
                        cursor: 'pointer',
                        borderTop: `3px solid ${modColor}`,
                        background:
                          isPinned || hoverCol === m.name ? 'var(--bg-hover)' : 'var(--bg-subtle)',
                      }}
                      title="点击按此模块筛选需求"
                    >
                      <div style={{ fontWeight: 700 }}>{m.name}</div>
                      <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--c-muted)' }}>
                        {m.green}/{m.total} 已落地
                      </div>
                    </th>
                  );
                })}
                <th style={{ textAlign: 'center', minWidth: 96 }}>涉及广度</th>
              </tr>
            </thead>
            <tbody>
              {displayedReqs.map((r) => {
                const st = STATE_META[r.state];
                const isRowActive = r.id === selectedReqId || hoverRow === r.id;
                return (
                  <tr
                    key={r.id}
                    onClick={() => onSelectReq(r.id)}
                    onMouseEnter={() => setHoverRow(r.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td
                      style={{
                        position: 'sticky',
                        left: 0,
                        zIndex: 1,
                        background:
                          r.id === selectedReqId
                            ? 'var(--bg-subtle)'
                            : isRowActive
                              ? 'var(--bg-hover)'
                              : 'var(--bg-panel)',
                        borderRight: '1px solid var(--border)',
                        fontWeight: 600,
                      }}
                    >
                      <span className="mono" style={{ color: 'var(--c-muted)', marginRight: 6 }}>
                        {r.id}
                      </span>
                      {r.title}
                    </td>
                    <td style={{ background: isRowActive ? 'var(--bg-hover)' : undefined }}>
                      <span className="state-badge" style={{ color: st.color, background: st.bg }}>
                        {st.short}
                      </span>
                    </td>
                    {project.modules.map((m) => {
                      const filesInMod = r.files.filter(
                        (f) => (fileModuleMap.get(f) || r.module) === m.name
                      );
                      const isPrimary = r.module === m.name;
                      const hit = isPrimary || filesInMod.length > 0;
                      const colLit = hoverCol === m.name || pinnedCol === m.name;
                      return (
                        <td
                          key={m.name}
                          onMouseEnter={() => setHoverCol(m.name)}
                          style={{
                            textAlign: 'center',
                            background:
                              isRowActive || colLit ? 'var(--bg-hover)' : undefined,
                          }}
                          title={filesInMod.length ? filesInMod.join('\n') : undefined}
                        >
                          {hit ? (
                            <span
                              className="state-badge"
                              style={{
                                background: isPrimary ? 'var(--c-green-bg)' : 'var(--c-sky-bg)',
                                color: isPrimary ? 'var(--c-green)' : 'var(--c-sky)',
                              }}
                            >
                              {filesInMod.length > 0 ? `${filesInMod.length} 文件` : '归属'}
                            </span>
                          ) : (
                            <span style={{ opacity: 0.2 }}>·</span>
                          )}
                        </td>
                      );
                    })}
                    <td
                      style={{
                        textAlign: 'center',
                        fontWeight: r.files.length >= 3 ? 700 : 500,
                        color: r.files.length >= 3 ? 'var(--c-orange)' : 'var(--c-muted)',
                        background: isRowActive ? 'var(--bg-hover)' : undefined,
                      }}
                    >
                      {r.files.length} 文件
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="data-table">
            <thead>
              {/* Row 1: Module Group Header Bands */}
              <tr>
                <th
                  rowSpan={2}
                  style={{
                    position: 'sticky',
                    left: 0,
                    zIndex: 5,
                    minWidth: 220,
                    borderRight: '1px solid var(--border)',
                  }}
                >
                  需求节点 ({displayedReqs.length})
                </th>
                <th rowSpan={2} style={{ width: 82 }}>
                  状态
                </th>
                {fileGroups.map(([modName, list]) => {
                  const modColor = getModuleColor(modName);
                  return (
                    <th
                      key={modName}
                      colSpan={list.length}
                      style={{
                        textAlign: 'center',
                        borderTop: `3px solid ${modColor}`,
                        borderLeft: '1px solid var(--border)',
                        padding: '5px 8px',
                        fontSize: 11.5,
                      }}
                    >
                      {modName} ({list.length})
                    </th>
                  );
                })}
                <th rowSpan={2} style={{ textAlign: 'center', minWidth: 82, borderLeft: '1px solid var(--border)' }}>
                  涉及广度
                </th>
              </tr>

              {/* Row 2: Compact File Name Columns */}
              <tr>
                {orderedFiles.map((fc) => {
                  const isPinned = pinnedCol === fc.file;
                  const shortName = fc.file.split('/').pop() || fc.file;
                  return (
                    <th
                      key={fc.file}
                      onClick={() => setPinnedCol(isPinned ? null : fc.file)}
                      style={{
                        textAlign: 'center',
                        minWidth: 84,
                        maxWidth: 116,
                        padding: '6px 5px',
                        cursor: 'pointer',
                        borderLeft: '1px solid var(--border)',
                        background:
                          isPinned || hoverCol === fc.file ? 'var(--bg-hover)' : 'var(--bg-subtle)',
                      }}
                      title={`${fc.file}（点击筛选关联需求）`}
                    >
                      <div
                        className="mono"
                        style={{
                          fontSize: 11,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {shortName}
                      </div>
                      {fc.is_hotspot && (
                        <div style={{ fontSize: 10.5, color: 'var(--c-orange)', fontWeight: 700 }}>
                          🔥 {fc.req_ids.length}项
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {displayedReqs.map((r) => {
                const st = STATE_META[r.state];
                const isRowActive = r.id === selectedReqId || hoverRow === r.id;
                return (
                  <tr
                    key={r.id}
                    onClick={() => onSelectReq(r.id)}
                    onMouseEnter={() => setHoverRow(r.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td
                      style={{
                        position: 'sticky',
                        left: 0,
                        zIndex: 1,
                        background:
                          r.id === selectedReqId
                            ? 'var(--bg-subtle)'
                            : isRowActive
                              ? 'var(--bg-hover)'
                              : 'var(--bg-panel)',
                        borderRight: '1px solid var(--border)',
                        fontWeight: 600,
                      }}
                    >
                      <span className="mono" style={{ color: 'var(--c-muted)', marginRight: 6 }}>
                        {r.id}
                      </span>
                      {r.title}
                    </td>
                    <td style={{ background: isRowActive ? 'var(--bg-hover)' : undefined }}>
                      <span className="state-badge" style={{ color: st.color, background: st.bg }}>
                        {st.short}
                      </span>
                    </td>
                    {orderedFiles.map((fc) => {
                      const hit = r.files.includes(fc.file);
                      const colLit = hoverCol === fc.file || pinnedCol === fc.file;
                      return (
                        <td
                          key={fc.file}
                          onMouseEnter={() => setHoverCol(fc.file)}
                          style={{
                            textAlign: 'center',
                            borderLeft: '1px solid var(--border)',
                            background: isRowActive || colLit ? 'var(--bg-hover)' : undefined,
                          }}
                          title={hit ? `${r.id} 落盘于 ${fc.file}` : undefined}
                        >
                          {hit ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: 22,
                                height: 22,
                                borderRadius: 6,
                                fontSize: 11,
                                fontWeight: 700,
                                background: fc.is_hotspot ? 'var(--c-orange-bg)' : st.bg,
                                color: fc.is_hotspot ? 'var(--c-orange)' : st.color,
                                border: `1px solid ${fc.is_hotspot ? 'var(--c-orange)' : st.border}`,
                              }}
                            >
                              {fc.is_hotspot ? '🔥' : '●'}
                            </span>
                          ) : (
                            <span style={{ opacity: 0.18 }}>·</span>
                          )}
                        </td>
                      );
                    })}
                    <td
                      style={{
                        textAlign: 'center',
                        borderLeft: '1px solid var(--border)',
                        fontWeight: r.files.length >= 3 ? 700 : 500,
                        color: r.files.length >= 3 ? 'var(--c-orange)' : 'var(--c-muted)',
                        background: isRowActive ? 'var(--bg-hover)' : undefined,
                      }}
                    >
                      {r.files.length} 文件
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
