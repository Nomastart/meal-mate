/**
 * 「今日下饭搭子」兴趣卡落地页。
 * 完整报告 / 换搭子 / 配餐海报 / 拍照识菜。
 * Tailwind First — 静态样式用 className，动态值用 inline style。
 */
import Taro, { useLoad } from '@tarojs/taro'
import { View, Text, Image, Canvas } from '@tarojs/components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@open-dy/vibecoding-sdk-taro/ui/button'
import { CustomNavSpace } from '@/components/custom-nav-space'
import { Network } from '@/network'
import { useCanvas2D } from '@/lib/canvas-game'

type Phase = 'loading' | 'input' | 'report' | 'poster'
type AuditStatus = 'idle' | 'checking' | 'ok' | 'fail'

/** 图片安全检测的客户端兜底超时，避免长期停留在「检测中」 */
const AUDIT_TIMEOUT_MS = 12000

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        resolve(fallback)
      }
    }, ms)
    promise
      .then((value) => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve(value)
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve(fallback)
        }
      })
  })
}

interface Options {
  foodTags: { id: string; label: string; desc: string }[]
  moods: { id: string; label: string }[]
}

interface Report {
  foodLabel: string
  moodLabel: string
  direction: string
  keywords: string[]
  score: number
  comment: string
  theme: string
  advice: string
  videos: { itemId: string; title: string; cover: string }[]
}

export default function Index() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [options, setOptions] = useState<Options | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [selectedFood, setSelectedFood] = useState<string | null>(null)
  const [selectedMood, setSelectedMood] = useState<string | null>(null)
  const [photoPath, setPhotoPath] = useState<string | null>(null)
  const [photoFailed, setPhotoFailed] = useState(false)
  const [posterPath, setPosterPath] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [reportLoading, setReportLoading] = useState(false)
  const [auditStatus, setAuditStatus] = useState<AuditStatus>('idle')
  const [auditMessage, setAuditMessage] = useState('')
  const drawingRef = useRef(false)

  const posterCanvas = useCanvas2D({
    canvasId: 'posterCanvas',
    logicalWidth: 540,
    logicalHeight: 720,
  })

  /** 加载菜品与心情选项 */
  const fetchOptions = useCallback(async () => {
    try {
      const res = await Network.request<{ success: boolean; data: Options }>({
        url: '/api/meal/options',
        method: 'GET',
      })
      const body = res?.data
      if (body?.success && body.data) {
        setOptions(body.data)
        setPhase('input')
      } else {
        setLoadError(true)
      }
    } catch (error) {
      console.error('[meal] fetch options failed', error)
      setLoadError(true)
    }
  }, [])

  /** 生成下饭报告 */
  const fetchReport = useCallback(async (food: string, mood: string) => {
    setReportLoading(true)
    try {
      const res = await Network.request<{
        success: boolean
        data?: Report
        message?: string
      }>({
        url: `/api/meal/report?food=${food}&mood=${mood}`,
        method: 'GET',
      })
      const body = res?.data
      if (body?.success && body.data) {
        setReport(body.data)
        setPhase('report')
      } else {
        Taro.showToast({ title: body?.message ?? '生成失败', icon: 'none' })
      }
    } catch (error) {
      console.error('[meal] fetch report failed', error)
      Taro.showToast({ title: '网络异常，请重试', icon: 'none' })
    } finally {
      setReportLoading(false)
    }
  }, [])

  useLoad((options?: Record<string, string>) => {
    void fetchOptions()
    if (options?.food && options?.mood) {
      setSelectedFood(options.food)
      setSelectedMood(options.mood)
      void fetchReport(options.food, options.mood)
    }
  })

  const canSubmit = Boolean(selectedFood && selectedMood)

  /**
   * 读取本地图片为 base64（用于送审）。
   * 优先级：TT 真机 getFileSystemManager → 浏览器环境 XMLHttpRequest + FileReader（预览可用）
   */
  const readImageAsBase64 = useCallback(async (path: string): Promise<string | null> => {
    // 1) 真机：文件系统能力读 base64
    try {
      const fs = (Taro as any).getFileSystemManager?.()
      if (fs?.readFile) {
        const fromFs = await new Promise<string | null>((resolve) => {
          try {
            fs.readFile({
              filePath: path,
              encoding: 'base64',
              success: (res: { data?: string }) => resolve(typeof res?.data === 'string' ? res.data : null),
              fail: () => resolve(null),
            })
          } catch {
            resolve(null)
          }
        })
        if (fromFs) {
          return fromFs
        }
      }
    } catch {
      // 忽略，继续走浏览器分支
    }

    // 2) 预览 / 浏览器环境：读取 blob 地址转 base64
    if (typeof XMLHttpRequest === 'undefined' || typeof FileReader === 'undefined') {
      return null
    }
    return await new Promise<string | null>((resolve) => {
      try {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', path, true)
        xhr.responseType = 'blob'
        xhr.onload = () => {
          try {
            const blob = xhr.response as Blob | null
            if (!blob) {
              resolve(null)
              return
            }
            const reader = new FileReader()
            reader.onloadend = () => {
              const result = typeof reader.result === 'string' ? reader.result : ''
              const base64 = result.includes(',') ? result.slice(result.indexOf(',') + 1) : ''
              resolve(base64 || null)
            }
            reader.onerror = () => resolve(null)
            reader.readAsDataURL(blob)
          } catch {
            resolve(null)
          }
        }
        xhr.onerror = () => resolve(null)
        xhr.send()
      } catch {
        resolve(null)
      }
    })
  }, [])

  /** 携带 base64 调用服务端图片安全检测（censorImage） */
  const auditImageBase64 = useCallback(async (imageData: string): Promise<{ pass: boolean; message: string }> => {
    if (!imageData) {
      return { pass: false, message: '图片读取失败，可先选菜，点击重拍' }
    }
    try {
      const res = await withTimeout(
        Network.request<{ success: boolean; data?: { pass?: boolean; message?: string }; message?: string }>({
          url: '/api/meal/audit-image',
          method: 'POST',
          data: { image_data: imageData },
        }),
        AUDIT_TIMEOUT_MS,
        null,
      )
      if (!res) {
        return { pass: false, message: '图片检测超时，可先选菜，点击重拍' }
      }
      const body = res?.data
      if (body?.success && body.data?.pass) {
        return { pass: true, message: '' }
      }
      const serverMessage = body?.message ?? body?.data?.message ?? ''
      const isRisk = serverMessage.includes('风险')
      return {
        pass: false,
        // 明确命中风险时保留风险提示；其余失败改为不阻塞选菜的友好提示
        message: isRisk ? '图片存在风险，请重新上传' : '图片检测未完成，可先选菜，点击重拍',
      }
    } catch (error) {
      console.error('[meal] auditImage failed', error)
      return { pass: false, message: '图片检测未完成，可先选菜，点击重拍' }
    }
  }, [])

  /** 上传餐食照片后先调用服务端图片安全检测（censorImage） */
  const auditImage = useCallback(async (path: string): Promise<{ pass: boolean; message: string }> => {
    const imageData = await readImageAsBase64(path)
    return await auditImageBase64(imageData ?? '')
  }, [readImageAsBase64, auditImageBase64])

  const handleChoosePhoto = useCallback(async () => {
    // H5/浏览器预览：由持久 file input 直接承接点击（合成 click 不会弹文件框），这里不做处理
    if (typeof document !== 'undefined' && typeof FileReader !== 'undefined') {
      return
    }
    // 真机：Taro.chooseImage + 文件系统读取 base64
    try {
      const result = await Taro.chooseImage({
        count: 1,
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
      })
      const path = result?.tempFilePaths?.[0]
      if (path) {
        setAuditStatus('checking')
        setAuditMessage('')
        const audit = await auditImage(path)
        if (audit.pass) {
          setPhotoPath(path)
          setPhotoFailed(false)
          setAuditStatus('ok')
          setAuditMessage('')
        } else {
          // 风险内容不展示：清除本地路径，仅保留提示文案
          setPhotoPath(null)
          setPhotoFailed(false)
          setAuditStatus('fail')
          setAuditMessage(audit.message || '图片存在风险，请重新上传')
        }
      }
    } catch (error) {
      const failure = error as { errMsg?: string }
      if (typeof failure?.errMsg === 'string' && failure.errMsg.includes('cancel')) return
      console.error('[meal] chooseImage failed', error)
    }
  }, [auditImage])

  const handleSubmit = useCallback(() => {
    if (!canSubmit) return
    void fetchReport(selectedFood!, selectedMood!)
  }, [canSubmit, selectedFood, selectedMood, fetchReport])

  /**
   * 持久挂载的隐藏 file input。
   * H5/预览环境下 input 覆盖在拍照区上方，用户直接点击 input → trusted event → 文件框弹出。
   * JS 合成 click(input.click()) 在 Chrome 中不会弹文件框，必须用户直接点 input。
   * Taro H5 的 View 不转发 ref 到 DOM，改用 querySelector 定位拍照区。
   */
  useEffect(() => {
    if (typeof document === 'undefined' || typeof FileReader === 'undefined') return
    if (phase !== 'input') return
    const host = document.querySelector('.meal-file-host') as HTMLElement | null
    console.log('[fileHost] phase:', phase, 'host:', host ? 'found' : 'NOT FOUND',
      'body:', typeof document.body, 'allEls:', document.querySelectorAll('*').length,
      'byClass2:', document.querySelectorAll('.rounded-2xl').length,
      'ttViews:', document.querySelectorAll('tt-view, tt-_-view, taro-view-core').length)
    if (!host || (host as any)._fileInput) return
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.style.position = 'absolute'
    input.style.top = '0'
    input.style.left = '0'
    input.style.width = '100%'
    input.style.height = '100%'
    input.style.opacity = '0'
    input.style.cursor = 'pointer'
    input.style.zIndex = '10'
    input.onchange = async () => {
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      const reader = new FileReader()
      reader.onload = async () => {
        const result = typeof reader.result === 'string' ? reader.result : ''
        const base64 = result.includes(',') ? result.slice(result.indexOf(',') + 1) : ''
        if (!base64) return
        setAuditStatus('checking')
        setAuditMessage('')
        const audit = await auditImageBase64(base64)
        if (audit.pass) {
          setPhotoPath(result)
          setPhotoFailed(false)
          setAuditStatus('ok')
          setAuditMessage('')
        } else {
          setPhotoPath(null)
          setPhotoFailed(false)
          setAuditStatus('fail')
          setAuditMessage(audit.message || '图片存在风险，请重新上传')
        }
      }
      reader.readAsDataURL(file)
    }
    host.appendChild(input)
    ;(host as any)._fileInput = input
    return () => {
      try { host.removeChild(input) } catch { /* ignore */ }
      ;(host as any)._fileInput = null
    }
  }, [phase, auditImageBase64])

  const handleReroll = useCallback(() => {
    if (!options) return
    const foods = options.foodTags
    const moods = options.moods
    const nextFood = foods[Math.floor(Math.random() * foods.length)]
    const nextMood = moods[Math.floor(Math.random() * moods.length)]
    setSelectedFood(nextFood.id)
    setSelectedMood(nextMood.id)
    void fetchReport(nextFood.id, nextMood.id)
  }, [options, fetchReport])

  const handleBackToInput = useCallback(() => {
    setPhase('input')
    setReport(null)
  }, [])

  /** 视频跳转结果：失败时记录完整信息并提示 */
  const handleVideoNavigate = useCallback((event: DouyinOpenTypeDetailEvent) => {
    const detail = event?.detail
    if (detail?.errNo) {
      console.error('[meal] navigateToVideoView failed', detail)
      Taro.showToast({ title: '暂时打不开该视频，换一条试试', icon: 'none' })
      return
    }
    console.log('[meal] navigateToVideoView success', detail)
  }, [])

  /** 将远程/本地图片加载为 Canvas Image */
  const loadCanvasImage = useCallback((src: string): Promise<any> => {
    return new Promise((resolve, reject) => {
      const canvas = posterCanvas.canvasRef.current
      if (!canvas) return reject(new Error('canvas not ready'))
      const img = canvas.createImage()
      img.onload = () => resolve(img)
      img.onerror = (e: unknown) => reject(e)
      img.src = src
    })
  }, [posterCanvas.canvasRef])

  /** 绘制配餐海报 */
  const drawPoster = useCallback(async () => {
    const canvas = posterCanvas.canvasRef.current
    const ctx = posterCanvas.ctxRef.current
    if (!canvas || !ctx || !report || drawingRef.current) return
    drawingRef.current = true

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

    // 餐照或圆形装饰
    if (photoPath && !photoFailed) {
      try {
        const img = await loadCanvasImage(photoPath)
        ctx.save()
        ctx.beginPath()
        ctx.arc(270, 160, 90, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(img, 180, 70, 180, 180)
        ctx.restore()
      } catch {
        // 图片加载失败，画装饰圆
        ctx.fillStyle = 'rgba(255,255,255,0.6)'
        ctx.beginPath()
        ctx.arc(270, 160, 90, 0, Math.PI * 2)
        ctx.fill()
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.6)'
      ctx.beginPath()
      ctx.arc(270, 160, 90, 0, Math.PI * 2)
      ctx.fill()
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

    drawingRef.current = false
  }, [posterCanvas.canvasRef, posterCanvas.ctxRef, report, photoPath, photoFailed, loadCanvasImage])

  /** 进入海报态并绘制 */
  const handleGeneratePoster = useCallback(() => {
    setPhase('poster')
  }, [])

  useEffect(() => {
    if (phase === 'poster') {
      posterCanvas.initCanvas()
    }
  }, [phase, posterCanvas.initCanvas])

  useEffect(() => {
    if (phase === 'poster' && posterCanvas.canvasReady && report) {
      void drawPoster()
    }
  }, [phase, posterCanvas.canvasReady, report, drawPoster])

  /** 保存海报到相册 */
  const handleSavePoster = useCallback(async () => {
    try {
      // 重新导出确保画布是最新内容
      const canvas = posterCanvas.canvasRef.current
      if (!canvas) {
        Taro.showToast({ title: '画布未就绪', icon: 'none' })
        return
      }
      const result = await new Promise<any>((resolve, reject) => {
        Taro.canvasToTempFilePath({
          canvas,
          fileType: 'png',
          success: resolve,
          fail: reject,
        } as any)
      })
      await Taro.saveImageToPhotosAlbum({
        filePath: result.tempFilePath,
      })
      Taro.showToast({ title: '已保存到相册', icon: 'success' })
    } catch (error) {
      const failure = error as { errMsg?: string }
      if (typeof failure?.errMsg === 'string' && failure.errMsg.includes('auth deny')) {
        Taro.showToast({ title: '需要相册权限才能保存', icon: 'none' })
      } else {
        console.error('[meal] save poster failed', error)
        Taro.showToast({ title: '保存失败，请重试', icon: 'none' })
      }
    }
  }, [posterCanvas.canvasRef])

  const handlePosterBack = useCallback(() => {
    setPhase('report')
    setPosterPath(null)
  }, [])

  return (
    <View className="flex min-h-screen flex-col bg-amber-50">
      <CustomNavSpace />

      {/* 加载态 */}
      {phase === 'loading' ? (
        <View className="flex flex-1 items-center justify-center px-5">
          <Text className="block text-base text-stone-400">正在备菜，马上开饭～</Text>
        </View>
      ) : null}

      {/* 错误态 */}
      {phase === 'loading' && loadError ? (
        <View className="flex flex-1 flex-col items-center justify-center px-5">
          <Text className="mb-3 block text-base text-stone-500">加载失败，请检查网络后重试</Text>
          <Button className="rounded-full bg-amber-500 text-white" onClick={() => void fetchOptions()}>重新加载</Button>
        </View>
      ) : null}

      {/* ===== 输入态 ===== */}
      {phase === 'input' && options ? (
        <View className="flex flex-col px-5 pb-8 pt-2">
          {/* 标题区 */}
          <View className="mb-6">
            <Text className="block text-2xl font-bold leading-8 text-stone-900">今日下饭搭子</Text>
            <Text className="mt-1 block text-sm leading-5 text-stone-500">
              动筷子前 5 秒，帮你选好今天边吃边看什么
            </Text>
          </View>

          {/* 拍照区（H5 由持久 file input 覆盖承接点击；真机走 onClick chooseImage） */}
          <View className="meal-file-host mb-5 flex flex-col items-center rounded-2xl bg-white px-4 py-5" style={{ position: 'relative' }} onClick={() => void handleChoosePhoto()}>
            {photoPath && !photoFailed ? (
              <Image
                src={photoPath}
                mode="aspectFill"
                className="h-36 w-36 rounded-xl shadow-sm"
                onError={() => setPhotoFailed(true)}
              />
            ) : (
              <View
                className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-amber-300 bg-amber-50/50 py-8"
              >
                <Text className="text-2xl">📸</Text>
                <Text className="mt-2 block text-sm text-stone-500">
                  {auditStatus === 'fail'
                    ? auditMessage
                    : photoPath && photoFailed
                      ? '照片加载失败，点击重试'
                      : '拍一张今日餐食照片'}
                </Text>
              </View>
            )}
            {auditStatus === 'checking' ? (
              <Text className="mt-2 block text-xs text-amber-500">正在检测图片…</Text>
            ) : null}
          </View>

          {/* 菜品选择 */}
          <Text className="mb-2 block text-sm font-medium text-stone-700">今天吃的是什么？</Text>
          <View className="mb-5 grid grid-cols-3 gap-2">
            {options.foodTags.map((tag) => (
              <View
                key={tag.id}
                className={
                  selectedFood === tag.id
                    ? 'flex flex-col items-center justify-center rounded-xl border-2 border-amber-400 bg-amber-100 px-1 py-3'
                    : 'flex flex-col items-center justify-center rounded-xl border border-stone-200 bg-white px-1 py-3'
                }
                onClick={() => setSelectedFood(tag.id)}
                ariaLabel={`选择菜品${tag.label}`}
              >
                <Text className="block text-center text-xs font-semibold leading-4 text-stone-800">
                  {tag.label}
                </Text>
                <Text className="mt-1 block text-center text-xs leading-4 text-stone-400">
                  {tag.desc}
                </Text>
              </View>
            ))}
          </View>

          {/* 心情选择 */}
          <Text className="mb-2 block text-sm font-medium text-stone-700">这顿饭想看什么感觉？</Text>
          <View className="mb-6 grid grid-cols-3 gap-2">
            {options.moods.map((mood) => (
              <View
                key={mood.id}
                className={
                  selectedMood === mood.id
                    ? 'flex flex-col items-center justify-center rounded-xl border-2 border-amber-400 bg-amber-100 px-2 py-3'
                    : 'flex flex-col items-center justify-center rounded-xl border border-stone-200 bg-white px-2 py-3'
                }
                onClick={() => setSelectedMood(mood.id)}
                ariaLabel={`选择心情${mood.label}`}
              >
                <Text className="block text-center text-xs font-semibold leading-4 text-stone-800">
                  {mood.label}
                </Text>
              </View>
            ))}
          </View>

          {/* 提交按钮 */}
          <Button
            className={
              canSubmit
                ? 'w-full rounded-full bg-amber-500 text-base font-semibold text-white'
                : 'w-full rounded-full bg-stone-100 text-base font-semibold text-stone-400'
            }
            onClick={handleSubmit}
            disabled={!canSubmit || reportLoading}
          >
            {reportLoading ? '正在匹配...' : '帮我匹配'}
          </Button>
        </View>
      ) : null}

      {/* ===== 报告态 ===== */}
      {phase === 'report' && report ? (
        <View className="flex flex-col px-5 pb-8 pt-2">
          {/* 报告卡片 */}
          <View className="rounded-3xl bg-gradient-to-b from-amber-100 to-amber-50 p-6">
            {/* 主题标签 */}
            <Text className="inline-block rounded-full bg-amber-200/80 px-3 py-1 text-xs font-medium text-amber-800">
              {report.theme}
            </Text>

            <Text className="mt-1 block text-xs text-stone-400">{`${report.foodLabel} × ${report.moodLabel}`}</Text>

            {/* 推荐方向 */}
            <Text className="mt-4 block text-xl font-bold leading-7 text-stone-900">
              {report.direction}
            </Text>

            {/* 关键词 */}
            <View className="mt-3 flex flex-row flex-wrap gap-2">
              {report.keywords.map((kw) => (
                <Text key={kw} className="inline-block rounded-full bg-amber-200/60 px-3 py-1 text-xs text-amber-800">
                  {kw}
                </Text>
              ))}
            </View>

            {/* 下饭指数 */}
            <View className="mt-5 flex flex-row items-center">
              <Text className="text-3xl font-bold text-amber-500">{`${report.score}`}</Text>
              <Text className="ml-2 text-sm text-stone-500">下饭指数</Text>
            </View>
            <View className="mt-1 h-2 w-full overflow-hidden rounded-full bg-amber-100">
              <View className="h-2 rounded-full bg-amber-500" style={{ width: `${report.score}%` }} />
            </View>

            {/* 点评 */}
            <Text className="mt-4 block text-sm leading-5 text-stone-600">
              {report.comment}
            </Text>

            {/* 建议 */}
            <View className="mt-4 rounded-xl bg-white/70 p-3">
              <Text className="block text-xs leading-5 text-stone-500">{report.advice}</Text>
            </View>
          </View>

          {/* 真实视频推荐：可点击直接跳转抖音播放页 */}
          {report.videos && report.videos.length > 0 ? (
            <View className="mt-4">
              <Text className="mb-2 block text-sm font-medium text-stone-700">边吃边看 · 点开直接播放</Text>
              <View className="flex flex-row gap-2.5">
                {report.videos.map((video) => (
                  <Button
                    key={video.itemId}
                    className="flex flex-1 flex-col items-stretch overflow-hidden rounded-xl bg-transparent p-0"
                    openType="navigateToVideoView"
                    dataVideoId={video.itemId}
                    dataVideoType="share"
                    onNavigateToVideoView={handleVideoNavigate}
                    ariaLabel={`播放视频${video.title || '推荐'}`}
                  >
                    <View className="h-24 w-full overflow-hidden rounded-xl bg-stone-100">
                      <Image src={video.cover} mode="aspectFill" className="block h-24 w-full" />
                    </View>
                    <Text className="mt-1.5 block px-0.5 text-left text-xs leading-4 text-stone-600 line-clamp-2">
                      {video.title}
                    </Text>
                  </Button>
                ))}
              </View>
            </View>
          ) : null}

          {/* 动作区 */}
          <View className="mt-5 flex flex-col gap-3">
            <Button className="w-full rounded-full bg-amber-500 text-base font-semibold text-white" onClick={handleReroll}>
              换一盘菜 / 换个搭子
            </Button>
            <Button className="w-full rounded-full border border-amber-300 bg-white text-base font-semibold text-amber-700" onClick={handleGeneratePoster}>
              生成配餐海报
            </Button>
            <View className="mt-1 flex justify-center" onClick={handleBackToInput}>
              <Text className="block text-sm text-stone-400 underline">重新选择菜品和心情</Text>
            </View>
          </View>
        </View>
      ) : null}

      {/* ===== 海报态 ===== */}
      {phase === 'poster' ? (
        <View className="flex flex-col items-center px-5 pb-8 pt-2">
          <Text className="mb-4 block text-lg font-bold text-stone-900">配餐海报</Text>

          {/* Canvas 始终渲染，避免 initCanvas 因节点缺失而永久失败 */}
          <Canvas
            id="posterCanvas"
            type="2d"
            className="h-96 w-72 rounded-2xl shadow-lg"
          />

          {posterCanvas.canvasInitFailed ? (
            <View className="mt-4 flex flex-col items-center">
              <Text className="block text-base text-stone-500">画布生成失败，请返回重试</Text>
              <Button className="mt-4 rounded-full bg-amber-500 text-white" onClick={handlePosterBack}>返回报告</Button>
            </View>
          ) : (
            <View className="mt-6 flex w-full flex-col gap-3">
              <Button className="w-full rounded-full bg-amber-500 text-base font-semibold text-white" onClick={handleSavePoster}>
                保存到相册
              </Button>
              <View className="flex justify-center" onClick={handlePosterBack}>
                <Text className="block text-sm text-stone-400 underline">返回报告</Text>
              </View>
            </View>
          )}
        </View>
      ) : null}
    </View>
  )
}