import { createPortal } from 'react-dom'
import { useMemo, useState } from 'react'
import { ArrowDown, RotateCcw } from 'lucide-react'
import {
  displayTableName,
  displayChoices,
  innerPictureEdition,
  summarizeDisplay,
  summarizeDisplayModules,
} from '@store/shared'
import { photoOf } from './photos.ts'
import { trayName } from './tray-name.ts'
import { UnitPicker } from './UnitPicker.tsx'
import type { PickerTarget } from './UnitPicker.tsx'
import { Table3DCard } from './table3d/Table3DCard.tsx'
import type { TableViewContext } from './table3d/shots.ts'
import type {
  DisplayEdits,
  DisplayRules,
  DisplayRulesView,
  DisplayTable,
  SiStyle,
} from '@store/shared'

interface SlotTableProps {
  rules: DisplayRules
  /** Tray photos of the rules, shown in each slot. */
  photos: DisplayRulesView['photos']
  si: SiStyle
  tables: DisplayTable[]
  edits: DisplayEdits
  onChange: (edits: DisplayEdits) => void
  modelHost?: HTMLElement | null
  compact?: boolean
  selectedId?: string | null
  onSelect?: (id: string) => void
  disabled?: boolean
}

/**
 * What every slot of every table holds, drawn the way the table stands (as on the PPT page):
 * portrait — L1–L3 left, R1–R3 right, the modules between, the end E towards the entrance;
 * landscape — T1–T3 on top, B1–B3 below, E at the chosen end; side — S1–S3 along the wall.
 * Each slot can be changed (or emptied) and the modules rewritten. Changes are kept per table.
 */
export function SlotTable({
  rules,
  photos,
  si,
  tables,
  edits,
  onChange,
  disabled,
  compact = false,
  modelHost,
  selectedId,
  onSelect,
}: SlotTableProps) {
  const choices = new Map(displayChoices(rules, si).map((unit) => [unit.id, unit]))
  const labelOf = new Map(rules.units.map((u) => [u.id, u.label]))
  const moduleCounts = summarizeDisplayModules(rules, tables)
  const summary = summarizeDisplay(rules, tables)
  const [look, setLook] = useState<'3d' | 'plan'>('3d')
  const [showText, setShowText] = useState(true)
  const [showImages, setShowImages] = useState(!compact)
  const [picking, setPicking] = useState<(PickerTarget & { table: DisplayTable }) | null>(null)
  const pick = (t: DisplayTable, slot: string, at: { x: number; y: number }) => {
    if (disabled) return
    const current = t.slots.find((s) => s.slot === slot)?.unit ?? null
    setPicking({ table: t, title: `${displayTableName(t)} ${slot}`, slot, current, at })
  }
  const end = edits.landscapeEnd
  const ctx = useMemo<TableViewContext>(
    () => ({
      rules,
      photos,
      si,
      end,
      innerVersion: innerPictureEdition(rules, si, edits.moduleScheme),
    }),
    [rules, photos, si, end, edits.moduleScheme],
  )
  const setSlot = (table: DisplayTable, slot: string, unit: string | null) =>
    onChange({
      ...edits,
      slots: { ...edits.slots, [table.sourceId]: { ...edits.slots[table.sourceId], [slot]: unit } },
    })
  const setModules = (table: DisplayTable, text: string) =>
    onChange({
      ...edits,
      modules: {
        ...edits.modules,
        [table.sourceId]: text
          .split(/[,，、\s]+/)
          .map((m) => m.trim())
          .filter(Boolean),
      },
    })
  const reset = (table: DisplayTable) => {
    const slots = { ...edits.slots }
    const modules = { ...edits.modules }
    delete slots[table.sourceId]
    delete modules[table.sourceId]
    onChange({ ...edits, slots, modules })
  }

  function cell(t: DisplayTable, code: string) {
    const s = t.slots.find((x) => x.slot === code)
    if (!s) return <div key={code} className="slot-cell missing" style={{ gridArea: code }} />
    const edited = edits.slots[t.sourceId]?.[code] !== undefined
    const photo = photoOf(photos, s.unit, si)
    const product = s.unit ? (labelOf.get(s.unit) ?? s.unit) : '待定'
    const name = trayName(s.unit, product)
    const specification = s.unit && choices.get(s.unit)?.specification
    const detail =
      specification && specification !== product ? `${specification} · ${product}` : product
    return (
      <button
        key={code}
        type="button"
        disabled={disabled}
        aria-label={`${displayTableName(t)} ${code}：${detail}，点击更换`}
        onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect()
          pick(t, code, { x: r.left, y: r.bottom + 4 })
        }}
        className={[
          'slot-cell',
          code === 'E' && 'end',
          s.hero && 'hero',
          edited && 'edited',
          !s.unit && 'empty',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ gridArea: code }}
        title={`${code}${s.hero ? '（明星位）' : ''}：${detail}`}
      >
        <span className="slot-photo">
          {showImages &&
            (photo ? <img src={photo.url} alt="" loading="lazy" /> : <span>无照片</span>)}
          {showText && (s.hero || edited) && (
            <span className="slot-flags">
              {s.hero && <span className="slot-badge">明星位</span>}
              {edited && <span className="slot-edited">已改</span>}
            </span>
          )}
        </span>
        {showText && (
          <span className="slot-caption">
            <span className="slot-name">{name}</span>
            <span className="slot-code">{code}</span>
          </span>
        )}
      </button>
    )
  }

  /** The table top: slots placed by grid areas, the modules strip in the middle. */
  function board(t: DisplayTable) {
    const modules = (
      <div
        className="slot-modules-strip"
        style={{ gridArea: 'M' }}
        title={t.center === 'acrylic' ? '亚克力板' : '中间配件模块'}
      >
        {showText &&
          (t.center === 'acrylic' ? (
            '亚克力板'
          ) : t.modules.length ? (
            t.modules.map((m) => <span key={m}>{m}</span>)
          ) : (
            <span>—</span>
          ))}
      </div>
    )
    if (t.kind === 'side') {
      return (
        <div className="slot-board side">
          <div className="slot-wall">靠墙</div>
          {['S1', 'S2', 'S3'].map((c) => cell(t, c))}
        </div>
      )
    }
    if (t.orientation === 'portrait') {
      return (
        <div className="slot-board portrait">
          {['L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'E'].map((c) => cell(t, c))}
          {modules}
          <div className="slot-entrance">
            <ArrowDown size={14} aria-hidden="true" />
            端头朝入口
          </div>
        </div>
      )
    }
    const endLeft = edits.landscapeEnd !== 'right'
    return (
      <div className={`slot-board landscape ${endLeft ? 'end-left' : 'end-right'}`}>
        {['T1', 'T2', 'T3', 'B1', 'B2', 'B3', 'E'].map((c) => cell(t, c))}
        {modules}
      </div>
    )
  }

  if (compact) {
    const t = tables.find((table) => table.sourceId === selectedId) ?? tables[0]
    if (!t) return <p className="notice">还没有可配置的桌位。</p>
    const activePicking = picking?.table.sourceId === t.sourceId ? picking : null
    const model = (
      <div className="display-single-table">
        <Table3DCard
          key={t.sourceId}
          table={t}
          ctx={ctx}
          showText={false}
          showImages
          onSlotClick={(slot, at) => pick(t, slot, at)}
        />
      </div>
    )
    return (
      <section className="wb-card display-compact-slots" aria-label="陈列内容">
        <div className="display-table-toolbar">
          <div className="tabs display-table-select" role="group" aria-label="选择陈列桌位">
            {tables.map((table) => (
              <button
                type="button"
                key={table.sourceId}
                aria-pressed={table.sourceId === t.sourceId}
                onClick={() => {
                  setPicking(null)
                  onSelect?.(table.sourceId)
                }}
              >
                {table.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-button"
            disabled={disabled}
            aria-label="恢复当前桌规则"
            title="仅恢复当前桌的产品与模块配置"
            onClick={() => reset(t)}
          >
            <RotateCcw size={16} />
          </button>
        </div>
        <div className="slot-board-stage">
          {board(t)}
          {activePicking && (
            <UnitPicker
              contained
              target={activePicking}
              rules={rules}
              photos={photos}
              si={si}
              onPick={(unit) => {
                setSlot(t, activePicking.slot, unit)
                setPicking(null)
              }}
              onClose={() => setPicking(null)}
            />
          )}
        </div>
        {modelHost === undefined ? model : modelHost && createPortal(model, modelHost)}
        {t.kind === 'island' && t.center !== 'acrylic' && (
          <label className="slot-modules">
            <span>内嵌模块</span>
            <input
              key={t.sourceId + t.modules.join()}
              defaultValue={t.modules.join('、')}
              disabled={disabled}
              title="用顿号分隔模块编号"
              onBlur={(event) => {
                if (event.target.value !== t.modules.join('、')) setModules(t, event.target.value)
              }}
            />
          </label>
        )}
        <details className="display-extra">
          <summary>配置说明与数量</summary>
          <section className="display-module-summary" aria-label="托盘数量核对">
            {si === 'SI2.0' &&
              rules.seatModules.some((m) => m.si === si && m.scheme === 'draft-2026') && (
                <label>
                  SI2.0 内嵌方案{' '}
                  <select
                    aria-label="SI2.0 内嵌方案"
                    value={edits.moduleScheme ?? 'standard'}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({
                        ...edits,
                        moduleScheme: event.target.value as 'standard' | 'draft-2026',
                        modules: {},
                      })
                    }
                  >
                    <option value="standard">既有方案</option>
                    <option value="draft-2026">2026版（含试摆待确认项）</option>
                  </select>
                </label>
              )}
            {si === 'SI2.0' && (
              <p>
                主机托盘位 {summary.trayTotal} 个；内嵌托盘 {moduleCounts.innerTotal} 个（
                {[...moduleCounts.counts]
                  .map(([size, count]) => `${size} 模块 ${count}`)
                  .join('、') || '暂无模块'}
                ）；外框 {moduleCounts.frameTotal} 个；内嵌含外框合计 {moduleCounts.total} 个。
              </p>
            )}
            {edits.moduleScheme === 'draft-2026' && si === 'SI2.0' && (
              <p className="notice">
                各桌模块按从后到前的顺序排列。
                <a
                  href="https://arashivision.feishu.cn/wiki/IDFTw6owmikmqckqxb6cBjUlnXe"
                  target="_blank"
                  rel="noreferrer"
                >
                  查看内嵌托盘指引
                </a>
              </p>
            )}
          </section>
          {t.notes.length > 0 && <p>{t.notes.join('；')}</p>}
          {t.modules.includes('D17') && <p>{rules.modules.find((m) => m.id === 'D17')?.note}</p>}
        </details>
      </section>
    )
  }

  return (
    <>
      <section className="display-module-summary" aria-label="托盘数量核对">
        {si === 'SI2.0' &&
          rules.seatModules.some((m) => m.si === si && m.scheme === 'draft-2026') && (
            <label>
              SI2.0 内嵌方案{' '}
              <select
                aria-label="SI2.0 内嵌方案"
                value={edits.moduleScheme ?? 'standard'}
                disabled={disabled}
                onChange={(event) =>
                  onChange({
                    ...edits,
                    moduleScheme: event.target.value as 'standard' | 'draft-2026',
                    modules: {},
                  })
                }
              >
                <option value="standard">既有方案</option>
                <option value="draft-2026">2026版（含试摆待确认项）</option>
              </select>
            </label>
          )}
        {si === 'SI2.0' && (
          <p>
            主机托盘位 {summary.trayTotal} 个；内嵌托盘 {moduleCounts.innerTotal} 个（
            {[...moduleCounts.counts].map(([size, count]) => `${size} 模块 ${count}`).join('、') ||
              '暂无模块'}
            ）；外框 {moduleCounts.frameTotal} 个；内嵌含外框合计 {moduleCounts.total} 个。
          </p>
        )}
        {edits.moduleScheme === 'draft-2026' && si === 'SI2.0' && (
          <p className="notice">
            各桌模块按从后到前的顺序排列。
            <a
              href="https://arashivision.feishu.cn/wiki/IDFTw6owmikmqckqxb6cBjUlnXe"
              target="_blank"
              rel="noreferrer"
            >
              查看内嵌托盘指引
            </a>
          </p>
        )}
      </section>
      <div className="tabs slot-look" role="group" aria-label="陈列内容显示方式">
        {(
          [
            ['3d', '三维'],
            ['plan', '平面'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={look === value}
            onClick={() => setLook(value)}
          >
            {label}
          </button>
        ))}
        <label>
          <input
            type="checkbox"
            checked={showText}
            onChange={(e) => setShowText(e.target.checked)}
          />
          托盘文字
        </label>
        <label>
          <input
            type="checkbox"
            checked={showImages}
            onChange={(e) => setShowImages(e.target.checked)}
          />
          托盘图片
        </label>
        <span className="hint">
          {look === '3d' ? '拖动可旋转查看，点托盘或立牌即可更换产品' : '点格子即可更换产品'}
        </span>
      </div>
      <div className="slot-tables">
        {tables.map((t) => {
          const changed =
            Object.keys(edits.slots[t.sourceId] ?? {}).length +
            (t.center !== 'acrylic' && edits.modules[t.sourceId] ? 1 : 0)
          return (
            <section
              key={t.sourceId}
              className="slot-table"
              aria-label={`${displayTableName(t)}陈列`}
            >
              <header>
                <span className="picture-mark static">{t.label}</span>
                <strong>{displayTableName(t)}</strong>
                {t.custom && <span className="tag">单店单议</span>}
                {changed > 0 && (
                  <>
                    <span className="slot-changed">已改 {changed} 处</span>
                    <button
                      type="button"
                      className="link-button"
                      disabled={disabled}
                      onClick={() => reset(t)}
                    >
                      恢复规则
                    </button>
                  </>
                )}
              </header>
              {look === '3d' ? (
                <Table3DCard
                  showText={showText}
                  showImages={showImages}
                  table={t}
                  ctx={ctx}
                  onSlotClick={(slot, at) => pick(t, slot, at)}
                />
              ) : (
                board(t)
              )}
              {t.kind === 'island' && t.center !== 'acrylic' && (
                <label className="slot-modules">
                  <span>中间配件模块（用顿号分隔）</span>
                  <input
                    defaultValue={t.modules.join('、')}
                    key={t.modules.join()}
                    disabled={disabled}
                    onBlur={(event) => {
                      if (event.target.value !== t.modules.join('、'))
                        setModules(t, event.target.value)
                    }}
                  />
                </label>
              )}
              {t.modules.includes('D17') && showText && (
                <p className="hint">{rules.modules.find((m) => m.id === 'D17')?.note}</p>
              )}
              {t.notes.length > 0 && <p className="hint">{t.notes.join('；')}</p>}
            </section>
          )
        })}
      </div>
      {picking && (
        <UnitPicker
          target={picking}
          rules={rules}
          photos={photos}
          si={si}
          onPick={(unit) => {
            setSlot(picking.table, picking.slot, unit)
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  )
}
