import { expect, it } from 'vitest'
import { trayName } from './tray-name.ts'

it.each([
  ['Luna A', 'Luna Ultra + Luna Pro', 'Luna A'],
  ['Luna B', 'Luna Ultra + 创作者', 'Luna B'],
  ['Luna C', 'Luna Pro + Mic Pro', 'Luna C'],
  ['GO Ultra HK', 'GO Ultra Hello Kitty', 'Kitty'],
  ['scene-GO Ultra HK', 'GO Ultra Hello Kitty · 场景托盘', 'Kitty·场景'],
  ['scene-Luna Ultra', 'Luna Ultra · 场景托盘', 'Luna·场景'],
  ['scene-X6', 'X6 · 场景托盘', 'X6·场景'],
  ['scene-X6-opt', 'X6 · 场景托盘优化版（打样）', 'X6·场景优化'],
  ['hero-X5', 'X5 · 旧明星托盘', 'X5·旧明星'],
  ['future', '新款', '新款'],
])('%s 使用可区分的托盘短名', (id, label, expected) => {
  expect(trayName(id, label)).toBe(expected)
})
