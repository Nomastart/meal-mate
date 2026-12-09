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
import { Network } from "@/network";
import "./index.css";

type Phase = "loading" | "select" | "result" | "error";
type AuditStatus = "idle" | "checking" | "ok" | "fail";

/** 图片安全检测的客户端兜底超时，避免长期停留在「检测中」 */
const AUDIT_TIMEOUT_MS = 12000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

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
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [auditStatus, setAuditStatus] = useState<AuditStatus>("idle");
  const [auditMessage, setAuditMessage] = useState("");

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

  const activeCombo: ComboResult | null = useMemo(() => {
    if (!resultView || !selectedFood || !selectedMood) {
      return null;
    }
    return resultView.combos[`${selectedFood}-${selectedMood}`] ?? null;
  }, [resultView, selectedFood, selectedMood]);

  const canSubmit = Boolean(selectedFood && selectedMood);

  /**
   * 读取本地图片为 base64（用于送审）。
   * 优先级：TT 真机 getFileSystemManager → 浏览器环境 XMLHttpRequest + FileReader（预览可用）
   */
  const readImageAsBase64 = useCallback(
    async (taro: openCardTaro, path: string): Promise<string | null> => {
      // 1) 真机 / 卡片实例上若提供 fs 能力，读取 base64
      try {
        const fs = (
          taro as unknown as {
            getFileSystemManager?: () => {
              readFile?: (opts: Record<string, unknown>) => void;
            };
          }
        ).getFileSystemManager?.();
        if (fs?.readFile) {
          const fromFs = await new Promise<string | null>((resolve) => {
            try {
              fs.readFile!({
                filePath: path,
                encoding: "base64",
                success: (res: { data?: string }) =>
                  resolve(typeof res?.data === "string" ? res.data : null),
                fail: () => resolve(null),
              });
            } catch {
              resolve(null);
            }
          });
          if (fromFs) {
            return fromFs;
          }
        }
      } catch {
        // 忽略，继续降级
      }

      // 2) 预览 / 浏览器环境：XHR 读 blob 地址转 base64
      if (typeof XMLHttpRequest === "undefined" || typeof FileReader === "undefined") {
        return null;
      }
      return await new Promise<string | null>((resolve) => {
        try {
          const xhr = new XMLHttpRequest();
          xhr.open("GET", path, true);
          xhr.responseType = "blob";
          xhr.onload = () => {
            try {
              const blob = xhr.response as Blob | null;
              if (!blob) {
                resolve(null);
                return;
              }
              const reader = new FileReader();
              reader.onloadend = () => {
                const result = typeof reader.result === "string" ? reader.result : "";
                const base64 = result.includes(",")
                  ? result.slice(result.indexOf(",") + 1)
                  : "";
                resolve(base64 || null);
              };
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(blob);
            } catch {
              resolve(null);
            }
          };
          xhr.onerror = () => resolve(null);
          xhr.send();
        } catch {
          resolve(null);
        }
      });
    },
    [],
  );

  /** 携带 base64 调用服务端图片安全检测（censorImage） */
  const auditImageBase64 = useCallback(
    async (taro: openCardTaro, imageData: string): Promise<{ pass: boolean; message: string }> => {
      if (!imageData) {
        return { pass: false, message: "图片检测未完成，请重新上传" };
      }
      try {
        const res = await withTimeout(
          Network.request<{
            success: boolean;
            data?: { pass?: boolean; message?: string };
            message?: string;
          }>(taro, {
            url: "/api/meal/audit-image",
            method: "POST",
            data: { image_data: imageData },
          }),
          AUDIT_TIMEOUT_MS,
          null,
        );
        if (!res) {
          return { pass: false, message: "图片检测未完成，请重新上传" };
        }
        const body = res?.data;
        if (body?.success && body.data?.pass) {
          return { pass: true, message: "" };
        }
        const serverMessage = body?.message ?? body?.data?.message ?? "";
        const isRisk = serverMessage.includes("风险");
        return {
          pass: false,
          // 明确命中风险时提示"图片存在风险"；其余审核未完成/失败也给出明确提示，不静默
          message: isRisk ? "图片存在风险，请重新上传" : "图片检测未完成，请重新上传",
        };
      } catch (error) {
        console.error("[meal-card] auditImage failed", error);
        return { pass: false, message: "图片检测未完成，请重新上传" };
      }
    },
    [],
  );

  /** fs 读不到 base64 时，用 uploadFile multipart 直传送审（真机 OpenCard 无文件系统能力时的兜底） */
  const auditImageViaUpload = useCallback(async (taro: openCardTaro, path: string): Promise<{ pass: boolean; message: string }> => {
    try {
      const base = typeof PROJECT_DOMAIN === "string" ? PROJECT_DOMAIN : "";
      const res = await withTimeout(
        Network.uploadFile(taro, {
          url: `${base}/api/meal/audit-image-upload`,
          filePath: path,
          name: "file",
        }),
        AUDIT_TIMEOUT_MS,
        null,
      );
      if (!res) {
        return { pass: false, message: "图片检测未完成，请重新上传" };
      }
      const raw = typeof (res as { data?: unknown })?.data === "string" ? (res as { data: string }).data : "";
      let body: { success?: boolean; data?: { pass?: boolean; message?: string }; message?: string } = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      if (body?.success && body.data?.pass) {
        return { pass: true, message: "" };
      }
      const serverMessage = body?.message ?? body?.data?.message ?? "";
      const isRisk = serverMessage.includes("风险");
      return {
        pass: false,
        message: isRisk ? "图片存在风险，请重新上传" : "图片检测未完成，请重新上传",
      };
    } catch (error) {
      console.error("[meal-card] auditImageViaUpload failed", error);
      return { pass: false, message: "图片检测未完成，请重新上传" };
    }
  }, []);

  /** 上传餐食照片后先调用服务端图片安全检测（censorImage） */
  const auditImage = useCallback(async (taro: openCardTaro, path: string) => {
    const imageData = await readImageAsBase64(taro, path);
    if (imageData) {
      return await auditImageBase64(taro, imageData);
    }
    return await auditImageViaUpload(taro, path);
  }, [readImageAsBase64, auditImageBase64, auditImageViaUpload]);

  const handlePickPhoto = useCallback(async () => {
    const taro = taroRef.current;
    if (!taro) {
      return;
    }

    // chooseImage（预览与真机统一路径）→ 立即展示预览 → 异步送审（censorImage）
    try {
      const result = await taro.chooseImage({
        count: 1,
        sourceType: ["album", "camera"],
        sizeType: ["compressed"],
      });
      const path = result?.tempFilePaths?.[0];
      if (!path) {
        return;
      }
      // 乐观展示：选图后立即让用户看到预览；同步送内容安全检测，
      // 命中风险时立即清除图片并提示，审核未完成保留图片展示
      setPhotoPath(path);
      setPhotoPreview(null);
      setPhotoFailed(false);
      setAuditStatus("checking");
      setAuditMessage("");

      // 先读 base64：既用于送审，也转 data URL 做渲染兜底（真机本地路径可能无法直接渲染）
      const imageData = await readImageAsBase64(taro, path);
      if (!mountedRef.current) {
        return;
      }
      if (imageData) {
        setPhotoPreview(`data:image/jpeg;base64,${imageData}`);
        setPhotoFailed(false);
      }

      const audit = await auditImage(taro, path);

      if (!mountedRef.current) {
        return;
      }

      if (audit.pass) {
        setAuditStatus("ok");
        setAuditMessage("");
      } else if (audit.message.includes("风险")) {
        // 明确命中风险：不展示图片，文案提示重新上传
        setPhotoPath(null);
        setPhotoPreview(null);
        setPhotoFailed(false);
        setAuditStatus("fail");
        setAuditMessage(audit.message);
      } else {
        // 审核未完成（网络/鉴权异常）：保留图片展示，不因审核故障剥夺用户预览
        setAuditStatus("checking");
        setAuditMessage("检测中");
      }
    } catch (error) {
      const failure = error as { errMsg?: string };
      if (typeof failure?.errMsg === "string" && failure.errMsg.includes("cancel")) {
        return;
      }
      console.error("[meal-card] chooseImage failed", error);
    }
  }, [auditImage]);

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

  /** 视频跳转结果：失败时记录完整信息，保留卡片内容 */
  const handleVideoNavigate = useCallback((event: DouyinOpenTypeDetailEvent) => {
    const detail = event?.detail;
    if (detail?.errNo) {
      console.error("[meal-card] navigateToVideoView failed", detail);
      return;
    }
    console.log("[meal-card] navigateToVideoView success", detail);
  }, []);

  const activeVideos = activeCombo?.videos ?? [];

  const handleRetry = useCallback(() => {
    bootstrappedRef.current = false;
    setPhase("loading");
    void bootstrapCardData();
  }, [bootstrapCardData]);

  const comboMetaText = selectedFoodTag && selectedMoodTag
    ? `今日搭配：${selectedFoodTag.label} × ${selectedMoodTag.label}`
    : "";

  /** 每次加载随机选一张美食背景图（刷新/重新进入会换） */
  const bgImageUrl = useMemo(() => {
    return MEAL_BG_IMAGES[Math.floor(Math.random() * MEAL_BG_IMAGES.length)];
  }, []);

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
            <View className="meal-retry" onClick={handleRetry} ariaLabel="重新加载今日下饭搭子">
              <Text className="meal-retry-text">重新加载</Text>
            </View>
          </View>
        ) : null}

        {phase === "select" && selectView ? (
          <View className="meal-select">
            {photoPath && !photoFailed ? (
              <View
                className="meal-photo-banner"
                onClick={() => void handlePickPhoto()}
                ariaLabel="更换今日餐食照片"
              >
                <Image
                  className="meal-photo-banner-img"
                  src={photoPreview ?? photoPath}
                  mode="aspectFill"
                  onError={() => setPhotoFailed(true)}
                />
                <View className="meal-photo-badge">
                  <Text className="meal-photo-badge-text">换张餐照</Text>
                </View>
                {auditStatus === "checking" ? (
                  <View className="meal-photo-status">
                    <Text className="meal-photo-status-text">图片审核中</Text>
                  </View>
                ) : null}
                {auditStatus === "ok" ? (
                  <View className="meal-photo-status">
                    <Text className="meal-photo-status-text">已通过内容安全检测</Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <View className="meal-top">
                <View
                  className="meal-camera"
                  onClick={() => void handlePickPhoto()}
                  ariaLabel="拍摄或上传今日餐食照片"
                >
                  <Text className="meal-camera-text">
                    {photoPath ? "换张餐照" : selectView.cameraLabel}
                  </Text>
                </View>
                <Text className={`meal-guide${auditStatus === "fail" ? " is-risk" : ""}`}>
                  {auditStatus === "fail"
                    ? auditMessage || "图片存在风险，请重新上传"
                    : selectView.subtitle}
                </Text>
              </View>
            )}

            {/* 入口合规提示：上传前展示；已上传后由照片横幅内的状态提示承接，节省小档纵向空间 */}
            {!(photoPath && !photoFailed) ? (
              <Text className="meal-photo-notice">照片仅用于识别菜品。因相关法律和要求，含违法违规内容的图片将无法展示</Text>
            ) : null}

            <Text className="meal-group-title">今天吃的是什么？</Text>
            <View className="meal-food-grid">
              {selectView.foodTags.map((tag) => (
                <View
                  key={tag.id}
                  className={selectedFood === tag.id ? "meal-tag is-selected" : "meal-tag"}
                  onClick={() => setSelectedFood(tag.id)}
                  ariaLabel={`选择菜品${tag.label}`}
                >
                  <Text className="meal-tag-label">{tag.label}</Text>
                  <Text className="meal-tag-desc">{tag.desc}</Text>
                </View>
              ))}
            </View>

            <Text className="meal-group-title">这顿饭想看什么感觉？</Text>
            <View className="meal-mood-row">
              {selectView.moods.map((mood) => (
                <View
                  key={mood.id}
                  className={selectedMood === mood.id ? "meal-mood is-selected" : "meal-mood"}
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
              <Text className="meal-theme">{activeCombo.theme}</Text>
              <View className="meal-back" onClick={handleBackToSelect} ariaLabel="返回重新选择菜品和心情">
                <Text className="meal-back-text">重新选</Text>
              </View>
            </View>
            <Text className="meal-meta">{comboMetaText}</Text>
            <Text className="meal-direction">{activeCombo.direction}</Text>
            <View className="meal-keywords">
              {activeCombo.keywords.map((keyword) => (
                <Text key={keyword} className="meal-keyword">{keyword}</Text>
              ))}
            </View>
            <View className="meal-score">
              <Text className="meal-score-value">{`${activeCombo.score}`}</Text>
              <View className="meal-score-meta">
                <Text className="meal-score-label">下饭指数</Text>
                <View className="meal-score-bar">
                  <View
                    className="meal-score-fill"
                    style={{ width: `${activeCombo.score}%` }}
                  />
                </View>
              </View>
            </View>
            <Text className="meal-comment">{activeCombo.comment}</Text>
            {activeVideos.length > 0 ? (
              <>
                <Text className="meal-video-title">边吃边看 · 点开直接播放</Text>
                <View className="meal-video-list">
                  {activeVideos.map((video) => (
                    <Button
                      key={video.itemId}
                      className="meal-video-card"
                      hideBorder
                      openType="navigateToVideoView"
                      dataVideoId={video.itemId}
                      dataVideoType="raw"
                      onNavigateToVideoView={handleVideoNavigate}
                      ariaLabel={`播放视频${video.title || "推荐"}`}
                    >
                      <View className="meal-video-cover">
                        <Image
                          className="meal-video-cover-img"
                          src={video.cover}
                          mode="aspectFill"
                        />
                      </View>
                      <Text className="meal-video-name">{video.title}</Text>
                    </Button>
                  ))}
                </View>
              </>
            ) : (
              <View className="meal-video-empty">
                <Text className="meal-video-empty-text">
                  因相关法律和要求，部分推荐内容不予展示；点「换个搭子」可重新获取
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
