/**
 * 配餐海报独立页面。
 * 由报告页 navigateTo 进入；返回（含系统返回键）自然回到报告页。
 * Canvas V2 绘制「今日下饭电子餐票」→ 安全导出 → 抖音分享。
 */
import Taro, { useShareAppMessage } from '@tarojs/taro'
import { View, Text, Canvas, Image } from '@tarojs/components'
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
const CIRCLE_CENTER = { x: 270, y: 180 }
const CIRCLE_RADIUS = 86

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

/** 加载菜品插画用于 Canvas 导出：真机走 canvas.createImage，浏览器侧启用 anonymous 防止污染画布 */
function loadCorsFoodImage(canvas: any, url: string, timeoutMs = 2000): Promise<any> {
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
  const illustUrl = FOOD_ILLUSTRATIONS[foodId] ?? ''

  const [tempPath, setTempPath] = useState('')
  const [exportFailed, setExportFailed] = useState(false)
  const [overlayImgFailed, setOverlayImgFailed] = useState(false)
  const drawingRef = useRef(false)

  // useCanvas2D 内部已在 useReady 中自动调用一次 initCanvas()，不重复在挂载 useEffect 中二次重置 canvas.width
  const posterCanvas = useCanvas2D({
    canvasId: 'posterCanvas',
    logicalWidth: LOGICAL_W,
    logicalHeight: LOGICAL_H,
  })
  const { canvasReady, canvasInitFailed, canvasRef, ctxRef } = posterCanvas

  /** 绘制「今日下饭电子餐票」主体 */
  const drawPoster = useCallback(async () => {
    const canvas = canvasRef.current
    const ctx = ctxRef.current
    if (!canvas || !ctx || !report || drawingRef.current) return
    drawingRef.current = true
    try {
      let foodImg: any = null
      if (illustUrl) {
        try {
          foodImg = await loadCorsFoodImage(canvas, illustUrl)
        } catch {
          // 跨域受限时保持画布干净，可见区由同坐标高清插画层承接，真机 createImage 不受浏览器 CORS 限制
          foodImg = null
        }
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

      // 餐票主纸面（干净单层票面，无嵌套内框）
      drawRoundedRect(ctx, 22, 22, W - 44, H - 44, 22)
      ctx.fillStyle = '#FFF9F0'
      ctx.fill()

      // 顶部暖琥珀渐变头牌
      ctx.save()
      drawRoundedRect(ctx, 22, 22, W - 44, 298, 22)
      ctx.clip()
      const headGrad = ctx.createLinearGradient(0, 22, 0, 320)
      headGrad.addColorStop(0, '#FFAE52')
      headGrad.addColorStop(1, '#FFE3BA')
      ctx.fillStyle = headGrad
      ctx.fillRect(22, 22, W - 44, 298)
      ctx.restore()

      // 票头左侧数字编号 + 右侧主题印章胶囊
      ctx.font = 'bold 16px sans-serif'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#5C2E0E'
      ctx.fillText(`${serialNo} · 今日下饭餐票`, 46, 56)

      drawRoundedRect(ctx, W - 190, 40, 144, 32, 16)
      ctx.fillStyle = 'rgba(48, 24, 9, 0.86)'
      ctx.fill()
      ctx.font = 'bold 15px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#FFE8C8'
      ctx.fillText(report.theme.slice(0, 8), W - 118, 56)

      // 居中大号双金环餐盘底座
      ctx.fillStyle = 'rgba(255, 250, 242, 0.94)'
      ctx.beginPath()
      ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS + 8, 0, Math.PI * 2)
      ctx.fill()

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
        ctx.font = 'bold 72px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = '#D9731A'
        ctx.fillText(FOOD_EMOJIS[foodId] ?? '🍱', CIRCLE_CENTER.x, CIRCLE_CENTER.y)
      }

      ctx.strokeStyle = '#E08E2E'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(CIRCLE_CENTER.x, CIRCLE_CENTER.y, CIRCLE_RADIUS + 3, 0, Math.PI * 2)
      ctx.stroke()

      // 餐票两侧半圆撕票咬口 + 虚线分割
      const tearY = 320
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
      ctx.font = 'bold 19px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#8C5E36'
      ctx.fillText(`${report.foodLabel} × ${report.moodLabel}`, 270, 362)

      // 推荐方向主标题
      ctx.font = 'bold 35px sans-serif'
      ctx.fillStyle = '#2A1407'
      ctx.fillText(report.direction, 270, 412)

      // 搜索关键词轻标签行
      ctx.font = 'bold 17px sans-serif'
      ctx.fillStyle = '#B86214'
      ctx.fillText(`# ${report.keywords.join('   # ')}`, 270, 456)

      // 细线分隔的下饭指数区（不套多余圆角框）
      ctx.strokeStyle = '#EAD2B2'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(62, 486)
      ctx.lineTo(W - 62, 486)
      ctx.stroke()

      ctx.font = 'bold 52px sans-serif'
      ctx.textAlign = 'left'
      ctx.fillStyle = '#DF7612'
      ctx.fillText(`${report.score}`, 72, 536)

      ctx.font = 'bold 17px sans-serif'
      ctx.fillStyle = '#6E4626'
      ctx.fillText('下饭指数 · 主厨严选绝配', 152, 518)

      drawRoundedRect(ctx, 152, 538, 316, 10, 5)
      ctx.fillStyle = '#F3DCC0'
      ctx.fill()
      const fillW = Math.max(
        24,
        Math.round((316 * Math.min(100, Math.max(0, report.score))) / 100),
      )
      drawRoundedRect(ctx, 152, 538, fillW, 10, 5)
      ctx.fillStyle = '#F08A24'
      ctx.fill()

      ctx.beginPath()
      ctx.moveTo(62, 574)
      ctx.lineTo(W - 62, 574)
      ctx.stroke()

      // 点评（自动多行居中折行）
      ctx.font = '18px sans-serif'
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
      ctx.font = '14px sans-serif'
      ctx.fillStyle = '#AC8A68'
      ctx.fillText('抖音 · 今日下饭搭子  |  动筷前 5 秒选好下饭剧', 270, 674)
    } finally {
      drawingRef.current = false
    }
  }, [canvasRef, ctxRef, report, foodId, illustUrl])

  /** Canvas 就绪后绘制并导出分享图 */
  useEffect(() => {
    if (!canvasReady || !report) return
    void (async () => {
      await drawPoster()
      const canvas = canvasRef.current
      if (!canvas) {
        setExportFailed(true)
        return
      }
      try {
        let dataUrl = ''
        if (typeof canvas.toDataURL === 'function') {
          try {
            dataUrl = canvas.toDataURL('image/png')
          } catch (err) {
            console.warn('[poster] toDataURL fallback', err)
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
              savedPath = dataUrl
            }
          }
          setTempPath(savedPath)
        } else {
          setTempPath(illustUrl || 'poster-ready')
        }
        setExportFailed(false)
      } catch (e) {
        console.error('[poster] export failed', e)
        setExportFailed(true)
      }
    })()
  }, [canvasReady, canvasRef, report, drawPoster, illustUrl])

  /** 抖音分享：分享卡片封面优先使用导出的本地海报文件 */
  useShareAppMessage(() => ({
    title: '今日下饭搭子 · 我的专属下饭餐票',
    path: '/pages/index/index',
    imageUrl: tempPath === 'poster-ready' ? illustUrl : tempPath,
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

      {/* 3:4 电子餐票画布容器：Canvas 始终渲染，圆盘区同步叠放同坐标高清手绘菜品图确保预览与真机均饱满清晰 */}
      <View className="relative h-96 w-72 overflow-hidden rounded-2xl shadow-lg">
        <Canvas id="posterCanvas" type="2d" className="block h-96 w-72" />
        {report && illustUrl && !overlayImgFailed ? (
          <View
            className="pointer-events-none absolute overflow-hidden rounded-full border-2 border-amber-500/80"
            style={{
              left: '34.07%',
              top: '13.06%',
              width: '31.85%',
              height: '23.89%',
            }}
          >
            <Image
              src={illustUrl}
              mode="aspectFill"
              className="block h-full w-full"
              onError={() => setOverlayImgFailed(true)}
            />
          </View>
        ) : null}
      </View>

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
