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

  /**
   * 浏览器 / 预览环境选图：原生 input + FileReader 直读 base64。
   * 预览环境禁用 URL.createObjectURL，chooseImage 拿不到可用路径，故绕开。
   */
  const pickImageInBrowser = useCallback(async (): Promise<{
    displaySrc: string
    base64: string
  } | null> => {
    if (typeof document === "undefined" || typeof FileReader === "undefined") {
      return null;
    }
    return await new Promise((resolve) => {
      try {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.style.position = "fixed";
        input.style.top = "-4000px";
        input.style.left = "-3000px";
        input.style.opacity = "0";
        const cleanupInput = () => {
          try {
            document.body.removeChild(input);
          } catch {
            // 忽略清理异常
          }
        };
        input.onchange = () => {
          const file = input.files?.[0];
          cleanupInput();
          if (!file) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            const result = typeof reader.result === "string" ? reader.result : "";
            const base64 = result.includes(",") ? result.slice(result.indexOf(",") + 1) : "";
            resolve(base64 ? { displaySrc: result, base64 } : null);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        };
        document.body.appendChild(input);
        input.click();
        // 兜底清理：长时间未选择时移除隐藏节点
        setTimeout(cleanupInput, 10 * 60 * 1000);
      } catch {
        resolve(null);
      }
    });
  }, []);

  /** 携带 base64 调用服务端图片安全检测（censorImage） */
  const auditImageBase64 = useCallback(
    async (taro: openCardTaro, imageData: string): Promise<{ pass: boolean; message: string }> => {
      if (!imageData) {
        return { pass: false, message: "图片读取失败，可先选菜，点击重拍" };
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
          return { pass: false, message: "图片检测超时，可先选菜，点击重拍" };
        }
        const body = res?.data;
        if (body?.success && body.data?.pass) {
          return { pass: true, message: "" };
        }
        const serverMessage = body?.message ?? body?.data?.message ?? "";
        const isRisk = serverMessage.includes("风险");
        return {
          pass: false,
          // 明确命中风险时保留风险提示；其余失败改为不阻塞选菜的友好提示
          message: isRisk ? "图片存在风险，请重新上传" : "图片检测未完成，可先选菜，点击重拍",
        };
      } catch (error) {
        console.error("[meal-card] auditImage failed", error);
        return { pass: false, message: "图片检测未完成，可先选菜，点击重拍" };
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
        return { pass: false, message: "图片检测超时，可先选菜，点击重拍" };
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
        message: isRisk ? "图片存在风险，请重新上传" : "图片读取失败，可先选菜，点击重拍",
      };
    } catch (error) {
      console.error("[meal-card] auditImageViaUpload failed", error);
      return { pass: false, message: "图片读取失败，可先选菜，点击重拍" };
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
    // H5 / 浏览器预览：chooseImage 依赖的 URL.createObjectURL 被禁用，改用原生 input + FileReader 直读
    if (typeof document !== "undefined" && typeof FileReader !== "undefined") {
      const picked = await pickImageInBrowser();
      if (!picked) {
        return;
      }
      setAuditStatus("checking");
      setAuditMessage("");
      const audit = await auditImageBase64(taro, picked.base64);
      if (!mountedRef.current) {
        return;
      }
      if (audit.pass) {
        setPhotoPath(picked.displaySrc);
        setPhotoFailed(false);
        setAuditStatus("ok");
        setAuditMessage("");
      } else {
        setPhotoPath(null);
        setPhotoFailed(false);
        setAuditStatus("fail");
        setAuditMessage(audit.message || "图片存在风险，请重新上传");
      }
      return;
    }
    // 真机：chooseImage + 文件系统读取 base64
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
      setAuditStatus("checking");
      setAuditMessage("");

      // 照片先送服务端图片安全检测，明确通过后才展示
      const audit = await auditImage(taro, path);

      if (!mountedRef.current) {
        return;
      }

      if (audit.pass) {
        setPhotoPath(path);
        setPhotoFailed(false);
        setAuditStatus("ok");
        setAuditMessage("");
      } else {
        // 风险内容不展示：清除本地图片路径，只保留提示文案
        setPhotoPath(null);
        setPhotoFailed(false);
        setAuditStatus("fail");
        setAuditMessage(audit.message || "图片存在风险，请重新上传");
      }
    } catch (error) {
      const failure = error as { errMsg?: string };
      if (typeof failure?.errMsg === "string" && failure.errMsg.includes("cancel")) {
        return;
      }
      console.error("[meal-card] chooseImage failed", error);
    }
  }, [pickImageInBrowser, auditImageBase64, auditImage]);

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

  return (
    <View className="widget-root">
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
              {photoPath && !photoFailed && (auditStatus === "ok" || auditStatus === "checking") ? (
                <Image
                  className="meal-photo"
                  src={photoPath}
                  mode="aspectFill"
                  onError={() => setPhotoFailed(true)}
                />
              ) : (
                <Text className="meal-guide">
                  {auditStatus === "fail"
                    ? auditMessage || "图片存在风险，请重新上传"
                    : auditStatus === "checking"
                      ? "图片检测中..."
                      : photoPath && photoFailed
                        ? selectView.cameraHint
                        : selectView.subtitle}
                </Text>
              )}
            </View>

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
                <Text className="meal-video-empty-text">暂时没抓到合适视频，点「换个搭子」再试</Text>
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
