const shortNames = new Map<string, string>([
  ['Luna A', 'Luna A'],
  ['Luna B', 'Luna B'],
  ['Luna C', 'Luna C'],
  ['GO Ultra HK', 'Kitty'],
  ['scene-GO Ultra HK', 'Kitty·场景'],
  ['scene-Luna Ultra', 'Luna·场景'],
  ['scene-X6-opt', 'X6·场景优化'],
  ['GO Ultra-v1', 'GO Ultra·旧版'],
  ['Flow2', 'Flow2/Pro'],
])

/** Short card captions. Catalog IDs and the full labels used for details stay independent. */
export function trayName(id: string | null, label: string): string {
  return (
    (id && shortNames.get(id)) ??
    label.replace(/\s*·\s*场景托盘$/, '·场景').replace(/\s*·\s*旧明星托盘$/, '·旧明星')
  )
}
