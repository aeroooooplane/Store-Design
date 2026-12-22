// 本机素材不随代码上传。接入资源库后运行 node tools/library/build-screen-loops.mjs [ffmpeg路径]。
import { execFileSync } from 'node:child_process'
import { mkdirSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = join(root, 'apps/web/public/screen-loops')
mkdirSync(output, { recursive: true })
for (const [direction, name, scale] of [
  ['landscape', '横屏', '448:252'],
  ['portrait', '竖屏', '252:448'],
]) {
  const source = join(root, '资源库', '12_广告机播放素材', '广告机' + name + '素材.mp4')
  const target = join(output, direction + '.mp4')
  const temp = target + '.tmp.mp4'
  // 保持比例居中取景，保留整条片子的时长。每两秒一个关键帧，关闭音轨。
  execFileSync(process.argv[2] ?? 'ffmpeg', [
    '-v', 'error', '-threads', '3', '-i', source, '-an',
    '-vf', 'fps=10,scale=' + scale + ':force_original_aspect_ratio=increase:flags=lanczos,crop=' + scale + ',setsar=1',
    '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-threads', '3', '-preset', 'medium',
    '-crf', '29', '-maxrate', '280k', '-bufsize', '420k', '-g', '20',
    '-map_metadata', '-1', '-movflags', '+faststart', '-y', temp,
  ], { stdio: 'inherit' })
  renameSync(temp, target)
}
