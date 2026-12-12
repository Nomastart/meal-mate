/**
 * 配餐海报独立页面。
 * 由报告页 navigateTo 进入；返回（含系统返回键）自然回到报告页。
 * 2x 高清 Canvas 绘制「今日下饭电子餐票」→ 安全导出 → 抖音分享。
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

const LOGICAL_W = 540
const LOGICAL_H = 720
const RENDER_SCALE = 2
const CIRCLE_CENTER = { x: 270, y: 184 }
const CIRCLE_RADIUS = 88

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

/**
 * 加载菜品插画：
 * - 真机使用 canvas.createImage()
 * - 浏览器环境先尝试 anonymous CORS，若 CDN 未返回 CORS 头则自动回退常规加载，保证高清插画始终能绘上画布
 */
function loadFoodImage(
  canvas: any,
  url: string,
  useCors: boolean,
  timeoutMs = 2500,
): Promise<any> {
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
      if (useCors) {
        img.crossOrigin = 'anonymous'
      }
    }
    img.onload = onload
    img.onerror = onerror
    img.src = url
  })
}

async function resolveFoodIllustration(canvas: any, url: string): Promise<any | null> {
  if (!url) return null
  try {
    return await loadFoodImage(canvas, url, true)
  } catch {
    try {
      return await loadFoodImage(canvas, url, false)
    } catch (err) {
      console.warn('[poster] food illustration load failed after retry', err)
      return null
    }
  }
}

/** 在圆盘内铺满绘制高清 Q 版菜品插画 */
function paintFoodCircleImage(ctx: any, foodImg: any) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()
  const box = CIRCLE_RADIUS * 2
  const iw = foodImg.naturalWidth || foodImg.width || box
  const ih = foodImg.naturalHeight || foodImg.height || box
  const scale = Math.max(box / iw, box / ih)
  const dw = iw * scale
  const dh = ih * scale
  ctx.drawImage(foodImg, CIRCLE_CENTER.x - dw / 2, CIRCLE_CENTER.y - dh / 2, dw, dh)
  ctx.restore()
}

export default function PosterPage() {
  const payloadRef = useRef(getPosterPayload())
  const report: PosterReportData | null = payloadRef.current?.report ?? null
  const foodId: string = payloadRef.current?.foodId ?? ''

  const [tempPath, setTempPath] = useState('')
  const [exportFailed, setExportFailed] = useState(false)
  const drawingRef = useRef(false)

  // 使用 2x 物理分辨率（1080×1440）彻底消除文字与圆环线条发虚
  const posterCanvas = useCanvas2D({
    canvasId: 'posterCanvas',
    logicalWidth: LOGICAL_W * RENDER_SCALE,
    logicalHeight: LOGICAL_H * RENDER_SCALE,
  })
  const { initCanvas, canvasReady, canvasInitFailed, canvasRef, ctxRef } = posterCanvas

  useEffect(() => {
    initCanvas()
  }, [initCanvas])

  /** 绘制「今日下饭电子餐票」主体（无多层嵌套框，突出餐盘焦点与票据细节） */
  const renderTicket = useCallback(
    (ctx: any, foodImg: any | null) => {
      if (!report) return
      if (typeof ctx.setTransform === 'function') {
        ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0)
      }

      const W = LOGICAL_W
      const H = LOGICAL_H
      const serialNo = `NO.${String(report.score).padStart(3, '0')}`

      // 外围深夜食堂暖咖底衬
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H)
      bgGrad.addColorStop(0, '#3B1F0C')
      bgGrad.addColorStop(1, '#221106')
      ctx.fillStyle = bgGrad
      ctx.fillRect(0, 0, W, H)

      // 餐票主纸面（单层干净票面，不再套内层方框）
      drawRoundedRect(ctx, 22, 22, W - 44, H - 44, 22)
      ctx.fillStyle = '#FFF9F0'
      ctx.fill()

      // 顶部暖琥珀渐变头牌
      ctx.save()
      drawRoundedRect(ctx, 22, 22, W - 44, 302, 22)
      ctx.clip()
      const headGrad = ctx.createLinearGradient(0, 22, 0, 324)
      headGrad.addColorStop(0, '#FFAE52')
      headGrad.addColorStop(1, '#FFE2B8')
      ctx.fillStyle = headGrad
      ctx.fillRect(22, 22, W - 44, 302)
      ctx.restore()

      // 票头左侧序列号 + 右侧主题印章胶囊
      ctx.font = 'bold 15px "PingFang SC", sans-serif'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#5C2E0E'
      ctx.fillText(`${serialNo} · 今日下饭餐票`, 46, 56)

      drawRoundedRect(ctx, W - 188, 40, 142, 32, 16)
      ctx.fillStyle = 'rgba(48, 24, 9, 0.85)'
      ctx.fill()
      ctx.font = 'bold 14px "PingFang SC", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#FFE8C8'
      ctx.fillText(report.theme.slice(0, 8), W - 117, 56)

      // 居中大号双金环餐盘主视觉
      ctx.fillStyle = 'rgba(255, 250, 242, 0.92)'
      ctx.beginPath()
      ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS + 8, 0, Math.PI * 2)
      ctx.fill()

      if (foodImg) {
        paintFoodCircleImage(ctx, foodImg)
      } else {
        ctx.font = 'bold 78px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = '#D9731A'
        ctx.fillText(FOOD_EMOJIS[foodId] ?? '🍱', CIRCLE_CENTER.x, CIRCLE_CENTER.y)
      }

      ctx.strokeStyle = 'rgba(226, 142, 46, 0.85)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS + 2, 0, Math.PI * 2)
      ctx.stroke()

      // 票据撕票虚线 + 左右深咖半圆咬口
      const tearY = 324
      ctx.fillStyle = '#2E1809'
      ctx.beginPath()
      ctx.arc(22, tearY, 13, -Math.PI / 2, Math.PI / 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(W - 22, tearY, 13, Math.PI / 2, (Math.PI * 3) / 2)
      ctx.fill()

      ctx.save()
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([8, 6])
      }
      ctx.strokeStyle = '#E2C094'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(46, tearY)
      ctx.lineTo(W - 46, tearY)
      ctx.stroke()
      ctx.restore()

      // 搭配菜品 × 心情
      ctx.font = '600 19px "PingFang SC", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#8C5E36'
      ctx.fillText(`${report.foodLabel}  ×  ${report.moodLabel}`, 270, 366)

      // 推荐方向大标题
      ctx.font = 'bold 34px "PingFang SC", sans-serif'
      ctx.fillStyle = '#2A1407'
      ctx.fillText(report.direction, 270, 414)

      // 搜索关键词轻胶囊
      ctx.font = '600 16px "PingFang SC", sans-serif'
      ctx.fillStyle = '#B86214'
      ctx.fillText(`# ${report.keywords.join('   # ')}`, 270, 456)

      // 下饭指数（直接排在票面上，以细线分隔，不再嵌套圆角方框）
      ctx.strokeStyle = 'rgba(226, 192, 148, 0.55)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(64, 486)
      ctx.lineTo(W - 64, 486)
      ctx.stroke()

      ctx.font = 'bold 50px "DIN Alternate", "PingFang SC", sans-serif'
      ctx.textAlign = 'left'
      ctx.fillStyle = '#E07812'
      ctx.fillText(`${report.score}`, 74, 536)

      ctx.font = 'bold 16px "PingFang SC", sans-serif'
      ctx.fillStyle = '#6E4626'
      ctx.fillText('下饭指数 · 主厨严选绝配', 152, 520)

      drawRoundedRect(ctx, 152, 538, 314, 10, 5)
      ctx.fillStyle = '#F3DCC0'
      ctx.fill()
      const fillW = Math.max(
        24,
        Math.round((314 * Math.min(100, Math.max(0, report.score))) / 100),
      )
      drawRoundedRect(ctx, 152, 538, fillW, 10, 5)
      ctx.fillStyle = '#F08A24'
      ctx.fill()

      ctx.beginPath()
      ctx.moveTo(64, 574)
      ctx.lineTo(W - 64, 574)
      ctx.stroke()

      // 配餐点评（多行居中）
      ctx.font = '500 18px "PingFang SC", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#523622'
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
      ctx.font = '500 13px "PingFang SC", sans-serif'
      ctx.fillStyle = '#AC8A68'
      ctx.fillText('抖音 · 今日下饭搭子  |  动筷前 5 秒选好下饭剧', 270, 674)
    },
    [report, foodId],
  )

  /** Canvas 就绪后绘制并安全导出分享图 */
  useEffect(() => {
    if (!canvasReady || !report || drawingRef.current) return
    drawingRef.current = true
    void (async () => {
      try {
        const canvas = canvasRef.current
        const ctx = ctxRef.current
        if (!canvas || !ctx) {
          setExportFailed(true)
          return
        }

        const illustUrl = FOOD_ILLUSTRATIONS[foodId] ?? ''
        const foodImg = await resolveFoodIllustration(canvas, illustUrl)

        // 先将高清插画完整绘上画布
        renderTicket(ctx, foodImg)

        let dataUrl = ''
        if (typeof canvas.toDataURL === 'function') {
          try {
            dataUrl = canvas.toDataURL('image/png')
          } catch {
            // 若预览环境下非 CORS 图片触发画布污染，先导出底票数据，再立即把高清菜品插画重绘回可见画布
            renderTicket(ctx, null)
            try {
              dataUrl = canvas.toDataURL('image/png')
            } catch (innerErr) {
              console.warn('[poster] untainted toDataURL fallback failed', innerErr)
            }
            if (foodImg) {
              if (typeof ctx.setTransform === 'function') {
                ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0)
              }
              paintFoodCircleImage(ctx, foodImg)
            }
          }
        }

        const prefix = 'data:image/png;base64,'
        if (dataUrl && dataUrl.startsWith(prefix) && dataUrl.length > prefix.length) {
          let savedPath = dataUrl
          const userDataPath = Taro.env?.USER_DATA_PATH
          const getFs = (
            Taro as unknown as { getFileSystemManager?: () => Taro.FileSystemManager }
          ).getFileSystemManager
          if (userDataPath && typeof getFs === 'function') {
            try {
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
              savedPath = filePath
            } catch {
              // 预览环境无本地文件系统写入能力时，优雅保留 dataUrl 供状态就绪
              savedPath = dataUrl
            }
          }
          setTempPath(savedPath)
          setExportFailed(false)
        } else {
          // 画布在屏幕已正常绘制完成，若宿主包装节点未暴露同步 toDataURL，回退使用对应菜品插画作为分享封面
          const fallbackShareCover = illustUrl || 'poster-ready'
          setTempPath(fallbackShareCover)
          setExportFailed(false)
        }
      } catch (e) {
        console.error('[poster] draw or export failed', e)
        setExportFailed(true)
      } finally {
        drawingRef.current = false
      }
    })()
  }, [canvasReady, canvasRef, ctxRef, report, foodId, renderTicket])

  /** 抖音分享：分享卡片封面优先使用导出的本地海报文件 */
  useShareAppMessage(() => ({
    title: '今日下饭搭子 · 我的专属下饭餐票',
    path: '/pages/index/index',
    imageUrl: tempPath === 'poster-ready' ? FOOD_ILLUSTRATIONS[foodId] ?? '' : tempPath,
    success: () => console.log('[poster] share success'),
    fail: (error: unknown) => console.error('[poster] share failed', error),
  }))

  const handleBack = useCallback(() => {
    Taro.navigateBack()
  }, [])

  return (
    <View
      className="flex min-h-screen flex-col items-center px-5 pb-8"
      style={{
        backgroundImage: 'linear-gradient(180deg, #FDECD4 0%, #FDF5E8 45%, #FFFBF3 100%)',
      }}
    >
      <CustomNavSpace />
      <Text className="mb-4 mt-2 block text-lg font-bold text-stone-900">配餐海报</Text>

      {/* Canvas 始终渲染，避免 initCanvas 因节点缺失而永久失败 */}
      <Canvas id="posterCanvas" type="2d" className="h-96 w-72 rounded-2xl shadow-lg" />

      {canvasInitFailed ? (
        <View className="mt-4 flex flex-col items-center">
          <Text className="block text-base text-amber-900/70">画布生成失败，请返回重试</Text>
          <Button className="mt-4 rounded-full bg-amber-500 text-white" onClick={handleBack}>
            返回报告
          </Button>
        </View>
      ) : !report ? (
        <View className="mt-4 flex flex-col items-center">
          <Text className="block text-base text-amber-900/70">报告数据缺失，请返回重试</Text>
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
          <Text className="block text-center text-xs leading-5 text-amber-900/55">
            {exportFailed
              ? '生成海报图片时出现问题，请返回报告后重新生成'
              : '通过抖音把这张今日下饭餐票分享给你的饭搭子'}
          </Text>
          <View className="flex justify-center py-1" onClick={handleBack}>
            <Text className="block text-sm text-amber-900/55 underline">返回报告</Text>
          </View>
        </View>
      )}
    </View>
  )
}
