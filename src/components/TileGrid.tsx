'use client'

// A grid of stat tiles that never clips a figure: `--across` (set in
// className) tiles in a row as long as the longest figure fits one, FitText
// shrinking it as far as 10px (about 6px a character, plus `pad`, the tile's
// padding and border); only then fewer.

export default function TileGrid({ figures, pad, gap, className, children }: {
  figures: string[]
  pad: number
  gap: number
  className: string
  children: React.ReactNode
}) {
  const need = Math.max(...figures.map(f => f.length)) * 6 + pad
  return (
    <div className={`grid ${className}`} style={{
      gap,
      gridTemplateColumns: `repeat(auto-fill,minmax(max(${need}px,calc((100% - (var(--across) - 1) * ${gap}px) / var(--across))),1fr))`,
    }}>
      {children}
    </div>
  )
}
