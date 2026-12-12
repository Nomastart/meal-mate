/**
 * 配餐海报独立页面。
 * 由报告页 navigateTo 进入；返回（含系统返回键）自然回到报告页。
 * Canvas V2 绘制「今日下饭电子餐票」→ toDataURL 导出 → 抖音分享。
 */
import Taro, { useShareAppMessage } from '@tarojs/taro'
import { View, Text, Canvas } from '@tarojs/components'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@open-dy/vibecoding-sdk-taro/ui/button'
import { CustomNavSpace } from '@/components/custom-nav-space'
import { useCanvas2D } from '@/lib/canvas-game'
import {
  getPosterPayload,
  FOOD_ILLUSTRATIONS,
  FOOD_EMOJIS,
  type PosterReportData,
} from '@/lib/poster-store'

const CIRCLE_CENTER = { x: 270, y: 176 }
const CIRCLE_RADIUS = 78

function drawRoundedRect(
  ctx: any,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

/** 加载菜品插画：真机用 canvas.createImage，预览回退浏览器 Image */
function loadFoodImage(canvas: any, url: string, timeoutMs = 2500): Promise<any> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (img: any, ok: boolean) => {
      if (settled) return
      settled = true
      if (ok) {
        resolve(img)
      } else {
        reject(new Error('image load failed'))
      }
    }
    const timer = setTimeout(() => finish(null, false), timeoutMs)
    const onload = () => {
      clearTimeout(timer)
      finish(img, true)
    }
    const onerror = () => {
      clearTimeout(timer)
      finish(null, false)
    }

    let img: any
    if (typeof canvas?.createImage === 'function') {
      img = canvas.createImage()
    } else {
      const Ctor = (globalThis as any).Image
      if (!Ctor) {
        clearTimeout(timer)
        reject(new Error('no image api'))
        return
      }
      img = new Ctor()
      img.crossOrigin = 'anonymous'
    }
    img.onload = onload
    img.onerror = onerror
    img.src = url
  })
}

export default function PosterPage() {
  const payloadRef = useRef(getPosterPayload())
  const report: PosterReportData | null = payloadRef.current?.report ?? null
  const foodId: string = payloadRef.current?.foodId ?? ''

  const [tempPath, setTempPath] = useState('')
  const [exportFailed, setExportFailed] = useState(false)
  const drawingRef = useRef(false)

  const posterCanvas = useCanvas2D({
    canvasId: 'posterCanvas',
    logicalWidth: 540,
    logicalHeight: 720,
  })
  const { initCanvas, canvasReady, canvasInitFailed, canvasRef, ctxRef } = posterCanvas

  useEffect(() => {
    initCanvas()
  }, [initCanvas])

  /** 绘制「今日下饭电子餐票」海报：菜品插画成功用插画，失败回退 emoji */
  const drawPoster = useCallback(async (allowRemoteImage = true) => {
    const canvas = canvasRef.current
    const ctx = ctxRef.current
    if (!canvas || !ctx || !report || drawingRef.current) return
    drawingRef.current = true
    try {
      let foodImg: any = null
      const illustUrl = allowRemoteImage ? FOOD_ILLUSTRATIONS[foodId] ?? '' : ''
      if (illustUrl) {
        try {
          foodImg = await loadFoodImage(canvas, illustUrl)
        } catch (e) {
          console.warn('[poster] food illustration load failed, fallback to emoji', e)
        }
      }

      const W = 540
      const H = 720

      // 外层暖琥珀底纹
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H)
      bgGrad.addColorStop(0, '#3D210E')
      bgGrad.addColorStop(1, '#261408')
      ctx.fillStyle = bgGrad
      ctx.fillRect(0, 0, W, H)

      // 内部奶油餐票主体
      drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 24)
      ctx.fillStyle = '#FFF9F0'
      ctx.fill()

      // 餐票顶部暖杏渐变头牌
      ctx.save()
      drawRoundedRect(ctx, 24, 24, W - 48, 286, 24)
      ctx.clip()
      const headGrad = ctx.createLinearGradient(0, 24, 0, 310)
      headGrad.addColorStop(0, '#FFB55E')
      headGrad.addColorStop(1, '#FFE4BE')
      ctx.fillStyle = headGrad
      ctx.fillRect(24, 24, W - 48, 286)
      ctx.restore()

      // 票头编号与主题胶囊
      ctx.font = 'bold 16px sans-serif'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#6E3B14'
      ctx.fillText('MEAL BUDDY · 今日下饭餐票', 48, 58)

      drawRoundedRect(ctx, W - 196, 42, 148, 32, 16)
      ctx.fillStyle = 'rgba(58, 32, 14, 0.82)'
      ctx.fill()
      ctx.font = 'bold 15px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#FFE5C2'
      ctx.fillText(report.theme.slice(0, 8), W - 122, 58)

      // 双层暖金圆环 + 菜品插画
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)'
      ctx.beginPath()
      ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS + 10, 0, Math.PI * 2)
      ctx.fill()

      ctx.strokeStyle = '#E89B42'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS + 4, 0, Math.PI * 2)
      ctx.stroke()

      if (foodImg) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS, 0, Math.PI * 2)
        ctx.closePath()
        ctx.clip()
        const box = CIRCLE_RADIUS * 2
        const iw = foodImg.width || box
        const ih = foodImg.height || box
        const scale = Math.max(box / iw, box / ih)
        const dw = iw * scale
        const dh = ih * scale
        ctx.drawImage(foodImg, CIRCLE_CENTER.x - dw / 2, CIRCLE_CENTER.y - dh / 2, dw, dh)
        ctx.restore()
      } else {
        ctx.font = 'bold 62px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = '#D9731A'
        ctx.fillText(FOOD_EMOJIS[foodId] ?? '🍱', CIRCLE_CENTER.x, CIRCLE_CENTER.y)
      }

      // 餐票两侧半圆撕口 + 虚线分割
      const tearY = 310
      ctx.fillStyle = '#311A0B'
      ctx.beginPath()
      ctx.arc(24, tearY, 14, -Math.PI / 2, Math.PI / 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(W - 24, tearY, 14, Math.PI / 2, (Math.PI * 3) / 2)
      ctx.fill()

      ctx.save()
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([8, 6])
      }
      ctx.strokeStyle = '#E5C69F'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(48, tearY)
      ctx.lineTo(W - 48, tearY)
      ctx.stroke()
      ctx.restore()

      // 搭配组合副标
      ctx.font = '500 20px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#8A6543'
      ctx.fillText(`${report.foodLabel} × ${report.moodLabel}`, 270, 354)

      // 推荐方向主标题
      ctx.font = 'bold 34px sans-serif'
      ctx.fillStyle = '#2F180A'
      ctx.fillText(report.direction, 270, 404)

      // 关键词胶囊条
      drawRoundedRect(ctx, 64, 434, W - 128, 38, 19)
      ctx.fillStyle = '#FDEBD2'
      ctx.fill()
      ctx.font = '500 17px sans-serif'
      ctx.fillStyle = '#9C5414'
      ctx.fillText(`搜索词：${report.keywords.join(' · ')}`, 270, 453)

      // 下饭指数印章区
      drawRoundedRect(ctx, 64, 492, W - 128, 80, 16)
      ctx.fillStyle = '#FFF2DF'
      ctx.fill()
      ctx.strokeStyle = '#F3CFA0'
      ctx.lineWidth = 1
      ctx.stroke()

      ctx.font = 'bold 48px sans-serif'
      ctx.textAlign = 'left'
      ctx.fillStyle = '#E07A16'
      ctx.fillText(`${report.score}`, 92, 534)

      ctx.font = 'bold 17px sans-serif'
      ctx.fillStyle = '#6E492A'
      ctx.fillText('下饭指数', 164, 520)

      // 进度条底槽 + 填充
      drawRoundedRect(ctx, 164, 536, 284, 10, 5)
      ctx.fillStyle = '#F5DEC0'
      ctx.fill()
      const fillW = Math.max(20, Math.round((284 * Math.min(100, Math.max(0, report.score))) / 100))
      drawRoundedRect(ctx, 164, 536, fillW, 10, 5)
      ctx.fillStyle = '#F08C2B'
      ctx.fill()

      // 点评（自动多行居中折行）
      ctx.font = '18px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#5A4030'
      const maxCharsPerLine = 22
      const lines: string[] = []
      let remain = report.comment
      while (remain.length > 0 && lines.length < 2) {
        if (remain.length <= maxCharsPerLine) {
          lines.push(remain)
          break
        }
        lines.push(remain.slice(0, maxCharsPerLine))
        remain = remain.slice(maxCharsPerLine)
      }
      lines.forEach((line, i) => {
        ctx.fillText(line, 270, 608 + i * 26)
      })

      // 底部落款
      ctx.font = '14px sans-serif'
      ctx.fillStyle = '#B09070'
      ctx.fillText('抖音 · 今日下饭搭子  |  动筷前 5 秒选好下饭剧', 270, 672)
    } finally {
      drawingRef.current = false
    }
  }, [canvasRef, ctxRef, report, foodId])

  /** Canvas 就绪后绘制并导出 PNG */
  useEffect(() => {
    if (!canvasReady || !report) return
    void (async () => {
      await drawPoster(true)
      const canvas = canvasRef.current
      if (!canvas || typeof canvas.toDataURL !== 'function') {
        console.error('[poster] canvas toDataURL unavailable')
        setExportFailed(true)
        return
      }
      try {
        let dataUrl = ''
        try {
          dataUrl = canvas.toDataURL('image/png')
        } catch (taintErr) {
          console.warn('[poster] cross-origin image tainted canvas, redrawing with crest', taintErr)
          await drawPoster(false)
          dataUrl = canvas.toDataURL('image/png')
        }
        const prefix = 'data:image/png;base64,'
        if (!dataUrl.startsWith(prefix) || dataUrl.length <= prefix.length) {
          throw new Error('Canvas 未生成有效 PNG')
        }
        const userDataPath = Taro.env?.USER_DATA_PATH
        const getFs = (Taro as unknown as { getFileSystemManager?: () => Taro.FileSystemManager }).getFileSystemManager
        if (userDataPath && typeof getFs === 'function') {
          const fs = getFs()
          const filePath = `${userDataPath}/meal-poster-${Date.now()}.png`
          await new Promise<void>((resolve, reject) => {
            fs.writeFile({
              filePath,
              data: dataUrl.slice(prefix.length),
              encoding: 'base64',
              success: () => resolve(),
              fail: reject,
            })
          })
          setTempPath(filePath)
        } else {
          setTempPath(dataUrl)
        }
        setExportFailed(false)
      } catch (e) {
        console.error('[poster] export failed', e)
        setExportFailed(true)
      }
    })()
  }, [canvasReady, canvasRef, report, drawPoster])

  /** 抖音分享：分享卡片封面用 Canvas 生成的海报图 */
  useShareAppMessage(() => ({
    title: '今日下饭搭子 · 我的专属下饭餐票',
    path: '/pages/index/index',
    imageUrl: tempPath,
    success: () => console.log('[poster] share success'),
    fail: (error: unknown) => console.error('[poster] share failed', error),
  }))

  const handleBack = useCallback(() => {
    Taro.navigateBack()
  }, [])

  return (
    <View className="flex min-h-screen flex-col items-center px-5 pb-8" style={{ backgroundColor: '#FFFBF5' }}>
      <CustomNavSpace />
      <Text className="mb-4 mt-2 block text-lg font-bold text-stone-900">配餐海报</Text>

      {/* Canvas 始终渲染，避免 initCanvas 因节点缺失而永久失败 */}
      <Canvas id="posterCanvas" type="2d" className="h-96 w-72 rounded-2xl shadow-lg" />

      {canvasInitFailed ? (
        <View className="mt-4 flex flex-col items-center">
          <Text className="block text-base text-stone-500">画布生成失败，请返回重试</Text>
          <Button className="mt-4 rounded-full bg-amber-500 text-white" onClick={handleBack}>
            返回报告
          </Button>
        </View>
      ) : !report ? (
        <View className="mt-4 flex flex-col items-center">
          <Text className="block text-base text-stone-500">报告数据缺失，请返回重试</Text>
          <Button className="mt-4 rounded-full bg-amber-500 text-white" onClick={handleBack}>
            返回报告
          </Button>
        </View>
      ) : (
        <View className="mt-6 flex w-full flex-col gap-3">
          <Button
            openType="share"
            className={
              tempPath
                ? 'h-12 w-full rounded-full bg-amber-500 text-base font-semibold text-white'
                : 'h-12 w-full rounded-full bg-amber-300 text-base font-semibold text-white'
            }
            disabled={!tempPath}
          >
            {tempPath
              ? '分享给好友'
              : exportFailed
              ? '海报生成失败，返回重试'
              : '海报生成中…'}
          </Button>
          <Text className="block text-center text-xs leading-5 text-stone-400">
            {exportFailed
              ? '生成海报图片时出现问题，请返回报告后重新生成'
              : '通过抖音把这张今日下饭餐票分享给你的饭搭子'}
          </Text>
          <View className="flex justify-center py-1" onClick={handleBack}>
            <Text className="block text-sm text-stone-400 underline">返回报告</Text>
          </View>
        </View>
      )}
    </View>
  )
}
