import { useEffect, useRef, useState } from 'react'
import type { Dispatch } from 'react'
import type { LayoutItem } from '@store/shared'
import { apiHref } from '../../../api/deployment.ts'
import type { EditorAction } from '../editor-state.ts'
import { uploadArtwork } from './api.ts'
import { ARTWORK_ACCEPT, prepareArtworkFile } from './prepare-image.ts'
import './model-artwork.css'

export function ModelArtworkEditor({
  item,
  projectId,
  dispatch,
  onBusyChange,
  spaceHeight,
}: {
  item: LayoutItem
  projectId: string
  dispatch: Dispatch<EditorAction>
  spaceHeight?: number
  onBusyChange?: ((busy: boolean) => void) | undefined
}) {
  const input = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const disabled = item.locked || busy

  async function upload(files: File[]) {
    if (item.locked || inFlight.current || !files.length) return
    if (files.length !== 1) {
      setError('请一次上传一个画面')
      return
    }
    const file = files[0]!
    inFlight.current = true
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    try {
      const blob = await prepareArtworkFile(file)
      if (!alive.current) return
      const name =
        (file.name || '粘贴图片').slice(0, 190) + (/\.pdf$/i.test(file.name) ? '（第1页）' : '')
      const artwork = await uploadArtwork(projectId, name, blob)
      if (alive.current) dispatch({ type: 'setArtwork', id: item.id, artwork, spaceHeight })
    } catch (caught) {
      if (alive.current) setError(caught instanceof Error ? caught.message : '上传失败，请重试')
    } finally {
      inFlight.current = false
      if (alive.current) {
        setBusy(false)
        onBusyChange?.(false)
      }
    }
  }

  async function paste() {
    setError('')
    try {
      if (!navigator.clipboard?.read) throw new Error('请复制图片后，点击上传区域并按Ctrl+V')
      const contents = await navigator.clipboard.read()
      const image = contents.find((c) => c.types.some((t) => t.startsWith('image/')))
      const type = image?.types.find((t) => ['image/png', 'image/jpeg', 'image/webp'].includes(t))
      if (!image || !type)
        throw new Error('剪贴板没有可用图片，请复制图片后按Ctrl+V，或选择电脑文件')
      await upload([new File([await image.getType(type)], '粘贴图片', { type })])
    } catch (caught) {
      if (alive.current)
        setError(caught instanceof Error ? caught.message : '无法读取剪贴板，请在上传区域按Ctrl+V')
    }
  }

  return (
    <section className="model-artwork" aria-label="自定义画面">
      <h4>自定义画面</h4>
      <div
        className={`model-artwork-drop${dragging ? ' is-dragging' : ''}`}
        tabIndex={disabled ? -1 : 0}
        aria-label="画面上传区，可粘贴图片或拖入文件"
        aria-busy={busy}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files)
          if (files.length) {
            event.preventDefault()
            event.stopPropagation()
            void upload(files)
          }
        }}
        onDragOver={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setDragging(false)
          void upload(Array.from(event.dataTransfer.files))
        }}
      >
        {item.artwork ? (
          <img
            src={apiHref(`/api/v1/model-artwork/${item.artwork.fileId}`)}
            alt="当前自定义画面预览"
          />
        ) : null}
        <p>{busy ? '正在处理并上传…' : '拖入文件，或复制图片后在此粘贴（Ctrl+V）'}</p>
        <div className="model-artwork-actions">
          <button type="button" disabled={disabled} onClick={() => input.current?.click()}>
            选择电脑文件
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              void paste()
            }}
          >
            粘贴图片
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept={ARTWORK_ACCEPT}
          hidden
          disabled={disabled}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            void upload(files)
          }}
        />
      </div>
      <p className="hint">支持PNG、JPG、WebP及PDF（第1页），不超过16 MiB。</p>
      {item.artwork ? (
        <>
          <p className="model-artwork-name">{item.artwork.name}</p>
          <label className="field-row">
            画面适配
            <select
              disabled={disabled}
              value={item.artwork.fit}
              onChange={(event) => {
                if (item.artwork)
                  dispatch({
                    type: 'setArtwork',
                    id: item.id,
                    artwork: {
                      ...item.artwork,
                      fit: event.target.value === 'cover' ? 'cover' : 'contain',
                    },
                  })
              }}
            >
              <option value="contain">完整显示</option>
              <option value="cover">铺满裁切</option>
            </select>
          </label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => dispatch({ type: 'setArtwork', id: item.id, artwork: null })}
          >
            恢复默认画面
          </button>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="model-artwork-error">
          {error}
        </p>
      ) : null}
    </section>
  )
}
