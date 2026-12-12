/**
 * 「今日下饭搭子」兴趣卡落地页。
 * 完整报告 / 关键词与视频标题复制 / 换搭子 / 跳转配餐海报页。
 * Tailwind First — 静态样式用 className，动态值用 inline style。
 */
import Taro, { useLoad } from '@tarojs/taro'
import { View, Text, Image } from '@tarojs/components'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@open-dy/vibecoding-sdk-taro/ui/button'
import { CustomNavSpace } from '@/components/custom-nav-space'
import { Network } from '@/network'
import { FOOD_ILLUSTRATIONS, setPosterPayload } from '@/lib/poster-store'

/** 隐私授权 resolve：同意时传 agree + 同意按钮 id；拒绝传 disagree，原隐私接口失败 */
type PrivacyResolve = (result: { event: 'agree'; buttonId: string } | { event: 'disagree' }) => void

type Phase = 'loading' | 'input' | 'report'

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
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({})
  /** 隐私授权弹窗可见性 */
  const [privacyVisible, setPrivacyVisible] = useState(false)
  /** 复制失败兜底弹层：展示完整标题供长按选择，并支持重试复制 */
  const [searchHelper, setSearchHelper] = useState<{ title: string } | null>(null)
  /** 等待用户授权结果的隐私接口 resolve 队列 */
  const pendingPrivacyResolves = useRef<PrivacyResolve[]>([])

  /** 注册隐私授权监听：触发时弹出自定义隐私协议弹窗，用户同意后原隐私接口继续执行 */
  useEffect(() => {
    const runtime = Taro as unknown as {
      onNeedPrivacyAuthorization?: (listener: (resolve: PrivacyResolve) => void) => void
    }
    if (typeof runtime.onNeedPrivacyAuthorization !== 'function') return
    runtime.onNeedPrivacyAuthorization((resolve) => {
      pendingPrivacyResolves.current.push(resolve)
      setPrivacyVisible(true)
    })
  }, [])

  /** 结束隐私授权弹窗：把同意/拒绝结果分发给所有等待中的隐私接口 */
  const finishPrivacy = useCallback(
    (result: { event: 'agree'; buttonId: string } | { event: 'disagree' }) => {
      const callbacks = pendingPrivacyResolves.current.splice(0)
      setPrivacyVisible(false)
      callbacks.forEach((resolve) => resolve(result))
    },
    [],
  )

  /** 加载菜品与心情选项 */
  const fetchOptions = useCallback(async () => {
    setLoadError(false)
    try {
      const res = await Network.request<{ success: boolean; data: Options }>({
        url: '/api/meal/options',
        method: 'GET',
      })
      const body = res?.data
      if (body?.success && body.data) {
        setOptions(body.data)
        setPhase((prev) => (prev === 'report' ? 'report' : 'input'))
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

  useLoad((query?: Record<string, string>) => {
    void fetchOptions()
    if (query?.food && query?.mood) {
      setSelectedFood(query.food)
      setSelectedMood(query.mood)
      void fetchReport(query.food, query.mood)
    }
  })

  const canSubmit = Boolean(selectedFood && selectedMood)

  const handleSubmit = useCallback(() => {
    if (!canSubmit || !selectedFood || !selectedMood) return
    void fetchReport(selectedFood, selectedMood)
  }, [canSubmit, selectedFood, selectedMood, fetchReport])

  const handleReroll = useCallback(() => {
    if (!options) return
    const foods = options.foodTags
    const moods = options.moods
    const currentKey = `${selectedFood ?? ''}-${selectedMood ?? ''}`
    const candidates: { foodId: string; moodId: string }[] = []
    for (const f of foods) {
      for (const m of moods) {
        if (`${f.id}-${m.id}` !== currentKey) {
          candidates.push({ foodId: f.id, moodId: m.id })
        }
      }
    }
    const pick =
      candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : { foodId: foods[0].id, moodId: moods[0].id }
    setSelectedFood(pick.foodId)
    setSelectedMood(pick.moodId)
    void fetchReport(pick.foodId, pick.moodId)
  }, [options, selectedFood, selectedMood, fetchReport])

  const handleBackToInput = useCallback(() => {
    setPhase('input')
    setReport(null)
  }, [])

  /** 统一复制入口：优先写剪贴板；失败时打开搜索引导弹层，保证功能始终可用 */
  const copyText = useCallback((text: string, successTip: string) => {
    if (!text) {
      setSearchHelper({ title: '' })
      return
    }
    Taro.setClipboardData({
      data: text,
      success: () => {
        Taro.showToast({ title: successTip, icon: 'none' })
      },
      fail: (error) => {
        console.error('[meal] setClipboardData failed', text, error)
        // 剪贴板不可用（如未授权隐私协议）时，展示完整标题供长按选择复制
        setSearchHelper({ title: text })
      },
    })
  }, [])

  /** 点击搜索关键词胶囊：复制关键词到剪切板 */
  const handleCopyKeyword = useCallback(
    (keyword: string) => {
      copyText(keyword, `已复制「${keyword}」，去抖音搜索开看`)
    },
    [copyText],
  )

  /** 点击视频卡片：复制视频标题到剪切板，提示去抖音搜索观看 */
  const handleCopyVideoTitle = useCallback(
    (video: { title: string }) => {
      copyText(video.title || '', '标题已复制，去抖音搜索观看')
    },
    [copyText],
  )

  /** 兜底弹层内重试复制 */
  const handleRetryCopy = useCallback(() => {
    if (!searchHelper?.title) return
    Taro.setClipboardData({
      data: searchHelper.title,
      success: () => {
        setSearchHelper(null)
        Taro.showToast({ title: '标题已复制，去抖音搜索观看', icon: 'none' })
      },
      fail: (error) => {
        console.error('[meal] retry copy failed', error)
        Taro.showToast({ title: '请长按上方标题手动复制', icon: 'none' })
      },
    })
  }, [searchHelper])


  const handleCoverError = useCallback((itemId: string) => {
    setFailedCovers((prev) => (prev[itemId] ? prev : { ...prev, [itemId]: true }))
  }, [])

  /** 跳转独立海报页：传入当前报告数据，返回自然回到报告页 */
  const handleGeneratePoster = useCallback(() => {
    if (!report || !selectedFood) return
    setPosterPayload({ report, foodId: selectedFood })
    Taro.navigateTo({ url: '/pages/poster/poster' })
  }, [report, selectedFood])

  const currentFoodIllust = selectedFood ? FOOD_ILLUSTRATIONS[selectedFood] ?? '' : ''
  const ticketSerial = report ? `NO.${String(report.score).padStart(3, '0')} · 今日配餐签` : ''

  return (
    <View
      className="flex min-h-screen flex-col"
      style={{
        backgroundImage: 'linear-gradient(180deg, #FDECD4 0%, #FDF5E8 38%, #FFFBF3 100%)',
      }}
    >
      <CustomNavSpace />

      {/* 加载态 */}
      {phase === 'loading' && !loadError ? (
        <View className="flex flex-1 items-center justify-center px-5">
          <Text className="block text-base text-amber-900/60">正在备菜，马上开饭～</Text>
        </View>
      ) : null}

      {/* 错误态 */}
      {phase === 'loading' && loadError ? (
        <View className="flex flex-1 flex-col items-center justify-center px-5">
          <Text className="mb-3 block text-base text-amber-900/70">加载失败，请检查网络后重试</Text>
          <Button className="rounded-full bg-amber-500 text-white" onClick={() => void fetchOptions()}>
            重新加载
          </Button>
        </View>
      ) : null}

      {/* ===== 输入态 ===== */}
      {phase === 'input' && options ? (
        <View className="flex flex-col px-5 pb-10 pt-2">
          {/* 标题区 */}
          <View className="mb-4">
            <View className="mb-1.5 flex flex-row items-center">
              <View className="rounded-full bg-amber-200/80 px-2.5 py-0.5">
                <Text className="block text-xs font-semibold text-amber-900">
                  深夜食堂 · 配餐台
                </Text>
              </View>
            </View>
            <Text className="block text-2xl font-bold leading-8 text-stone-900">今日下饭搭子</Text>
            <Text className="mt-1 block text-sm leading-5 text-amber-950/65">
              动筷子前 5 秒，帮你选好今天边吃边看什么
            </Text>
          </View>

          {/* 顶部餐盘：暖琥珀暗角融合边缘 + 高对比袅袅蒸汽 */}
          {(() => {
            const activeFood =
              options.foodTags.find((t) => t.id === selectedFood) ?? options.foodTags[0]
            const illustUrl = activeFood ? FOOD_ILLUSTRATIONS[activeFood.id] ?? '' : ''
            const isSelected = Boolean(selectedFood)
            return (
              <View className="relative mb-5 h-44 w-full overflow-hidden rounded-2xl border border-amber-300/80 bg-amber-100">
                {illustUrl ? (
                  <Image src={illustUrl} mode="aspectFill" className="block h-44 w-full" />
                ) : null}
                <View
                  className="absolute inset-0"
                  style={{
                    backgroundImage:
                      'radial-gradient(circle at 50% 54%, rgba(42,22,8,0) 44%, rgba(42,22,8,0.34) 100%)',
                  }}
                />
                <View
                  className="absolute inset-x-0 top-0 h-12"
                  style={{
                    backgroundImage:
                      'linear-gradient(180deg, rgba(38,19,7,0.48) 0%, rgba(38,19,7,0) 100%)',
                  }}
                />
                <View
                  className="absolute inset-x-0 bottom-0 h-14"
                  style={{
                    backgroundImage:
                      'linear-gradient(180deg, rgba(28,15,6,0) 0%, rgba(28,15,6,0.62) 100%)',
                  }}
                />
                {isSelected ? (
                  <View
                    className="absolute left-1/2 top-2 -translate-x-1/2"
                    style={{ width: 68, height: 44 }}
                  >
                    <View
                      className="meal-steam-puff absolute bottom-1 rounded-full bg-white/95"
                      style={{
                        width: 10,
                        height: 22,
                        left: 8,
                        animationDelay: '-0.3s',
                        boxShadow: '0 2px 8px rgba(30,14,4,0.45)',
                      }}
                    />
                    <View
                      className="meal-steam-puff absolute bottom-1 rounded-full bg-white/95"
                      style={{
                        width: 10,
                        height: 26,
                        left: 29,
                        animationDelay: '-1.05s',
                        boxShadow: '0 2px 8px rgba(30,14,4,0.45)',
                      }}
                    />
                    <View
                      className="meal-steam-puff absolute bottom-1 rounded-full bg-white/95"
                      style={{
                        width: 10,
                        height: 22,
                        left: 50,
                        animationDelay: '-1.65s',
                        boxShadow: '0 2px 8px rgba(30,14,4,0.45)',
                      }}
                    />
                  </View>
                ) : null}
                <View className="absolute inset-x-3 bottom-3 flex flex-row items-center justify-between">
                  <View
                    className="flex flex-row items-center rounded-full border border-amber-200/40 px-3 py-1"
                    style={{ backgroundColor: 'rgba(37, 22, 11, 0.84)' }}
                  >
                    <View
                      className={
                        isSelected
                          ? 'mr-1.5 h-2 w-2 rounded-full bg-amber-400'
                          : 'mr-1.5 h-2 w-2 rounded-full bg-amber-200/60'
                      }
                    />
                    <Text className="block text-xs font-semibold text-amber-100">
                      {isSelected ? `已上菜 · ${activeFood.label}` : '今日餐盘 · 点选下方换菜'}
                    </Text>
                  </View>
                  {isSelected && activeFood ? (
                    <View className="rounded-full bg-amber-400/95 px-2.5 py-1">
                      <Text className="block text-xs font-bold text-stone-900">
                        {activeFood.desc}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            )
          })()}

          {/* 菜品选择：6 列网格实现上 3 下 2 等宽对称排布，统一暖奶油琥珀调 */}
          <Text className="mb-2.5 block text-sm font-semibold text-amber-950">
            今天吃的是什么？
          </Text>
          <View className="mb-5 grid grid-cols-6 gap-2.5">
            {options.foodTags.map((tag, index) => {
              const spanClass =
                options.foodTags.length === 5 && index >= 3 ? 'col-span-3' : 'col-span-2'
              const isSelected = selectedFood === tag.id
              return (
                <View
                  key={tag.id}
                  className={
                    isSelected
                      ? `${spanClass} flex flex-col items-center justify-center rounded-xl border-2 border-amber-500 bg-amber-200/65 px-2 py-3`
                      : `${spanClass} flex flex-col items-center justify-center rounded-xl border border-amber-200/85 bg-amber-50/75 px-2 py-3`
                  }
                  onClick={() => setSelectedFood(tag.id)}
                  ariaLabel={`选择菜品${tag.label}`}
                >
                  <Text className="block text-center text-xs font-semibold leading-4 text-stone-900">
                    {tag.label}
                  </Text>
                  <Text
                    className={
                      isSelected
                        ? 'mt-1 block text-center text-xs leading-4 text-amber-800'
                        : 'mt-1 block text-center text-xs leading-4 text-amber-900/55'
                    }
                  >
                    {tag.desc}
                  </Text>
                </View>
              )
            })}
          </View>

          {/* 心情选择 */}
          <Text className="mb-2.5 block text-sm font-semibold text-amber-950">
            这顿饭想看什么感觉？
          </Text>
          <View className="mb-7 grid grid-cols-3 gap-2.5">
            {options.moods.map((mood) => {
              const isSelected = selectedMood === mood.id
              return (
                <View
                  key={mood.id}
                  className={
                    isSelected
                      ? 'flex flex-col items-center justify-center rounded-xl border-2 border-amber-500 bg-amber-200/65 px-2 py-3.5'
                      : 'flex flex-col items-center justify-center rounded-xl border border-amber-200/85 bg-amber-50/75 px-2 py-3.5'
                  }
                  onClick={() => setSelectedMood(mood.id)}
                  ariaLabel={`选择心情${mood.label}`}
                >
                  <Text className="block text-center text-xs font-semibold leading-4 text-stone-900">
                    {mood.label}
                  </Text>
                </View>
              )
            })}
          </View>

          {/* 提交按钮：未激活态亦采用暖奶茶琥珀底，杜绝冷灰表单感 */}
          <Button
            className={
              canSubmit
                ? 'h-12 w-full rounded-full bg-amber-500 text-base font-semibold text-white'
                : 'h-12 w-full rounded-full border border-amber-300/60 bg-amber-200/65 text-base font-semibold text-amber-900/50'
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
        <View className="flex flex-col px-5 pb-10 pt-2">
          {/* 电子配餐票主卡片（带真实半圆撕票缺口，内部无多余嵌套方框） */}
          <View className="relative overflow-hidden rounded-3xl border border-amber-300/80 bg-gradient-to-b from-amber-100 via-amber-50/95 to-amber-50/50 p-5">
            {/* 顶部主题 + 数字票号 */}
            <View className="flex flex-row items-center justify-between">
              <View className="flex flex-row items-center rounded-full bg-amber-200/90 px-3 py-1">
                <View className="mr-1.5 h-2 w-2 rounded-full bg-amber-600" />
                <Text className="block text-xs font-semibold text-amber-950">{report.theme}</Text>
              </View>
              <Text className="block font-mono text-xs font-semibold text-amber-800/75">
                {ticketSerial}
              </Text>
            </View>

            {/* 餐 × 剧 双拼焦点 */}
            <View className="mt-4 flex flex-row items-center">
              {currentFoodIllust ? (
                <View className="mr-3 h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-amber-300 bg-amber-100">
                  <Image src={currentFoodIllust} mode="aspectFill" className="block h-14 w-14" />
                </View>
              ) : null}
              <View className="min-w-0 flex-1">
                <Text className="block truncate text-xs text-amber-900/65">
                  {`${report.foodLabel} × ${report.moodLabel}`}
                </Text>
                <Text className="mt-0.5 block text-lg font-bold leading-6 text-stone-900">
                  {report.direction}
                </Text>
              </View>
              <View className="ml-2 flex shrink-0 flex-col items-end">
                <Text className="block text-3xl font-bold leading-8 text-amber-600">
                  {`${report.score}`}
                </Text>
                <Text className="mt-0.5 block text-xs text-amber-900/60">下饭指数</Text>
              </View>
            </View>

            {/* 进度条 */}
            <View className="mt-3 h-2 w-full overflow-hidden rounded-full bg-amber-200/60">
              <View
                className="h-2 rounded-full bg-amber-500"
                style={{ width: `${report.score}%` }}
              />
            </View>

            {/* 关键词（支持点击复制） */}
            <View className="mt-3.5 flex flex-row flex-wrap gap-2">
              {report.keywords.map((kw) => (
                <View
                  key={kw}
                  className="flex flex-row items-center rounded-full border border-amber-300/80 bg-amber-100/80 px-3 py-1"
                  onClick={() => handleCopyKeyword(kw)}
                >
                  <Text className="block text-xs font-medium text-amber-950">{kw}</Text>
                </View>
              ))}
            </View>

            {/* 票据撕口虚线分割（两侧带半圆咬口） */}
            <View className="relative my-4 flex flex-row items-center">
              <View
                className="absolute -left-7 h-4 w-4 rounded-full border border-amber-300/80"
                style={{ backgroundColor: '#FDF5E8' }}
              />
              <View className="w-full border-t border-dashed border-amber-300/90" />
              <View
                className="absolute -right-7 h-4 w-4 rounded-full border border-amber-300/80"
                style={{ backgroundColor: '#FDF5E8' }}
              />
            </View>

            {/* 点评 + 竖线强调开饭贴士（不再套内层方框） */}
            <Text className="block text-sm font-semibold leading-6 text-stone-800">
              {report.comment}
            </Text>
            <View className="mt-2.5 border-l-2 border-amber-500 pl-3">
              <Text className="block text-xs leading-5 text-amber-950/70">{report.advice}</Text>
            </View>
          </View>

          {/* 真实视频推荐：点击复制标题，去抖音搜索观看 */}
          {report.videos && report.videos.length > 0 ? (
            <View className="mt-5">
              <View className="mb-2.5 flex flex-row items-center justify-between">
                <Text className="block text-sm font-semibold text-stone-800">
                  边吃边看 · 点击复制标题
                </Text>
                <Text className="block text-xs font-medium text-amber-700">点选即复制</Text>
              </View>
              <View className="grid grid-cols-2 gap-3">
                {report.videos.slice(0, 2).map((video) => {
                  const useFallback = Boolean(failedCovers[video.itemId])
                  const coverUrl =
                    useFallback && currentFoodIllust ? currentFoodIllust : video.cover
                  return (
                    <View
                      key={video.itemId}
                      className="relative flex flex-col overflow-hidden rounded-2xl border border-amber-200/85 bg-amber-50/60 p-2"
                    >
                      <View className="relative h-24 w-full overflow-hidden rounded-xl bg-amber-100/70">
                        <Image
                          src={coverUrl}
                          mode="aspectFill"
                          className="block h-24 w-full"
                          onError={() => handleCoverError(video.itemId)}
                        />
                        <View
                          className="absolute bottom-1.5 left-1.5 rounded-full px-2 py-0.5"
                          style={{ backgroundColor: 'rgba(34, 18, 8, 0.76)' }}
                        >
                          <Text className="block text-xs text-amber-200">▶ 搜同款</Text>
                        </View>
                      </View>
                      <Text className="mt-2 block h-8 overflow-hidden px-0.5 text-left text-xs font-medium leading-4 text-stone-700 line-clamp-2">
                        {(video.title || '').replace(/[\r\n]+/g, ' ')}
                      </Text>
                      {/* 复制点击层：透明铺满卡片，点击复制视频标题到剪切板 */}
                      <Button
                        className="absolute inset-0 z-10 h-full w-full !p-0 border-transparent bg-transparent"
                        variant="ghost"
                        onClick={() => handleCopyVideoTitle(video)}
                        ariaLabel={`复制标题${video.title || '推荐'}`}
                      >
                        <Text className="sr-only">复制标题</Text>
                      </Button>
                    </View>
                  )
                })}
              </View>
              <Text className="mt-2 block text-xs leading-5 text-amber-900/50">
                点上方关键词或视频卡片即可复制，去抖音搜索立刻开看
              </Text>
            </View>
          ) : (
            <View className="mt-5 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 px-4 py-5">
              <Text className="block text-center text-sm text-amber-900/65">
                因相关法律和要求，部分推荐内容不予展示；点「换一盘菜 / 换个搭子」可重新获取
              </Text>
            </View>
          )}

          {/* 动作区 */}
          <View className="mt-6 flex flex-col gap-3">
            <Button
              className="h-12 w-full rounded-full bg-amber-500 text-base font-semibold text-white"
              onClick={handleReroll}
              disabled={reportLoading}
            >
              {reportLoading ? '正在换搭子...' : '换一盘菜 / 换个搭子'}
            </Button>
            <Button
              className="h-12 w-full rounded-full border border-amber-400 bg-amber-50/80 text-base font-semibold text-amber-800"
              onClick={handleGeneratePoster}
              disabled={reportLoading}
            >
              生成配餐海报
            </Button>
            <View className="mt-1 flex justify-center py-1" onClick={handleBackToInput}>
              <Text className="block text-sm text-amber-900/55 underline">重新选择菜品和心情</Text>
            </View>
          </View>
        </View>
      ) : null}

      {/* 隐私授权弹窗：用户未授权时，触发剪贴板等隐私 API 前先弹出 */}
      {privacyVisible ? (
        <View
          className="fixed inset-0 z-50 flex items-center justify-center px-8"
          style={{ backgroundColor: 'rgba(34,18,8,0.45)' }}
        >
          <View className="w-full rounded-3xl bg-white p-6 shadow-xl">
            <Text className="block text-base font-semibold text-stone-800">使用服务需授权</Text>
            <Text className="mt-3 block text-sm leading-6 text-stone-600">
              复制推荐标题需要读取剪切板能力。请阅读《今日下饭搭子隐私保护指引》了解详情，授权后即可使用。
            </Text>
            <View className="mt-5 flex flex-row gap-3">
              <Button
                className="h-10 flex-1 rounded-full bg-stone-100 text-sm text-stone-600"
                onClick={() => finishPrivacy({ event: 'disagree' })}
              >
                暂不授权
              </Button>
              <Button
                id="privacy-agree"
                className="h-10 flex-1 rounded-full bg-amber-500 text-sm font-semibold text-white"
                openType="agreePrivacyAuthorization"
                onAgreePrivacyAuthorization={() =>
                  finishPrivacy({ event: 'agree', buttonId: 'privacy-agree' })
                }
              >
                阅读并同意
              </Button>
            </View>
          </View>
        </View>
      ) : null}

      {/* 复制失败兜底：展示完整标题供长按选择，并提供重试复制按钮 */}
      {searchHelper ? (
        <View
          className="fixed inset-0 z-50 flex items-center justify-center px-8"
          style={{ backgroundColor: 'rgba(34,18,8,0.45)' }}
        >
          <View className="w-full rounded-3xl bg-white p-6 shadow-xl">
            <Text className="block text-base font-semibold text-stone-800">搜索同款视频</Text>
            <Text className="mt-2 block text-xs text-stone-500">
              自动复制暂不可用，长按下方标题手动复制，打开抖音搜索即可观看
            </Text>
            <View className="mt-3 rounded-2xl bg-amber-50 p-4">
              <Text
                selectable
                className="block text-sm font-medium leading-6 text-amber-900"
              >
                {searchHelper.title || '（暂无标题）'}
              </Text>
            </View>
            <View className="mt-5 flex flex-row gap-3">
              <Button
                className="h-10 flex-1 rounded-full bg-stone-100 text-sm text-stone-600"
                onClick={() => setSearchHelper(null)}
              >
                知道了
              </Button>
              <Button
                className="h-10 flex-1 rounded-full bg-amber-500 text-sm font-semibold text-white"
                onClick={handleRetryCopy}
                disabled={!searchHelper.title}
              >
                重试复制
              </Button>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  )
}
