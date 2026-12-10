/**
 * 「今日下饭搭子」兴趣卡落地页。
 * 完整报告 / 换搭子 / 配餐海报。
 * Tailwind First — 静态样式用 className，动态值用 inline style。
 */
import Taro, { useLoad, useShareAppMessage } from '@tarojs/taro'
import { View, Text, Image, Canvas } from '@tarojs/components'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@open-dy/vibecoding-sdk-taro/ui/button'
import { CustomNavSpace } from '@/components/custom-nav-space'
import { Network } from '@/network'
import { useCanvas2D } from '@/lib/canvas-game'

type Phase = 'loading' | 'input' | 'report' | 'poster'

/** 菜品 → 内置 Q 版美食插画（预设素材，无 UGC），与兴趣卡同一套素材 */
const FOOD_ILLUSTRATIONS: Record<string, string> = {
  malatang: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/d1d5bc30b316.jpeg',
  light: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dcd3deb598c0.jpeg',
  home: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/dbb16d254fdb.jpeg',
  night: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/3712e281cf3c.jpeg',
  noodle: 'https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/b5397aba2e2a.jpeg',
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
  const [loadError, setLoadError] = useState(false)
  const [reportLoading, setReportLoading] = useState(false)
  const [posterTempPath, setPosterTempPath] = useState('')
  const [posterExportFailed, setPosterExportFailed] = useState(false)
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
        // 用户已进入海报态时不回退到报告态，避免迟到的报告响应打断当前浏览
        setPhase((prev) => (prev === 'poster' ? prev : 'report'))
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

  const handleSubmit = useCallback(() => {
    if (!canSubmit) return
    void fetchReport(selectedFood!, selectedMood!)
  }, [canSubmit, selectedFood, selectedMood, fetchReport])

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

  /** 视频跳转结果：按平台错误码细化提示，方便真机定位 */
  const handleVideoNavigate = useCallback((event: DouyinOpenTypeDetailEvent) => {
    const detail = event?.detail
    if (detail?.errNo) {
      console.error('[meal] navigateToVideoView failed', detail)
      const msg =
        detail.errNo === 21508
          ? '当前抖音号未开通视频跳转能力，请在小程序后台关联设置中开通'
          : detail.errNo === 21509 || detail.errNo === 21502
          ? '该视频已失效，换一条试试'
          : detail.errNo === 10301
          ? '当前抖音版本不支持，请升级到最新版'
          : detail.errNo === 10401
          ? '打开视频失败，请稍后重试'
          : '暂时打不开该视频（码' + detail.errNo + '），换一条试试'
      Taro.showToast({ title: msg, icon: 'none' })
      return
    }
    console.log('[meal] navigateToVideoView success', detail)
  }, [])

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

    // 圆形装饰 + 食物图标（用 emoji 绘制碗碟图案，避免空白圆圈）
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.beginPath()
    ctx.arc(270, 160, 90, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = 'bold 64px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#D9731A'
    ctx.fillText('🍱', 270, 160)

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
  }, [posterCanvas.canvasRef, posterCanvas.ctxRef, report])

  /** 进入海报态并绘制 */
  const handleGeneratePoster = useCallback(() => {
    setPosterExportFailed(false)
    setPosterTempPath('')
    setPhase('poster')
  }, [])

  useEffect(() => {
    if (phase === 'poster') {
      posterCanvas.initCanvas()
    }
  }, [phase, posterCanvas.initCanvas])

  useEffect(() => {
    if (phase === 'poster' && posterCanvas.canvasReady && report) {
      void (async () => {
        await drawPoster()
        // Canvas V2 导出：toDataURL 生成 base64 → writeFile 写入临时目录 → 得到可分享的本地文件路径
        const canvas = posterCanvas.canvasRef.current
        if (!canvas || typeof canvas.toDataURL !== 'function') {
          console.error('[meal] canvas toDataURL unavailable')
          setPosterExportFailed(true)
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
          setPosterTempPath(filePath)
          setPosterExportFailed(false)
        } catch (e) {
          console.error('[meal] export poster for share failed', e)
          setPosterExportFailed(true)
        }
      })()
    }
  }, [phase, posterCanvas.canvasReady, posterCanvas.canvasRef, report, drawPoster])

  /** 抖音分享：分享小程序卡片，封面用 Canvas 生成的海报图 */
  useShareAppMessage(() => ({
    title: '今日下饭搭子 · 我的下饭报告',
    path: '/pages/index/index',
    imageUrl: posterTempPath,
    success: () => console.log('[meal] share poster success'),
    fail: (error: unknown) => console.error('[meal] share poster failed', error),
  }))

  const handlePosterBack = useCallback(() => {
    setPhase('report')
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
          <View className="mb-5">
            <Text className="block text-2xl font-bold leading-8 text-stone-900">今日下饭搭子</Text>
            <Text className="mt-1 block text-sm leading-5 text-stone-500">
              动筷子前 5 秒，帮你选好今天边吃边看什么
            </Text>
          </View>

          {/* 顶部餐盘：内置 Q 版插画随菜品选择切换（预设素材，无 UGC） */}
          {(() => {
            const activeFood = options.foodTags.find((t) => t.id === selectedFood) ?? options.foodTags[0]
            const illustUrl = activeFood ? FOOD_ILLUSTRATIONS[activeFood.id] ?? '' : ''
            const isSelected = Boolean(selectedFood)
            return (
              <View className="relative mb-5 h-44 w-full overflow-hidden rounded-2xl border border-amber-200/70 bg-amber-50">
                {illustUrl ? (
                  <Image src={illustUrl} mode="aspectFill" className="block h-44 w-full" />
                ) : null}
                {isSelected ? (
                  <View className="absolute left-1/2 top-4 -translate-x-1/2" style={{ width: 56, height: 52 }}>
                    <View className="meal-steam-puff absolute bottom-1 rounded-full bg-white/85" style={{ width: 11, height: 11, left: 4 }} />
                    <View className="meal-steam-puff absolute bottom-1 rounded-full bg-white/85" style={{ width: 11, height: 11, left: 23, animationDelay: '0.75s' }} />
                    <View className="meal-steam-puff absolute bottom-1 rounded-full bg-white/85" style={{ width: 11, height: 11, left: 42, animationDelay: '1.5s' }} />
                  </View>
                ) : null}
                <View
                  className="absolute bottom-3 left-3 rounded-full border border-amber-200/40 px-3 py-1"
                  style={{ backgroundColor: 'rgba(37, 22, 11, 0.78)' }}
                >
                  <Text className="text-sm font-medium text-amber-100">
                    {isSelected ? activeFood.label : '今日餐盘 · 点选下方换菜'}
                  </Text>
                </View>
              </View>
            )
          })()}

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
              <View className="flex flex-row items-stretch gap-2.5">
                {report.videos.map((video) => (
                  <View key={video.itemId} className="relative flex flex-1 flex-col overflow-hidden rounded-xl">
                    <View className="h-24 w-full overflow-hidden rounded-xl bg-stone-100">
                      <Image src={video.cover} mode="aspectFill" className="block h-24 w-full" />
                    </View>
                    <Text className="mt-1.5 block px-0.5 text-left text-xs leading-4 text-stone-600 line-clamp-2">
                      {video.title}
                    </Text>
                    {/* 播放点击层：native Button 透明铺满卡片，避免其默认高度压缩封面布局 */}
                    <Button
                      className="absolute inset-0 z-10 h-full w-full !p-0 border-transparent bg-transparent"
                      variant="ghost"
                      openType="navigateToVideoView"
                      dataVideoId={video.itemId}
                      dataVideoType="share"
                      onNavigateToVideoView={handleVideoNavigate}
                      ariaLabel={`播放视频${video.title || '推荐'}`}
                    >
                      <Text className="sr-only">播放视频</Text>
                    </Button>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            /* 视频推荐全部经内容安全检测过滤或搜索无结果时，按平台要求提示不予展示 */
            <View className="mt-4 rounded-xl border border-dashed border-stone-300 bg-white/60 px-4 py-5">
              <Text className="block text-center text-sm text-stone-500">
                因相关法律和要求，部分推荐内容不予展示；点「换一盘菜」可重新获取
              </Text>
            </View>
          )}

          {/* 动作区 */}
          <View className="mt-5 flex flex-col gap-3">
            <Button className="w-full rounded-full bg-amber-500 text-base font-semibold text-white" onClick={handleReroll}>
              换一盘菜 / 换个搭子
            </Button>
            <Button
              className="w-full rounded-full border border-amber-300 bg-white text-base font-semibold text-amber-700"
              onClick={handleGeneratePoster}
              disabled={reportLoading}
            >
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
              <Button
                openType="share"
                className={
                  posterTempPath
                    ? 'w-full rounded-full bg-amber-500 text-base font-semibold text-white'
                    : 'w-full rounded-full bg-amber-300 text-base font-semibold text-white'
                }
                disabled={!posterTempPath}
              >
                {posterTempPath
                  ? '分享给好友'
                  : posterExportFailed
                  ? '海报生成失败，返回重试'
                  : '海报生成中…'}
              </Button>
              <Text className="block text-center text-xs leading-5 text-stone-400">
                {posterExportFailed
                  ? '生成海报图片时出现问题，请返回报告后重新生成'
                  : '通过抖音把这份下饭报告分享给你的饭搭子'}
              </Text>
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
