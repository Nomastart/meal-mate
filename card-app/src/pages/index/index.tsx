/**
 * 「今日下饭搭子」兴趣卡落地页。
 * 完整报告 / 换搭子 / 跳转配餐海报页。
 * Tailwind First — 静态样式用 className，动态值用 inline style。
 */
import Taro, { useLoad } from '@tarojs/taro'
import { View, Text, Image } from '@tarojs/components'
import { useCallback, useState } from 'react'
import { Button } from '@open-dy/vibecoding-sdk-taro/ui/button'
import { CustomNavSpace } from '@/components/custom-nav-space'
import { Network } from '@/network'
import { FOOD_ILLUSTRATIONS, setPosterPayload } from '@/lib/poster-store'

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

  /** 点击视频卡片：复制视频标题到剪切板，提示去抖音搜索观看 */
  const handleCopyVideoTitle = useCallback((video: { title: string }) => {
    Taro.setClipboardData({
      data: video.title,
      success: () => {
        Taro.showToast({ title: '标题已复制，去抖音搜索观看', icon: 'none' })
      },
      fail: () => {
        console.error('[meal] setClipboardData failed for', video.title)
        Taro.showToast({ title: '复制失败，请稍后重试', icon: 'none' })
      },
    })
  }, [])

  /** 跳转独立海报页：传入当前报告数据，返回自然回到报告页 */
  const handleGeneratePoster = useCallback(() => {
    if (!report || !selectedFood) return
    setPosterPayload({ report, foodId: selectedFood })
    Taro.navigateTo({ url: '/pages/poster/poster' })
  }, [report, selectedFood])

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

          {/* 真实视频推荐：点击复制标题，去抖音搜索观看 */}
          {report.videos && report.videos.length > 0 ? (
            <View className="mt-4">
              <Text className="mb-2 block text-sm font-medium text-stone-700">边吃边看 · 点击复制标题</Text>
              <View className="flex flex-row items-stretch gap-2.5">
                {report.videos.map((video) => (
                  <View key={video.itemId} className="relative flex flex-1 flex-col overflow-hidden rounded-xl">
                    <View className="h-24 w-full overflow-hidden rounded-xl bg-stone-100">
                      <Image src={video.cover} mode="aspectFill" className="block h-24 w-full" />
                    </View>
                    <Text className="mt-1.5 block px-0.5 text-left text-xs leading-4 text-stone-600 line-clamp-2">
                      {video.title}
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
                ))}
              </View>
              <Text className="mt-2 block text-xs leading-5 text-stone-400">
                视频标题已备好，复制后去抖音搜索即可观看
              </Text>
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
    </View>
  )
}
