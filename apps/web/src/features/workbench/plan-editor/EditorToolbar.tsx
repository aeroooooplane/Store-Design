import type { Dispatch } from 'react'
import type { EditorAction } from '../editor-state.ts'
import { Redo2, Rotate3d, Undo2 } from 'lucide-react'
import {
  PartitionIcon,
  PlanViewIcon,
  SpacingIcon,
  SpaceIcon,
} from '../../../components/StoreIcons.tsx'
import './editor-toolbar.css'
import type { SaveState } from './useDraftAutosave.ts'

const SAVE_LABELS = {
  idle: '未修改',
  saving: '正在自动保存…',
  saved: '已自动保存',
  conflict: '草稿已被其他窗口修改',
  error: '草稿保存失败',
}

interface EditorToolbarProps {
  view: 'plan' | '3d'
  onSwitchView: (next: 'plan' | '3d') => void
  canUndo: boolean
  canRedo: boolean
  dispatch: Dispatch<EditorAction>
  saveState: SaveState
  /** 显示间距: clear distances around the 软装 props on the plan. */
  spacing: boolean
  onToggleSpacing: () => void
  /** 画空心隔板: the next drag on the plan draws a partition. */
  drawingFixture: boolean
  onToggleDrawFixture: () => void
  onEditSpace?: (() => void) | undefined
  editSpaceDisabled?: boolean | undefined
}

/** View tabs, undo / redo and the draft's save state. */
export function EditorToolbar({
  view,
  onSwitchView,
  canUndo,
  canRedo,
  dispatch,
  saveState,
  spacing,
  onToggleSpacing,
  drawingFixture,
  onToggleDrawFixture,
  onEditSpace,
  editSpaceDisabled,
}: EditorToolbarProps) {
  return (
    <div className="toolbar editor-toolbar">
      <div className="tabs" role="group" aria-label="视图">
        <button
          type="button"
          className="with-icon"
          aria-pressed={view === 'plan'}
          onClick={() => onSwitchView('plan')}
        >
          <PlanViewIcon size={16} aria-hidden="true" />
          平面
        </button>
        <button
          type="button"
          className="with-icon"
          aria-pressed={view === '3d'}
          onClick={() => onSwitchView('3d')}
        >
          <Rotate3d size={16} aria-hidden="true" />
          三维
        </button>
      </div>
      {view === 'plan' && (
        <button
          type="button"
          className="with-icon"
          aria-pressed={spacing}
          title="在平面上标出每件软装到最近软装或墙体的距离（100 mm–3 m）"
          onClick={onToggleSpacing}
        >
          <SpacingIcon size={16} aria-hidden="true" />
          显示间距
        </button>
      )}
      <span className="history-buttons">
        <button
          type="button"
          className="icon-button"
          aria-label="撤回"
          title="撤回（Ctrl+Z）"
          disabled={!canUndo}
          onClick={() => dispatch({ type: 'undo' })}
        >
          <Undo2 size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="重做"
          title="重做（Ctrl+Y）"
          disabled={!canRedo}
          onClick={() => dispatch({ type: 'redo' })}
        >
          <Redo2 size={16} aria-hidden="true" />
        </button>
      </span>
      <span className={`save-state ${saveState}`} role="status">
        {SAVE_LABELS[saveState]}
      </span>
      <div className="editor-wall-actions" role="group" aria-label="墙面与隔板">
        {onEditSpace && (
          <button
            type="button"
            className="with-icon"
            onClick={onEditSpace}
            disabled={editSpaceDisabled}
            title="打开当前空间设置"
          >
            <SpaceIcon size={16} aria-hidden="true" />
            修改空间
          </button>
        )}
        <button
          type="button"
          className="with-icon fixture-draw-button"
          aria-pressed={drawingFixture}
          title={
            view === 'plan' ? '修改空心隔板：拖出矩形，按住 Alt 暂停吸附' : '切到平面并修改空心隔板'
          }
          onClick={onToggleDrawFixture}
        >
          <PartitionIcon size={16} aria-hidden="true" />
          修改墙面
        </button>
      </div>
    </div>
  )
}
