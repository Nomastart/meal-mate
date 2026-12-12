import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, Image, Button } from "@tarojs/components";
import { useLoad, useCardTaro } from "@tarojs/taro";
import {
  extractOpenCardLoadData,
  resolveCardData,
  type CardData,
  type ComboResult,
  type OpenCardLoadData,
} from "@/services/card-data";
import "./index.css";

type Phase = "loading" | "select" | "result" | "error";

/** 美食背景图池：每次加载随机选一张，营造"每次刷新换个下饭场景"的体验 */
const MEAL_BG_IMAGES = [
  "https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/1a1f7342fb98.png",
  "https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/f48e4a86fd31.jpeg",
  "https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/9d1fb26b9671.jpeg",
  "https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/134454932b7b.jpeg",
  "https://lf-aihub.douyinpic.com/obj/developer/card_7716502178994719551_ext/imagex-q75/842ecbceee6b.jpeg",
];

export default function IndexPage() {
  const taroRef = useRef<openCardTaro>();
  const mountedRef = useRef(true);
  const bootstrappedRef = useRef(false);
  const loadDataRef = useRef<OpenCardLoadData>();
  const [cardData, setCardData] = useState<CardData | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [selectedFood, setSelectedFood] = useState<string | null>(null);
  const [selectedMood, setSelectedMood] = useState<string | null>(null);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const bootstrapCardData = useCallback(async () => {
    const taro = taroRef.current;
    if (!taro) {
      return;
    }
    try {
      const data = await resolveCardData(taro, loadDataRef.current);
      if (!mountedRef.current) {
        return;
      }
      if (data) {
        setCardData(data);
        setPhase("select");
      } else {
        setPhase("error");
      }
    } catch (error) {
      console.error("[meal-card] load card data failed", error);
      if (!mountedRef.current) {
        return;
      }
      setPhase("error");
    }
  }, []);

  const tryBootstrapCardData = useCallback(() => {
    if (bootstrappedRef.current || !taroRef.current) {
      return;
    }
    bootstrappedRef.current = true;
    void bootstrapCardData();
  }, [bootstrapCardData]);

  useLoad((...args: unknown[]) => {
    const query = args[0] as Record<string, unknown> | undefined;
    const data = args[1] as OpenCardLoadData | undefined;
    loadDataRef.current = extractOpenCardLoadData(query, data);
    tryBootstrapCardData();
  });

  useCardTaro((taro) => {
    taroRef.current = taro;
    tryBootstrapCardData();
  });

  const selectView = cardData?.views?.select;
  const resultView = cardData?.views?.result;

  const selectedFoodTag = useMemo(() => {
    return selectView?.foodTags.find((tag) => tag.id === selectedFood);
  }, [selectView, selectedFood]);

  const selectedMoodTag = useMemo(() => {
    return selectView?.moods.find((tag) => tag.id === selectedMood);
  }, [selectView, selectedMood]);

  const selectedFoodIllust = useMemo(() => {
    if (!selectView) {
      return "";
    }
    const targetId = selectedFoodTag?.id ?? selectView.foodTags[0]?.id ?? "";
    return targetId ? selectView.illustrations?.[targetId] ?? "" : "";
  }, [selectView, selectedFoodTag]);

  const activeCombo: ComboResult | null = useMemo(() => {
    if (!resultView || !selectedFood || !selectedMood) {
      return null;
    }
    return resultView.combos[`${selectedFood}-${selectedMood}`] ?? null;
  }, [resultView, selectedFood, selectedMood]);

  const canSubmit = Boolean(selectedFood && selectedMood);

  const handleSubmit = useCallback(() => {
    if (!canSubmit || !activeCombo) {
      return;
    }
    setPhase("result");
  }, [canSubmit, activeCombo]);

  const handleReroll = useCallback(() => {
    if (!resultView) {
      return;
    }
    const keys = Object.keys(resultView.combos);
    if (keys.length <= 1) {
      return;
    }
    const currentKey = `${selectedFood ?? ""}-${selectedMood ?? ""}`;
    const pool = keys.filter((key) => key !== currentKey);
    const nextKey = pool[Math.floor(Math.random() * pool.length)];
    const [foodId, moodId] = nextKey.split("-");
    setSelectedFood(foodId);
    setSelectedMood(moodId);
  }, [resultView, selectedFood, selectedMood]);

  const handleBackToSelect = useCallback(() => {
    setPhase("select");
  }, []);

  const handleCoverError = useCallback((itemId: string) => {
    setFailedCovers((prev) => (prev[itemId] ? prev : { ...prev, [itemId]: true }));
  }, []);

  const activeVideos = useMemo(() => {
    return (activeCombo?.videos ?? []).slice(0, 2);
  }, [activeCombo]);

  const handleRetry = useCallback(() => {
    bootstrappedRef.current = false;
    setPhase("loading");
    void bootstrapCardData();
  }, [bootstrapCardData]);

  const comboMetaText = selectedFoodTag && selectedMoodTag
    ? `${selectedFoodTag.label} × ${selectedMoodTag.label}`
    : "";

  const ticketSerialText = activeCombo
    ? `NO.${String(activeCombo.score).padStart(3, "0")} 配餐签`
    : "";

  /** 每次加载随机选一张美食背景图（刷新/重新进入会换） */
  const bgImageUrl = useMemo(() => {
    return MEAL_BG_IMAGES[Math.floor(Math.random() * MEAL_BG_IMAGES.length)];
  }, []);

  const foodTotal = selectView?.foodTags.length ?? 0;

  return (
    <View className="widget-root">
      <Image className="widget-bg-image" src={bgImageUrl} mode="aspectFill" />
      <View className="widget-bg-overlay" />
      <View
        className="widget-body"
        __lynx_timing_flag="__lynx_timing_actual_fmp"
      >
        {phase === "loading" ? (
          <View className="meal-state">
            <Text className="meal-state-message">正在备菜，马上开饭～</Text>
          </View>
        ) : null}

        {phase === "error" ? (
          <View className="meal-state">
            <Text className="meal-state-message">后厨暂时断电了，点我重试</Text>
            <View
              className="meal-retry"
              onClick={handleRetry}
              ariaLabel="重新加载今日下饭搭子"
            >
              <Text className="meal-retry-text">重新加载</Text>
            </View>
          </View>
        ) : null}

        {phase === "select" && selectView ? (
          <View className="meal-select">
            {/* 顶部餐盘：暖琥珀暗角融合边缘 + 高对比袅袅蒸汽 */}
            <View className="meal-plate">
              {selectedFoodIllust ? (
                <Image
                  className="meal-plate-img"
                  src={selectedFoodIllust}
                  mode="aspectFill"
                />
              ) : null}
              <View className="meal-plate-vignette" />
              <View className="meal-plate-top-shade" />
              <View className="meal-plate-shade" />
              {selectedFoodTag ? (
                <View className="meal-steam">
                  <View className="meal-steam-puff puff-1" />
                  <View className="meal-steam-puff puff-2" />
                  <View className="meal-steam-puff puff-3" />
                </View>
              ) : null}
              <View className="meal-plate-bar">
                <View className="meal-plate-label">
                  <View
                    className={
                      selectedFoodTag
                        ? "meal-plate-dot is-active"
                        : "meal-plate-dot"
                    }
                  />
                  <Text className="meal-plate-label-text">
                    {selectedFoodTag
                      ? `已上菜 · ${selectedFoodTag.label}`
                      : "今日餐盘 · 点选下方换菜"}
                  </Text>
                </View>
                {selectedFoodTag ? (
                  <Text className="meal-plate-flavor">
                    {selectedFoodTag.desc}
                  </Text>
                ) : null}
              </View>
            </View>

            <Text className="meal-group-title">今天吃的是什么？</Text>
            <View className="meal-food-grid">
              {selectView.foodTags.map((tag, index) => {
                const isWide = foodTotal === 5 && index >= 3;
                const isSelected = selectedFood === tag.id;
                const tagClass = [
                  "meal-tag",
                  isWide ? "meal-tag-wide" : "",
                  isSelected ? "is-selected" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <View
                    key={tag.id}
                    className={tagClass}
                    onClick={() => setSelectedFood(tag.id)}
                    ariaLabel={`选择菜品${tag.label}`}
                  >
                    <Text className="meal-tag-label">{tag.label}</Text>
                    <Text className="meal-tag-desc">{tag.desc}</Text>
                  </View>
                );
              })}
            </View>

            <Text className="meal-group-title">这顿饭想看什么感觉？</Text>
            <View className="meal-mood-row">
              {selectView.moods.map((mood) => (
                <View
                  key={mood.id}
                  className={
                    selectedMood === mood.id
                      ? "meal-mood is-selected"
                      : "meal-mood"
                  }
                  onClick={() => setSelectedMood(mood.id)}
                  ariaLabel={`选择心情${mood.label}`}
                >
                  <Text className="meal-mood-text">{mood.label}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {phase === "result" && activeCombo ? (
          <View className="meal-result">
            <View className="meal-result-top">
              <View className="meal-theme-pill">
                <View className="meal-theme-dot" />
                <Text className="meal-theme">{activeCombo.theme}</Text>
              </View>
              <View className="meal-top-right">
                <Text className="meal-ticket-serial">{ticketSerialText}</Text>
                <View
                  className="meal-back"
                  onClick={handleBackToSelect}
                  ariaLabel="返回重新选择菜品和心情"
                >
                  <Text className="meal-back-text">重新选</Text>
                </View>
              </View>
            </View>

            {/* 餐 × 剧 双拼配餐签焦点区 */}
            <View className="meal-ticket-hero">
              <View className="meal-hero-dish">
                {selectedFoodIllust ? (
                  <Image
                    className="meal-hero-dish-img"
                    src={selectedFoodIllust}
                    mode="aspectFill"
                  />
                ) : null}
              </View>
              <View className="meal-hero-info">
                <Text className="meal-meta">{comboMetaText}</Text>
                <Text className="meal-direction">{activeCombo.direction}</Text>
              </View>
              <View className="meal-hero-score">
                <Text className="meal-score-value">{`${activeCombo.score}`}</Text>
                <Text className="meal-score-label">下饭指数</Text>
              </View>
            </View>

            <View className="meal-score-bar">
              <View
                className="meal-score-fill"
                style={{ width: `${activeCombo.score}%` }}
              />
            </View>

            <View className="meal-keywords">
              {activeCombo.keywords.map((keyword) => (
                <View key={keyword} className="meal-keyword-chip">
                  <Text className="meal-keyword">{keyword}</Text>
                </View>
              ))}
            </View>

            <Text className="meal-comment">{activeCombo.comment}</Text>

            {/* 电子餐票撕票虚线 + 两侧半圆咬口 */}
            <View className="meal-ticket-perf">
              <View className="meal-notch-left" />
              <View className="meal-perf-line" />
              <Text className="meal-perf-stamp">★ 特调餐剧签 ★</Text>
              <View className="meal-perf-line" />
              <View className="meal-notch-right" />
            </View>

            {activeVideos.length > 0 ? (
              <View className="meal-video-section">
                <Text className="meal-video-title">
                  边吃边看 · 完整报告内复制标题
                </Text>
                <View className="meal-video-list">
                  {activeVideos.map((video) => {
                    const useFallback = Boolean(failedCovers[video.itemId]);
                    const coverUrl = useFallback
                      ? selectedFoodIllust || bgImageUrl
                      : video.cover;
                    return (
                      <View key={video.itemId} className="meal-video-card">
                        <View className="meal-video-cover">
                          <Image
                            className="meal-video-cover-img"
                            src={coverUrl}
                            mode="aspectFill"
                            onError={() => handleCoverError(video.itemId)}
                          />
                          <View className="meal-video-cover-shade" />
                          <View className="meal-video-badge">
                            <Text className="meal-video-badge-text">
                              ▶ 下饭搭子
                            </Text>
                          </View>
                        </View>
                        <Text className="meal-video-name">
                          {(video.title || "").replace(/[\r\n]+/g, " ")}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : (
              <View className="meal-video-empty">
                <Text className="meal-video-empty-text">
                  因相关法律和要求，部分推荐内容不予展示；点「换一盘菜 / 换个搭子」可重新获取
                </Text>
              </View>
            )}
          </View>
        ) : null}
      </View>

      {phase === "select" && selectView ? (
        <View className="widget-footer">
          <Button
            className={canSubmit ? "meal-submit" : "meal-submit is-disabled"}
            hideBorder
            onClick={handleSubmit}
            ariaLabel="生成今日下饭搭配"
          >
            <Text className="meal-submit-text">{selectView.submitLabel}</Text>
          </Button>
        </View>
      ) : null}

      {phase === "result" && activeCombo && resultView ? (
        <View className="widget-footer">
          <Button
            className="meal-submit"
            hideBorder
            onClick={handleReroll}
            ariaLabel="换一盘菜或换个搭子重新抽取"
          >
            <Text className="meal-submit-text">{resultView.rerollLabel}</Text>
          </Button>
        </View>
      ) : null}
    </View>
  );
}
