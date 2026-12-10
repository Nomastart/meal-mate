/**
 * 配餐海报独立页面。
 * 由报告页 navigateTo 进入；返回（含系统返回键）自然回到报告页。
 * Canvas V2 绘制 → toDataURL 导出 → 抖音分享。
 */
import Taro, { useShareAppMessage } from '@tarojs/taro'
import { View, Text, Canvas } from '@tarojs/components'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@open-dy/vibecoding-sdk-taro/ui/button'
import { useCanvas2D } from '@/lib/canvas-game'
import { getPosterPayload, FOOD_ILLUSTRATIONS, FOOD_EMOJIS, type PosterReportData } from '@/lib/poster-store'

const CIRCLE_CENTER = { x: 270, y: 160 }
const CIRCLE_RADIUS = 84

/** 加载菜品插画：真机用 canvas.createImage，H5 预览回退浏览器 Image */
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
    const onload = () => { clearTimeout(timer); finish(img, true) }
    const onerror = () => { clearTimeout(timer); finish(null, false) }

    let img: any
    if (typeof canvas?.createImage === 'function') {
      img = canvas.createImage()
    } else {
      const Ctor = (globalThis as any).Image
      if (!Ctor) { clearTimeout(timer); reject(new Error('no image api')); return }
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
  const [ready, setReady] = useState(false)
  const drawingRef = useRef(false)

  const posterCanvas = useCanvas2D({
    canvasId: 'posterCanvas',
    logicalWidth: 540,
    logicalHeight: 720,
  })

  useEffect(() => {
    posterCanvas.initCanvas()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 绘制海报：菜品插画成功用插画，失败回退 emoji */
  const drawPoster = useCallback(async () => {
    const canvas = posterCanvas.canvasRef.current
    const ctx = posterCanvas.ctxRef.current
    if (!canvas || !ctx || !report || drawingRef.current) return
    drawingRef.current = true
    try {
      // 先加载菜品插画（超时/失败回退 emoji），保证圆区内容与所选菜品对应
      let foodImg: any = null
      const illustUrl = FOOD_ILLUSTRATIONS[foodId] ?? ''
      if (illustUrl) {
        try {
          foodImg = await loadFoodImage(canvas, illustUrl)
        } catch (e) {
          console.warn('[poster] food illustration load failed, fallback to emoji', e)
        }
      }

      const W = 540
      const H = 720

      // 背景
      ctx.fillStyle = '#FFF6EC'
      ctx.fillRect(0, 0, W, H)

      // 顶部暖色渐变
      const grad = ctx.createLinearGradient(0, 0, 0, 320)
      grad.addColorStop(0, '#FFB25C')
      grad.addColorStop(1, '#FFE0B8')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, W, 320)

      // 圆形底 + 菜品插画（或 emoji 兜底）
      ctx.fillStyle = 'rgba(255,255,255,0.6)'
      ctx.beginPath()
      ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS + 6, 0, Math.PI * 2)
      ctx.fill()

      if (foodImg) {
        // cover 模式：按圆区内接正方形裁剪绘制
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
        ctx.font = 'bold 64px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = '#D9731A'
        ctx.fillText(FOOD_EMOJIS[foodId] ?? '🍱', CIRCLE_CENTER.x, CIRCLE_CENTER.y)
      }

      // 标题
      ctx.fillStyle = '#3A200E'
      ctx.font = 'bold 38px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('今日下饭搭子', 270, 355)

      // 搭配信息
      ctx.font = '20px sans-serif'
      ctx.fillStyle = '#8A6A4A'
      ctx.fillText(`${report.foodLabel} × ${report.moodLabel}`, 270, 400)

      // 推荐方向
      ctx.font = 'bold 28px sans-serif'
      ctx.fillStyle = '#D9731A'
      ctx.fillText(report.direction, 270, 455)

      // 关键词
      ctx.font = '18px sans-serif'
      ctx.fillStyle = '#6B4E2E'
      ctx.fillText(`搜索关键词：${report.keywords.join(' · ')}`, 270, 498)

      // 下饭指数
      ctx.font = 'bold 58px sans-serif'
      ctx.fillStyle = '#E58A2E'
      ctx.fillText(`${report.score}`, 215, 568)
      ctx.font = '18px sans-serif'
      ctx.fillStyle = '#8A6A4A'
      ctx.fillText('下饭指数', 285, 568)

      // 点评（支持换行）
      ctx.font = '18px sans-serif'
      ctx.fillStyle = '#5A4030'
      const maxCharsPerLine = 36
      const lines: string[] = []
      let remain = report.comment
      while (remain.length > 0) {
        if (remain.length <= maxCharsPerLine) {
          lines.push(remain)
          break
        }
        lines.push(remain.slice(0, maxCharsPerLine))
        remain = remain.slice(maxCharsPerLine)
      }
      lines.forEach((line, i) => {
        ctx.fillText(line, 270, 620 + i * 28)
      })

      // 底部
      ctx.font = '14px sans-serif'
      ctx.fillStyle = '#B09476'
      ctx.fillText('来自抖音 · 今日下饭搭子', 270, 700)

      setReady(true)
    } finally {
      drawingRef.current = false
    }
  }, [posterCanvas.canvasRef, posterCanvas.ctxRef, report, foodId])

  /** Canvas 就绪后绘制并导出 PNG */
  useEffect(() => {
    if (!posterCanvas.canvasReady || !report) return
    void (async () => {
      await drawPoster()
      const canvas = posterCanvas.canvasRef.current
      if (!canvas || typeof canvas.toDataURL !== 'function') {
        console.error('[poster] canvas toDataURL unavailable')
        setExportFailed(true)
        return
      }
      try {
        const dataUrl = canvas.toDataURL('image/png')
        const prefix = 'data:image/png;base64,'
        if (!dataUrl.startsWith(prefix) || dataUrl.length <= prefix.length) {
          throw new Error('Canvas 未生成有效 PNG')
        }
        const fs = Taro.getFileSystemManager()
        const filePath = `${Taro.env.USER_DATA_PATH}/meal-poster-${Date.now()}.png`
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
        setExportFailed(false)
      } catch (e) {
        console.error('[poster] export failed', e)
        setExportFailed(true)
      }
    })()
  }, [posterCanvas.canvasReady, posterCanvas.canvasRef, report, drawPoster])

  /** 抖音分享：分享小程序卡片，封面用 Canvas 生成的海报图 */
  useShareAppMessage(() => ({
    title: '今日下饭搭子 · 我的下饭报告',
    path: '/pages/index/index',
    imageUrl: tempPath,
    success: () => console.log('[poster] share success'),
    fail: (error: unknown) => console.error('[poster] share failed', error),
  }))

  const handleBack = useCallback(() => {
    Taro.navigateBack()
  }, [])

  return (
    <View className="flex min-h-screen flex-col items-center bg-amber-50 px-5 pb-8 pt-4">
      <Text className="mb-4 block text-lg font-bold text-stone-900">配餐海报</Text>

      {/* Canvas 始终渲染，避免 initCanvas 因节点缺失而永久失败 */}
      <Canvas id="posterCanvas" type="2d" className="h-96 w-72 rounded-2xl shadow-lg" />

      {posterCanvas.canvasInitFailed ? (
        <View className="mt-4 flex flex-col items-center">
          <Text className="block text-base text-stone-500">画布生成失败，请返回重试</Text>
          <Button className="mt-4 rounded-full bg-amber-500 text-white" onClick={handleBack}>返回报告</Button>
        </View>
      ) : !report ? (
        <View className="mt-4 flex flex-col items-center">
          <Text className="block text-base text-stone-500">报告数据缺失，请返回重试</Text>
          <Button className="mt-4 rounded-full bg-amber-500 text-white" onClick={handleBack}>返回报告</Button>
        </View>
      ) : (
        <View className="mt-6 flex w-full flex-col gap-3">
          <Button
            openType="share"
            className={
              tempPath
                ? 'w-full rounded-full bg-amber-500 text-base font-semibold text-white'
                : 'w-full rounded-full bg-amber-300 text-base font-semibold text-white'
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
              : '通过抖音把这份下饭报告分享给你的饭搭子'}
          </Text>
          <View className="flex justify-center" onClick={handleBack}>
            <Text className="block text-sm text-stone-400 underline">返回报告</Text>
          </View>
        </View>
      )}
    </View>
  )
}
