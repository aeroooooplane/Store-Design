import { useState } from 'react'
/** A failed derivative falls back to the source; failed source keeps the card usable. */
export function ModelThumbnail({
  src,
  fallback,
}: {
  src: string | null | undefined
  fallback: string | null | undefined
}) {
  const [failed, setFailed] = useState<string[]>([])
  const url = [src, fallback].find((value) => value && !failed.includes(value))
  return url ? (
    <img
      className="model-thumbnail"
      src={url}
      alt=""
      width={72}
      height={54}
      loading="lazy"
      decoding="async"
      onError={() => setFailed((before) => [...before, url])}
    />
  ) : (
    <span className="model-row-empty" aria-hidden="true" />
  )
}
